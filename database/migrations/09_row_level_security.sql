-- ============================================================================
-- Kairos Church Administration System - PostgreSQL Row-Level Security
-- File: 09_row_level_security.sql
-- Purpose: Enable row-level security and define policies for sensitive tables
--          in the Drizzle-managed schema (public, UUID primary keys)
-- ============================================================================
-- Execution Order: After the Drizzle migrations in packages/database/drizzle
--                  (npx turbo db:migrate / db:fresh)
-- Dependencies: Drizzle migrations 0000-0037
-- Run as: the table owner (the role that ran the Drizzle migrations)
-- Note: This script is IDEMPOTENT - safe to run multiple times
-- Note: db:fresh drops the public schema (functions and policies included);
--       re-run this script afterwards.
-- ============================================================================
-- Authorization model mirrored from the API (apps/api/src/lib/grants.ts):
--   * members.system_role = 'admin'  -> break-glass platform admin, sees all.
--   * member_roles grants (role + scope_kind + scope_id) carry real authority:
--       Branch System Admin / Branch Data Admin  scope 'branch'      (branch:*)
--       Safeguarding Lead                        scope 'branch'      (safeguarding:*)
--       Fellowship Leader                        scope 'fellowship'  (fellowship:*)
--       Department Lead / Department Deputy      scope 'department'  (department:*)
--     A branch-tier grant also covers fellowships/departments in that branch.
--   * 'Pastor' is a display-only honorific and carries no access.
--
-- Session context expected from the connection (set per transaction):
--   SELECT set_config('app.member_id', '<members.id>', true);
-- Admin status is NOT a session flag; it is derived from members.system_role
-- so a session cannot promote itself.
--
-- Pre-identity flows (sign-in, self sign-up, password reset, audit-log
-- inserts for unknown e-mails) have no member context and must run on a
-- privileged service role (owner / BYPASSRLS). RLS applies to roles that act
-- on behalf of an identified member.
-- ============================================================================

-- ---------------------------------------------------------------------------
-- Session-aware helper functions
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.current_member_id()
RETURNS UUID
LANGUAGE sql
STABLE
AS $$
    SELECT CASE
        WHEN s.v ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' THEN s.v::UUID
    END
    FROM (SELECT NULLIF(current_setting('app.member_id', true), '') AS v) s;
$$;

CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.members m
        WHERE m.id = public.current_member_id()
          AND m.system_role = 'admin'
          AND m.is_active = TRUE
          AND m.approval_status = 'approved'
    );
$$;

-- Active grant held by the current member for a scope (member_roles is the
-- single source of truth for authority, same as resolveGrants in the API).
CREATE OR REPLACE FUNCTION public.has_member_role(
    p_role_names TEXT[],
    p_scope_kind TEXT,
    p_scope_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(EXISTS (
        SELECT 1
        FROM public.member_roles mr
        JOIN public.roles r ON r.id = mr.role_id
        WHERE mr.member_id = public.current_member_id()
          AND mr.is_active = TRUE
          AND r.is_active = TRUE
          AND r.role_name = ANY (p_role_names)
          AND mr.scope_kind = p_scope_kind
          AND mr.scope_id = p_scope_id
    ), FALSE);
$$;

-- branch:read / branch:write holders (Branch System Admin or Branch Data Admin)
CREATE OR REPLACE FUNCTION public.is_branch_admin(p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT public.has_member_role(
        ARRAY['Branch System Admin', 'Branch Data Admin'], 'branch', p_branch_id);
$$;

-- branch:rbac holders (Branch System Admin only)
CREATE OR REPLACE FUNCTION public.is_branch_system_admin(p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT public.has_member_role(ARRAY['Branch System Admin'], 'branch', p_branch_id);
$$;

CREATE OR REPLACE FUNCTION public.is_safeguarding_lead(p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT public.has_member_role(ARRAY['Safeguarding Lead'], 'branch', p_branch_id);
$$;

-- Fellowship Leader of the fellowship, or branch admin of its branch
CREATE OR REPLACE FUNCTION public.is_fellowship_leader(p_fellowship_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.has_member_role(ARRAY['Fellowship Leader'], 'fellowship', p_fellowship_id)
        OR EXISTS (
            SELECT 1
            FROM public.fellowships f
            WHERE f.id = p_fellowship_id
              AND public.is_branch_admin(f.branch_id)
        ),
        FALSE);
$$;

-- Department Lead/Deputy of the branch_department, or branch admin of its branch
CREATE OR REPLACE FUNCTION public.is_department_leader(p_branch_department_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.has_member_role(
            ARRAY['Department Lead', 'Department Deputy'], 'department', p_branch_department_id)
        OR EXISTS (
            SELECT 1
            FROM public.branch_departments bd
            WHERE bd.id = p_branch_department_id
              AND public.is_branch_admin(bd.branch_id)
        ),
        FALSE);
$$;

-- Admin-desk volunteer: member (or lead/deputy) of the branch's "Admin" department
CREATE OR REPLACE FUNCTION public.is_admin_desk_member(p_branch_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(EXISTS (
        SELECT 1
        FROM public.branch_departments bd
        JOIN public.departments d ON d.id = bd.department_id
        WHERE bd.branch_id = p_branch_id
          AND bd.is_active = TRUE
          AND d.department_name = 'Admin'
          AND (
              bd.lead_member_id = public.current_member_id()
              OR bd.deputy_member_id = public.current_member_id()
              OR EXISTS (
                  SELECT 1
                  FROM public.department_members dm
                  WHERE dm.branch_department_id = bd.id
                    AND dm.member_id = public.current_member_id()
                    AND dm.is_active = TRUE
              )
          )
    ), FALSE);
$$;

-- Same rule as isMinorMember in packages/types (MINOR_AGE_THRESHOLD = 16)
CREATE OR REPLACE FUNCTION public.is_minor(p_member_type TEXT, p_date_of_birth DATE)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
    SELECT p_member_type = 'child'
        OR (p_date_of_birth IS NOT NULL
            AND p_date_of_birth > (CURRENT_DATE - INTERVAL '16 years')::DATE);
$$;

-- Row-value form of member visibility (avoids a self-lookup inside the
-- members policy). Mirrors the API: admin, self, guardian, branch admin of the
-- home (or active secondary) branch, Safeguarding Lead for minors, and
-- fellowship/department leaders for non-minor members of their groups.
CREATE OR REPLACE FUNCTION public.can_access_member_row(
    p_id UUID,
    p_home_branch_id UUID,
    p_secondary_branch_id UUID,
    p_is_at_secondary_branch BOOLEAN,
    p_member_type TEXT,
    p_date_of_birth DATE,
    p_guardian_member_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR p_id = public.current_member_id()
        OR p_guardian_member_id = public.current_member_id()
        OR public.is_branch_admin(p_home_branch_id)
        OR (p_secondary_branch_id IS NOT NULL
            AND COALESCE(p_is_at_secondary_branch, FALSE)
            AND public.is_branch_admin(p_secondary_branch_id))
        OR (public.is_minor(p_member_type, p_date_of_birth)
            AND public.is_safeguarding_lead(p_home_branch_id))
        OR (NOT public.is_minor(p_member_type, p_date_of_birth)
            AND (
                EXISTS (
                    SELECT 1
                    FROM public.fellowship_members fm
                    WHERE fm.member_id = p_id
                      AND fm.is_active = TRUE
                      AND public.is_fellowship_leader(fm.fellowship_id)
                )
                OR EXISTS (
                    SELECT 1
                    FROM public.department_members dm
                    WHERE dm.member_id = p_id
                      AND dm.is_active = TRUE
                      AND public.is_department_leader(dm.branch_department_id)
                )
            )),
        FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_access_member(p_member_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(EXISTS (
        SELECT 1
        FROM public.members m
        WHERE m.id = p_member_id
          AND public.can_access_member_row(
              m.id, m.home_branch_id, m.secondary_branch_id, m.is_at_secondary_branch,
              m.member_type, m.date_of_birth, m.guardian_member_id)
    ), FALSE);
$$;

-- Safeguarding data (health records): admin, guardian, branch admin or
-- Safeguarding Lead of the member's home branch (hasSafeguardingAccess in API).
CREATE OR REPLACE FUNCTION public.can_access_safeguarding(p_member_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.members m
            WHERE m.id = p_member_id
              AND (
                  m.guardian_member_id = public.current_member_id()
                  OR public.is_branch_admin(m.home_branch_id)
                  OR public.is_safeguarding_lead(m.home_branch_id)
              )
        ),
        FALSE);
$$;

-- Outreach management: admin, coordinator, creator, branch admin, or leader
-- of the fellowship/department the program is attributed to.
CREATE OR REPLACE FUNCTION public.can_manage_outreach(p_outreach_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.outreach_programs op
            WHERE op.id = p_outreach_id
              AND (
                  op.coordinator_id = public.current_member_id()
                  OR op.created_by = public.current_member_id()
                  OR public.is_branch_admin(op.branch_id)
                  OR (op.fellowship_id IS NOT NULL
                      AND public.is_fellowship_leader(op.fellowship_id))
                  OR (op.branch_department_id IS NOT NULL
                      AND public.is_department_leader(op.branch_department_id))
              )
        ),
        FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_access_soul_row(
    p_outreach_id UUID,
    p_assigned_member_id UUID,
    p_fellowship_id UUID,
    p_branch_department_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR p_assigned_member_id = public.current_member_id()
        OR (p_fellowship_id IS NOT NULL AND public.is_fellowship_leader(p_fellowship_id))
        OR (p_branch_department_id IS NOT NULL
            AND public.is_department_leader(p_branch_department_id))
        OR public.can_manage_outreach(p_outreach_id),
        FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_access_soul(p_soul_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(EXISTS (
        SELECT 1
        FROM public.souls s
        WHERE s.id = p_soul_id
          AND public.can_access_soul_row(
              s.outreach_id, s.assigned_member_id, s.fellowship_id, s.branch_department_id)
    ), FALSE);
$$;

-- Services: admin, branch admin, or admin-desk volunteer of the service branch
CREATE OR REPLACE FUNCTION public.can_manage_service(p_service_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.services s
            WHERE s.id = p_service_id
              AND (public.is_branch_admin(s.branch_id)
                   OR public.is_admin_desk_member(s.branch_id))
        ),
        FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_manage_fellowship_meeting(p_meeting_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR EXISTS (
            SELECT 1
            FROM public.fellowship_meetings fm
            WHERE fm.id = p_meeting_id
              AND public.is_fellowship_leader(fm.fellowship_id)
        ),
        FALSE);
$$;

-- New Believers pipeline: admin, branch admin, or the assigned teacher/mentor
CREATE OR REPLACE FUNCTION public.can_access_nb_enrollment_row(
    p_branch_id UUID,
    p_teacher_id UUID,
    p_mentor_id UUID
)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(
        public.is_admin()
        OR public.is_branch_admin(p_branch_id)
        OR p_teacher_id = public.current_member_id()
        OR p_mentor_id = public.current_member_id(),
        FALSE);
$$;

CREATE OR REPLACE FUNCTION public.can_access_nb_enrollment(p_enrollment_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
    SELECT COALESCE(EXISTS (
        SELECT 1
        FROM public.new_believer_enrollments e
        WHERE e.id = p_enrollment_id
          AND public.can_access_nb_enrollment_row(e.branch_id, e.teacher_id, e.mentor_id)
    ), FALSE);
$$;

-- ---------------------------------------------------------------------------
-- members (PII, minors, auth columns)
-- ---------------------------------------------------------------------------
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS members_select_policy ON public.members;
CREATE POLICY members_select_policy
ON public.members
FOR SELECT
USING (
    public.can_access_member_row(
        id, home_branch_id, secondary_branch_id, is_at_secondary_branch,
        member_type, date_of_birth, guardian_member_id)
);

DROP POLICY IF EXISTS members_insert_policy ON public.members;
CREATE POLICY members_insert_policy
ON public.members
FOR INSERT
WITH CHECK (
    public.is_admin()
    OR public.is_branch_admin(home_branch_id)
);

-- Safeguarding Leads stamp safeguarding_reviewed_* on minors in their branch.
DROP POLICY IF EXISTS members_update_policy ON public.members;
CREATE POLICY members_update_policy
ON public.members
FOR UPDATE
USING (
    public.is_admin()
    OR id = public.current_member_id()
    OR public.is_branch_admin(home_branch_id)
    OR (public.is_minor(member_type, date_of_birth)
        AND public.is_safeguarding_lead(home_branch_id))
)
WITH CHECK (
    public.is_admin()
    OR id = public.current_member_id()
    OR public.is_branch_admin(home_branch_id)
    OR (public.is_minor(member_type, date_of_birth)
        AND public.is_safeguarding_lead(home_branch_id))
);

DROP POLICY IF EXISTS members_delete_policy ON public.members;
CREATE POLICY members_delete_policy
ON public.members
FOR DELETE
USING (public.is_admin());

-- RLS cannot restrict columns, so privileged columns are guarded by a trigger:
-- only admins change system_role; only admins / branch admins of the member's
-- branch change approval_status or email_verified. Sessions without a member
-- context (migrations, service role) are not affected.
CREATE OR REPLACE FUNCTION public.guard_member_privileged_columns()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
    IF public.current_member_id() IS NULL OR public.is_admin() THEN
        RETURN NEW;
    END IF;

    IF NEW.system_role IS DISTINCT FROM OLD.system_role THEN
        RAISE EXCEPTION 'Only an admin may change members.system_role'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    IF (NEW.approval_status IS DISTINCT FROM OLD.approval_status
        OR NEW.email_verified IS DISTINCT FROM OLD.email_verified)
       AND NOT public.is_branch_admin(OLD.home_branch_id) THEN
        RAISE EXCEPTION 'Only an admin or branch admin may change approval_status or email_verified'
            USING ERRCODE = 'insufficient_privilege';
    END IF;

    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS members_guard_privileged_columns ON public.members;
CREATE TRIGGER members_guard_privileged_columns
    BEFORE UPDATE ON public.members
    FOR EACH ROW
    EXECUTE FUNCTION public.guard_member_privileged_columns();

-- ---------------------------------------------------------------------------
-- branch_leadership (display-only pastoral appointments)
-- ---------------------------------------------------------------------------
ALTER TABLE public.branch_leadership ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS branch_leadership_select_policy ON public.branch_leadership;
CREATE POLICY branch_leadership_select_policy
ON public.branch_leadership
FOR SELECT
USING (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR public.is_branch_admin(branch_id)
);

DROP POLICY IF EXISTS branch_leadership_write_policy ON public.branch_leadership;
CREATE POLICY branch_leadership_write_policy
ON public.branch_leadership
FOR ALL
USING (public.is_admin() OR public.is_branch_system_admin(branch_id))
WITH CHECK (public.is_admin() OR public.is_branch_system_admin(branch_id));

-- ---------------------------------------------------------------------------
-- member_roles (RBAC grants)
-- ---------------------------------------------------------------------------
ALTER TABLE public.member_roles ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS member_roles_select_policy ON public.member_roles;
CREATE POLICY member_roles_select_policy
ON public.member_roles
FOR SELECT
USING (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR public.is_branch_admin(branch_id)
);

-- Branch-scoped grants need branch:rbac (Branch System Admin). Fellowship and
-- department grants are written through when leaders are assigned, which
-- requires only branch:write.
DROP POLICY IF EXISTS member_roles_write_policy ON public.member_roles;
CREATE POLICY member_roles_write_policy
ON public.member_roles
FOR ALL
USING (
    public.is_admin()
    OR public.is_branch_system_admin(branch_id)
    OR (scope_kind IN ('fellowship', 'department') AND public.is_branch_admin(branch_id))
)
WITH CHECK (
    public.is_admin()
    OR public.is_branch_system_admin(branch_id)
    OR (scope_kind IN ('fellowship', 'department') AND public.is_branch_admin(branch_id))
);

-- ---------------------------------------------------------------------------
-- consent_records (versioned; new versions are inserted, not edited)
-- ---------------------------------------------------------------------------
ALTER TABLE public.consent_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS consent_records_select_policy ON public.consent_records;
CREATE POLICY consent_records_select_policy
ON public.consent_records
FOR SELECT
USING (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS consent_records_insert_policy ON public.consent_records;
CREATE POLICY consent_records_insert_policy
ON public.consent_records
FOR INSERT
WITH CHECK (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS consent_records_admin_policy ON public.consent_records;
CREATE POLICY consent_records_admin_policy
ON public.consent_records
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- member_health_records (safeguarding data)
-- ---------------------------------------------------------------------------
ALTER TABLE public.member_health_records ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS member_health_records_policy ON public.member_health_records;
CREATE POLICY member_health_records_policy
ON public.member_health_records
FOR ALL
USING (public.can_access_safeguarding(member_id))
WITH CHECK (public.can_access_safeguarding(member_id));

-- ---------------------------------------------------------------------------
-- email_change_requests (token hashes; writes go through the service role)
-- ---------------------------------------------------------------------------
ALTER TABLE public.email_change_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS email_change_requests_select_policy ON public.email_change_requests;
CREATE POLICY email_change_requests_select_policy
ON public.email_change_requests
FOR SELECT
USING (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS email_change_requests_write_policy ON public.email_change_requests;
CREATE POLICY email_change_requests_write_policy
ON public.email_change_requests
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- notification_preferences / notification_events (private to the member)
-- ---------------------------------------------------------------------------
ALTER TABLE public.notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notification_preferences_policy ON public.notification_preferences;
CREATE POLICY notification_preferences_policy
ON public.notification_preferences
FOR ALL
USING (public.is_admin() OR member_id = public.current_member_id())
WITH CHECK (public.is_admin() OR member_id = public.current_member_id());

ALTER TABLE public.notification_events ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS notification_events_select_policy ON public.notification_events;
CREATE POLICY notification_events_select_policy
ON public.notification_events
FOR SELECT
USING (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS notification_events_write_policy ON public.notification_events;
CREATE POLICY notification_events_write_policy
ON public.notification_events
FOR ALL
USING (public.is_admin())
WITH CHECK (public.is_admin());

-- ---------------------------------------------------------------------------
-- audit_log (application security events: sign-ins, role grants, ...)
-- ---------------------------------------------------------------------------
-- Append-only: anyone may insert (sign-in failures have no identity); no
-- UPDATE/DELETE policy exists, so those are denied to RLS-bound roles.
ALTER TABLE public.audit_log ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS audit_log_select_policy ON public.audit_log;
CREATE POLICY audit_log_select_policy
ON public.audit_log
FOR SELECT
USING (public.is_admin() OR actor_member_id = public.current_member_id());

DROP POLICY IF EXISTS audit_log_insert_policy ON public.audit_log;
CREATE POLICY audit_log_insert_policy
ON public.audit_log
FOR INSERT
WITH CHECK (TRUE);

-- ---------------------------------------------------------------------------
-- souls (outreach PII)
-- ---------------------------------------------------------------------------
ALTER TABLE public.souls ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS souls_policy ON public.souls;
CREATE POLICY souls_policy
ON public.souls
FOR ALL
USING (public.can_access_soul_row(outreach_id, assigned_member_id, fellowship_id, branch_department_id))
WITH CHECK (public.can_access_soul_row(outreach_id, assigned_member_id, fellowship_id, branch_department_id));

-- ---------------------------------------------------------------------------
-- follow_ups (soul follow-up notes; member_id is the member doing the follow-up)
-- ---------------------------------------------------------------------------
ALTER TABLE public.follow_ups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS follow_ups_policy ON public.follow_ups;
CREATE POLICY follow_ups_policy
ON public.follow_ups
FOR ALL
USING (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR public.can_access_soul(soul_id)
)
WITH CHECK (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR public.can_access_soul(soul_id)
);

-- ---------------------------------------------------------------------------
-- outreach_participants
-- ---------------------------------------------------------------------------
ALTER TABLE public.outreach_participants ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS outreach_participants_select_policy ON public.outreach_participants;
CREATE POLICY outreach_participants_select_policy
ON public.outreach_participants
FOR SELECT
USING (member_id = public.current_member_id() OR public.can_manage_outreach(outreach_id));

DROP POLICY IF EXISTS outreach_participants_write_policy ON public.outreach_participants;
CREATE POLICY outreach_participants_write_policy
ON public.outreach_participants
FOR ALL
USING (public.can_manage_outreach(outreach_id))
WITH CHECK (public.can_manage_outreach(outreach_id));

-- ---------------------------------------------------------------------------
-- service_attendance
-- ---------------------------------------------------------------------------
ALTER TABLE public.service_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS service_attendance_select_policy ON public.service_attendance;
CREATE POLICY service_attendance_select_policy
ON public.service_attendance
FOR SELECT
USING (member_id = public.current_member_id() OR public.can_manage_service(service_id));

DROP POLICY IF EXISTS service_attendance_write_policy ON public.service_attendance;
CREATE POLICY service_attendance_write_policy
ON public.service_attendance
FOR ALL
USING (public.can_manage_service(service_id))
WITH CHECK (public.can_manage_service(service_id));

-- ---------------------------------------------------------------------------
-- fellowship_meeting_attendance
-- ---------------------------------------------------------------------------
ALTER TABLE public.fellowship_meeting_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fellowship_meeting_attendance_select_policy ON public.fellowship_meeting_attendance;
CREATE POLICY fellowship_meeting_attendance_select_policy
ON public.fellowship_meeting_attendance
FOR SELECT
USING (member_id = public.current_member_id() OR public.can_manage_fellowship_meeting(meeting_id));

DROP POLICY IF EXISTS fellowship_meeting_attendance_write_policy ON public.fellowship_meeting_attendance;
CREATE POLICY fellowship_meeting_attendance_write_policy
ON public.fellowship_meeting_attendance
FOR ALL
USING (public.can_manage_fellowship_meeting(meeting_id))
WITH CHECK (public.can_manage_fellowship_meeting(meeting_id));

-- ---------------------------------------------------------------------------
-- fellowship_followups / department_followups (pastoral notes about a member;
-- the subject member does not get access)
-- ---------------------------------------------------------------------------
ALTER TABLE public.fellowship_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fellowship_followups_policy ON public.fellowship_followups;
CREATE POLICY fellowship_followups_policy
ON public.fellowship_followups
FOR ALL
USING (
    public.is_admin()
    OR recorded_by_id = public.current_member_id()
    OR assigned_to_id = public.current_member_id()
    OR public.is_fellowship_leader(fellowship_id)
)
WITH CHECK (
    public.is_admin()
    OR recorded_by_id = public.current_member_id()
    OR assigned_to_id = public.current_member_id()
    OR public.is_fellowship_leader(fellowship_id)
);

ALTER TABLE public.department_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS department_followups_policy ON public.department_followups;
CREATE POLICY department_followups_policy
ON public.department_followups
FOR ALL
USING (
    public.is_admin()
    OR recorded_by_id = public.current_member_id()
    OR assigned_to_id = public.current_member_id()
    OR public.is_department_leader(branch_department_id)
)
WITH CHECK (
    public.is_admin()
    OR recorded_by_id = public.current_member_id()
    OR assigned_to_id = public.current_member_id()
    OR public.is_department_leader(branch_department_id)
);

-- ---------------------------------------------------------------------------
-- New Believers pipeline
-- ---------------------------------------------------------------------------
ALTER TABLE public.new_believer_enrollments ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS new_believer_enrollments_policy ON public.new_believer_enrollments;
CREATE POLICY new_believer_enrollments_policy
ON public.new_believer_enrollments
FOR ALL
USING (public.can_access_nb_enrollment_row(branch_id, teacher_id, mentor_id))
WITH CHECK (public.can_access_nb_enrollment_row(branch_id, teacher_id, mentor_id));

ALTER TABLE public.new_believer_attendance ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS new_believer_attendance_policy ON public.new_believer_attendance;
CREATE POLICY new_believer_attendance_policy
ON public.new_believer_attendance
FOR ALL
USING (
    public.is_admin()
    OR recorded_by = public.current_member_id()
    OR public.can_access_nb_enrollment(enrollment_id)
)
WITH CHECK (
    public.is_admin()
    OR recorded_by = public.current_member_id()
    OR public.can_access_nb_enrollment(enrollment_id)
);

ALTER TABLE public.mentor_followups ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS mentor_followups_policy ON public.mentor_followups;
CREATE POLICY mentor_followups_policy
ON public.mentor_followups
FOR ALL
USING (
    public.is_admin()
    OR mentor_member_id = public.current_member_id()
    OR created_by = public.current_member_id()
    OR public.can_access_nb_enrollment(enrollment_id)
)
WITH CHECK (
    public.is_admin()
    OR mentor_member_id = public.current_member_id()
    OR created_by = public.current_member_id()
    OR public.can_access_nb_enrollment(enrollment_id)
);

-- ---------------------------------------------------------------------------
-- fellowship_join_requests / department_join_requests
-- Members may file and read their own request; only leaders review. Members
-- cannot update their own request (that would let them approve it).
-- ---------------------------------------------------------------------------
ALTER TABLE public.fellowship_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS fellowship_join_requests_select_policy ON public.fellowship_join_requests;
CREATE POLICY fellowship_join_requests_select_policy
ON public.fellowship_join_requests
FOR SELECT
USING (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR public.is_fellowship_leader(fellowship_id)
);

DROP POLICY IF EXISTS fellowship_join_requests_insert_policy ON public.fellowship_join_requests;
CREATE POLICY fellowship_join_requests_insert_policy
ON public.fellowship_join_requests
FOR INSERT
WITH CHECK (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS fellowship_join_requests_review_policy ON public.fellowship_join_requests;
CREATE POLICY fellowship_join_requests_review_policy
ON public.fellowship_join_requests
FOR ALL
USING (public.is_admin() OR public.is_fellowship_leader(fellowship_id))
WITH CHECK (public.is_admin() OR public.is_fellowship_leader(fellowship_id));

ALTER TABLE public.department_join_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS department_join_requests_select_policy ON public.department_join_requests;
CREATE POLICY department_join_requests_select_policy
ON public.department_join_requests
FOR SELECT
USING (
    public.is_admin()
    OR member_id = public.current_member_id()
    OR interviewer_one_id = public.current_member_id()
    OR interviewer_two_id = public.current_member_id()
    OR public.is_department_leader(branch_department_id)
);

DROP POLICY IF EXISTS department_join_requests_insert_policy ON public.department_join_requests;
CREATE POLICY department_join_requests_insert_policy
ON public.department_join_requests
FOR INSERT
WITH CHECK (public.is_admin() OR member_id = public.current_member_id());

DROP POLICY IF EXISTS department_join_requests_review_policy ON public.department_join_requests;
CREATE POLICY department_join_requests_review_policy
ON public.department_join_requests
FOR ALL
USING (
    public.is_admin()
    OR interviewer_one_id = public.current_member_id()
    OR interviewer_two_id = public.current_member_id()
    OR public.is_department_leader(branch_department_id)
)
WITH CHECK (
    public.is_admin()
    OR interviewer_one_id = public.current_member_id()
    OR interviewer_two_id = public.current_member_id()
    OR public.is_department_leader(branch_department_id)
);

-- ---------------------------------------------------------------------------
-- form_submissions (altar calls, baptisms, first-time visitors, ...)
-- The API narrows admin-desk volunteers to front-desk form types; the database
-- grants the branch-level superset.
-- ---------------------------------------------------------------------------
ALTER TABLE public.form_submissions ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS form_submissions_policy ON public.form_submissions;
CREATE POLICY form_submissions_policy
ON public.form_submissions
FOR ALL
USING (
    public.is_admin()
    OR submitted_by = public.current_member_id()
    OR public.is_branch_admin(branch_id)
    OR public.is_admin_desk_member(branch_id)
)
WITH CHECK (
    public.is_admin()
    OR submitted_by = public.current_member_id()
    OR public.is_branch_admin(branch_id)
    OR public.is_admin_desk_member(branch_id)
);

-- ============================================================================
-- END OF ROW-LEVEL SECURITY
-- ============================================================================
