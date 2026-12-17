-- ============================================================================
-- Kairos Church Administration System - Row-Change Audit Trail
-- File: 11_audit_trail.sql
-- Purpose: Trigger-based before/after row images for sensitive tables in the
--          Drizzle-managed schema (public, UUID primary keys)
-- ============================================================================
-- Execution Order: After 09_row_level_security.sql
-- Dependencies: Drizzle migrations 0000-0037, 09_row_level_security.sql
-- Run as: the table owner (the role that ran the Drizzle migrations)
-- Note: This script is IDEMPOTENT - safe to run multiple times
-- Note: db:fresh drops the public schema; re-run this script afterwards.
-- ============================================================================
-- Two audit tables exist and serve different purposes:
--   public.audit_log      (Drizzle, 0035) application security events: sign-ins,
--                         password / e-mail changes, role grants and revokes.
--   public.row_audit_log  (this script)   database-level row images written by
--                         triggers, independent of the application.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Row audit table
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.row_audit_log (
    id BIGSERIAL PRIMARY KEY,
    schema_name TEXT NOT NULL,
    table_name TEXT NOT NULL,
    operation TEXT NOT NULL,
    record_id UUID,
    changed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
    changed_by_role TEXT NOT NULL DEFAULT CURRENT_USER,
    changed_by_member_id UUID,
    txid BIGINT NOT NULL DEFAULT txid_current(),
    application_name TEXT DEFAULT current_setting('application_name', true),
    client_addr INET DEFAULT inet_client_addr(),
    old_row JSONB,
    new_row JSONB
);

CREATE INDEX IF NOT EXISTS idx_row_audit_log_changed_at ON public.row_audit_log(changed_at);
CREATE INDEX IF NOT EXISTS idx_row_audit_log_table_record ON public.row_audit_log(table_name, record_id);
CREATE INDEX IF NOT EXISTS idx_row_audit_log_operation ON public.row_audit_log(operation);
CREATE INDEX IF NOT EXISTS idx_row_audit_log_member_id ON public.row_audit_log(changed_by_member_id);
CREATE INDEX IF NOT EXISTS idx_row_audit_log_txid ON public.row_audit_log(txid);

COMMENT ON TABLE public.row_audit_log IS 'Database-level audit trail of row changes on sensitive tables (credential columns redacted)';

-- Restrict direct access broadly; application/service roles should read via controlled paths.
REVOKE ALL ON public.row_audit_log FROM PUBLIC;

DO $$
DECLARE
    v_role TEXT;
BEGIN
    FOREACH v_role IN ARRAY ARRAY['powerbi_ro', 'etl_rw', 'app_ro']
    LOOP
        IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = v_role) THEN
            EXECUTE format('REVOKE ALL ON public.row_audit_log FROM %I', v_role);
        END IF;
    END LOOP;
END
$$;

-- Even roles granted SELECT only see rows if they are admins. The trigger
-- function is SECURITY DEFINER (owner), so it is not affected by this policy.
ALTER TABLE public.row_audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS row_audit_log_select_policy ON public.row_audit_log;
CREATE POLICY row_audit_log_select_policy
ON public.row_audit_log
FOR SELECT
USING (public.is_admin());

-- ---------------------------------------------------------------------------
-- Generic audit trigger function
-- ---------------------------------------------------------------------------
-- Trigger arguments (TG_ARGV) list column names to strip from the stored row
-- images, so credentials never reach the audit table.
CREATE OR REPLACE FUNCTION public.audit_row_change()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
    v_member_id UUID := public.current_member_id();
    v_old JSONB;
    v_new JSONB;
    v_record_id UUID;
BEGIN
    IF TG_OP IN ('UPDATE', 'DELETE') THEN
        v_old := to_jsonb(OLD) - TG_ARGV::TEXT[];
    END IF;

    IF TG_OP IN ('INSERT', 'UPDATE') THEN
        v_new := to_jsonb(NEW) - TG_ARGV::TEXT[];
    END IF;

    -- Composite-key tables (attendance) have no id column; record_id stays NULL.
    v_record_id := NULLIF(COALESCE(v_new, v_old) ->> 'id', '')::UUID;

    INSERT INTO public.row_audit_log (
        schema_name,
        table_name,
        operation,
        record_id,
        changed_by_member_id,
        old_row,
        new_row
    ) VALUES (
        TG_TABLE_SCHEMA,
        TG_TABLE_NAME,
        TG_OP,
        v_record_id,
        v_member_id,
        v_old,
        v_new
    );

    RETURN COALESCE(NEW, OLD);
END;
$$;

COMMENT ON FUNCTION public.audit_row_change() IS 'Captures INSERT/UPDATE/DELETE row images into public.row_audit_log; trigger arguments name columns to redact';

-- ---------------------------------------------------------------------------
-- Attach audit triggers only to sensitive tables
-- ---------------------------------------------------------------------------
-- Rationale:
-- - Native statement logging (12_pgaudit.sql) gives broad visibility in server logs
-- - This trigger audit stores row images only for high-sensitivity tables
--
-- Behavior on rerun:
-- 1) Drops the audit trigger from every public table (except the audit tables)
-- 2) Recreates it only on the allowlist below
--
-- Allowlist format: table name -> columns to redact from the row images.
-- When a new table holds personal or authority data, add it here and in
-- 09_row_level_security.sql.

DO $$
DECLARE
    r RECORD;
    v_args TEXT;
    v_targets JSONB := '{
        "members": ["password_hash", "password_reset_token"],
        "member_roles": [],
        "branch_leadership": [],
        "member_health_records": [],
        "consent_records": [],
        "email_change_requests": ["confirm_token_hash", "undo_token_hash"],
        "souls": [],
        "follow_ups": [],
        "fellowship_followups": [],
        "department_followups": [],
        "mentor_followups": [],
        "new_believer_enrollments": [],
        "form_submissions": [],
        "service_attendance": [],
        "fellowship_meeting_attendance": []
    }';
BEGIN
    FOR r IN
        SELECT tablename
        FROM pg_tables
        WHERE schemaname = 'public'
          AND tablename NOT IN ('audit_log', 'row_audit_log')
        ORDER BY tablename
    LOOP
        EXECUTE format('DROP TRIGGER IF EXISTS audit_row_changes ON public.%I;', r.tablename);
    END LOOP;

    FOR r IN
        SELECT t.tablename, j.value AS redact
        FROM pg_tables t
        JOIN jsonb_each(v_targets) j ON j.key = t.tablename
        WHERE t.schemaname = 'public'
        ORDER BY t.tablename
    LOOP
        SELECT COALESCE(string_agg(quote_literal(c), ', '), '')
        INTO v_args
        FROM jsonb_array_elements_text(r.redact) AS c;

        EXECUTE format(
            'CREATE TRIGGER audit_row_changes
                 AFTER INSERT OR UPDATE OR DELETE ON public.%I
                 FOR EACH ROW
                 EXECUTE FUNCTION public.audit_row_change(%s);',
            r.tablename, v_args
        );
    END LOOP;
END
$$;

-- ============================================================================
-- END OF AUDIT TRAIL
-- ============================================================================
