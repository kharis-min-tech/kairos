-- ============================================================================
-- Kairos Church Administration System - RLS Test Users
-- File: 13_rls_test_users.sql
-- Purpose: Create reproducible login roles for exercising the row-level
--          security in 09_row_level_security.sql (Drizzle schema, public)
-- ============================================================================
-- Execution: Optional/manual (development and testing only)
-- Dependencies: Drizzle migrations + seed data (npx turbo db:fresh), 09, 11
-- Run as: a superuser or the database owner
-- Note: Safe to rerun. Users are created if missing and settings are reset.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Map each test login to a real member
-- ---------------------------------------------------------------------------
--   u_member        active, approved, non-admin member with no active grants
--   u_branch_admin  member holding an active Branch System Admin / Branch Data
--                   Admin grant (Branch System Admin preferred)
--   u_admin         active, approved member with system_role = 'admin'
DO $$
DECLARE
    v_member_id UUID;
    v_branch_admin_member_id UUID;
    v_admin_member_id UUID;
BEGIN
    SELECT m.id
    INTO v_member_id
    FROM public.members m
    WHERE m.is_active = TRUE
      AND m.approval_status = 'approved'
      AND m.system_role = 'member'
      AND NOT public.is_minor(m.member_type, m.date_of_birth)
      AND NOT EXISTS (
          SELECT 1
          FROM public.member_roles mr
          WHERE mr.member_id = m.id
            AND mr.is_active = TRUE
      )
      AND NOT EXISTS (
          SELECT 1
          FROM public.members c
          WHERE c.guardian_member_id = m.id
      )
    ORDER BY m.created_at, m.id
    LIMIT 1;

    SELECT mr.member_id
    INTO v_branch_admin_member_id
    FROM public.member_roles mr
    JOIN public.roles r ON r.id = mr.role_id
    JOIN public.members m ON m.id = mr.member_id
    WHERE mr.is_active = TRUE
      AND mr.scope_kind = 'branch'
      AND r.is_active = TRUE
      AND r.role_name IN ('Branch System Admin', 'Branch Data Admin')
      AND m.is_active = TRUE
      AND m.system_role = 'member'
    ORDER BY CASE WHEN r.role_name = 'Branch System Admin' THEN 0 ELSE 1 END,
             mr.branch_id, mr.member_id
    LIMIT 1;

    SELECT m.id
    INTO v_admin_member_id
    FROM public.members m
    WHERE m.is_active = TRUE
      AND m.approval_status = 'approved'
      AND m.system_role = 'admin'
    ORDER BY m.created_at, m.id
    LIMIT 1;

    IF v_member_id IS NULL THEN
        RAISE EXCEPTION 'No suitable active member found for u_member mapping.';
    END IF;

    IF v_branch_admin_member_id IS NULL THEN
        RAISE EXCEPTION 'No active Branch System Admin / Branch Data Admin grant found for u_branch_admin mapping.';
    END IF;

    IF v_admin_member_id IS NULL THEN
        RAISE EXCEPTION 'No active admin (system_role = ''admin'') found for u_admin mapping. Run the admin seed first.';
    END IF;

    -- -----------------------------------------------------------------------
    -- Create test group roles and login users
    -- -----------------------------------------------------------------------
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_member') THEN
        CREATE ROLE kairos_member NOINHERIT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_branch_admin') THEN
        CREATE ROLE kairos_branch_admin NOINHERIT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'kairos_admin') THEN
        CREATE ROLE kairos_admin NOINHERIT;
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'u_member') THEN
        CREATE ROLE u_member LOGIN PASSWORD 'kairos_member_pw';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'u_branch_admin') THEN
        CREATE ROLE u_branch_admin LOGIN PASSWORD 'kairos_branch_admin_pw';
    END IF;

    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'u_admin') THEN
        CREATE ROLE u_admin LOGIN PASSWORD 'kairos_admin_pw';
    END IF;

    GRANT kairos_member TO u_member;
    GRANT kairos_branch_admin TO u_branch_admin;
    GRANT kairos_admin TO u_admin;

    -- -----------------------------------------------------------------------
    -- Minimum grants to exercise RLS (policies filter rows, grants allow access)
    -- -----------------------------------------------------------------------
    EXECUTE format(
        'GRANT CONNECT ON DATABASE %I TO kairos_member, kairos_branch_admin, kairos_admin',
        current_database());
    GRANT USAGE ON SCHEMA public TO kairos_member, kairos_branch_admin, kairos_admin;

    GRANT SELECT ON
        public.members,
        public.member_roles,
        public.roles,
        public.branches,
        public.branch_leadership,
        public.member_health_records,
        public.souls,
        public.follow_ups,
        public.service_attendance,
        public.audit_log
    TO kairos_member, kairos_branch_admin, kairos_admin;

    -- The RLS smoke tests update members rows to prove write isolation.
    GRANT UPDATE ON public.members TO kairos_member, kairos_branch_admin, kairos_admin;

    IF to_regclass('public.row_audit_log') IS NOT NULL THEN
        GRANT SELECT ON public.row_audit_log TO kairos_member, kairos_branch_admin, kairos_admin;
    END IF;

    -- -----------------------------------------------------------------------
    -- Configure per-login RLS session context
    -- -----------------------------------------------------------------------
    -- Only app.member_id is needed; admin status is read from members.system_role.
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET app.member_id = %L', 'u_member', current_database(), v_member_id::TEXT);
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET app.member_id = %L', 'u_branch_admin', current_database(), v_branch_admin_member_id::TEXT);
    EXECUTE format('ALTER ROLE %I IN DATABASE %I SET app.member_id = %L', 'u_admin', current_database(), v_admin_member_id::TEXT);

    RAISE NOTICE 'RLS test users configured: u_member(id=%), u_branch_admin(id=%), u_admin(id=%)',
        v_member_id, v_branch_admin_member_id, v_admin_member_id;
END
$$;

-- ---------------------------------------------------------------------------
-- Quick configuration report
-- ---------------------------------------------------------------------------
SELECT
    r.rolname AS login_role,
    d.datname AS database_name,
    unnest(COALESCE(s.setconfig, ARRAY[]::TEXT[])) AS config_entry
FROM pg_roles r
LEFT JOIN pg_db_role_setting s ON s.setrole = r.oid
LEFT JOIN pg_database d ON d.oid = s.setdatabase
WHERE r.rolname IN ('u_member', 'u_branch_admin', 'u_admin')
ORDER BY r.rolname, config_entry;

-- ============================================================================
-- END OF RLS TEST USER PROVISIONING
-- ============================================================================
