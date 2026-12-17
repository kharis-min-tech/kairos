-- ============================================================================
-- Kairos Church Administration System - RLS Smoke Tests
-- File: 10_rls_smoke_tests.sql
-- Purpose: Smoke-test the row-level security in 09_row_level_security.sql for
--          member, branch admin and admin contexts using dynamic sample data
-- ============================================================================
-- Execution: Optional/manual
-- Dependencies: Drizzle migrations + seed data, 09, 11, 13 (test users)
-- ============================================================================

-- IMPORTANT
-- 1) Run as `u_admin` (created by 13_rls_test_users.sql). Sample data is
--    discovered under that login's admin context, because a non-owner role sees
--    no rows until an identity is set.
-- 2) The role must NOT be a superuser, have BYPASSRLS, or own the tables.
-- 3) This script runs in a transaction and ends with ROLLBACK.

BEGIN;

DO $$
DECLARE
    v_is_super BOOLEAN;
    v_bypass_rls BOOLEAN;
    v_owns_members BOOLEAN;

    v_admin_member_id UUID;
    v_ba_member_id UUID;
    v_ba_branch_id UUID;
    v_member_id UUID;
    v_other_branch_member_id UUID;

    v_count BIGINT;
    v_rows_updated INTEGER;
BEGIN
    SELECT r.rolsuper, r.rolbypassrls
    INTO v_is_super, v_bypass_rls
    FROM pg_roles r
    WHERE r.rolname = current_user;

    SELECT (c.relowner = r.oid)
    INTO v_owns_members
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_roles r ON r.rolname = current_user
    WHERE n.nspname = 'public'
      AND c.relname = 'members';

    IF COALESCE(v_is_super, FALSE) OR COALESCE(v_bypass_rls, FALSE) OR COALESCE(v_owns_members, FALSE) THEN
        RAISE EXCEPTION
            'Current role (%) bypasses RLS (superuser/bypassrls/owner). Use u_admin from 13_rls_test_users.sql.',
            current_user;
    END IF;

    IF NOT public.is_admin() THEN
        RAISE EXCEPTION
            'Current role (%) is not mapped to an admin member (app.member_id = %). Run as u_admin.',
            current_user, current_setting('app.member_id', true);
    END IF;

    v_admin_member_id := public.current_member_id();

    -- Branch admin with exactly one branch-scoped grant, who is not a platform admin.
    SELECT mr.member_id, mr.scope_id
    INTO v_ba_member_id, v_ba_branch_id
    FROM public.member_roles mr
    JOIN public.roles r ON r.id = mr.role_id
    JOIN public.members m ON m.id = mr.member_id
    WHERE mr.is_active = TRUE
      AND mr.scope_kind = 'branch'
      AND r.role_name IN ('Branch System Admin', 'Branch Data Admin')
      AND m.is_active = TRUE
      AND m.system_role = 'member'
      AND (
          SELECT COUNT(DISTINCT x.scope_id)
          FROM public.member_roles x
          WHERE x.member_id = mr.member_id AND x.is_active = TRUE AND x.scope_kind = 'branch'
      ) = 1
    ORDER BY mr.scope_id, mr.member_id
    LIMIT 1;

    IF v_ba_member_id IS NULL THEN
        RAISE EXCEPTION 'No branch admin (Branch System Admin / Branch Data Admin) found. Seed data or create a grant first.';
    END IF;

    -- Plain member in the branch admin's branch: no grants, adult, not a guardian.
    SELECT m.id
    INTO v_member_id
    FROM public.members m
    WHERE m.home_branch_id = v_ba_branch_id
      AND m.id <> v_ba_member_id
      AND m.is_active = TRUE
      AND m.system_role = 'member'
      AND NOT public.is_minor(m.member_type, m.date_of_birth)
      AND NOT EXISTS (SELECT 1 FROM public.member_roles x WHERE x.member_id = m.id AND x.is_active = TRUE)
      AND NOT EXISTS (SELECT 1 FROM public.members c WHERE c.guardian_member_id = m.id)
    ORDER BY m.id
    LIMIT 1;

    -- Adult in another branch, not reachable through the branch admin's secondary branch.
    SELECT m.id
    INTO v_other_branch_member_id
    FROM public.members m
    WHERE m.home_branch_id <> v_ba_branch_id
      AND m.secondary_branch_id IS DISTINCT FROM v_ba_branch_id
      AND m.is_active = TRUE
      AND m.system_role = 'member'
      AND NOT public.is_minor(m.member_type, m.date_of_birth)
      AND NOT EXISTS (SELECT 1 FROM public.member_roles x WHERE x.member_id = m.id AND x.is_active = TRUE)
    ORDER BY m.id
    LIMIT 1;

    IF v_member_id IS NULL OR v_other_branch_member_id IS NULL THEN
        RAISE EXCEPTION 'Need a plain member in the branch admin''s branch and one in another branch to run tests.';
    END IF;

    -- ---------------------------------------------------------------------
    -- Test A: Branch admin sees own branch, not other branches
    -- ---------------------------------------------------------------------
    PERFORM set_config('app.member_id', v_ba_member_id::TEXT, TRUE);

    SELECT COUNT(*) INTO v_count FROM public.members WHERE id = v_member_id;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'RLS FAIL A1: branch admin should see same-branch member %, got count %', v_member_id, v_count;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.members WHERE id = v_other_branch_member_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'RLS FAIL A2: branch admin should NOT see other-branch member %, got count %', v_other_branch_member_id, v_count;
    END IF;

    SELECT COUNT(*) INTO v_count FROM public.members WHERE id = v_ba_member_id;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'RLS FAIL A3: branch admin should see own row, got count %', v_count;
    END IF;

    SELECT COUNT(*) INTO v_count
    FROM public.member_roles
    WHERE branch_id <> v_ba_branch_id
      AND member_id <> v_ba_member_id;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'RLS FAIL A4: branch admin can see % member_roles rows outside own branch', v_count;
    END IF;

    -- A5: branch admins cannot promote anyone to platform admin (guard trigger).
    BEGIN
        UPDATE public.members SET system_role = 'admin' WHERE id = v_member_id;
        RAISE EXCEPTION 'RLS FAIL A5: branch admin changed members.system_role';
    EXCEPTION
        WHEN insufficient_privilege THEN
            NULL;
    END;

    -- ---------------------------------------------------------------------
    -- Test B: Member sees and updates only their own row
    -- ---------------------------------------------------------------------
    PERFORM set_config('app.member_id', v_member_id::TEXT, TRUE);

    SELECT COUNT(*) INTO v_count FROM public.members;
    IF v_count <> 1 THEN
        RAISE EXCEPTION 'RLS FAIL B1: plain member should see exactly their own row, got count %', v_count;
    END IF;

    UPDATE public.members SET updated_at = updated_at WHERE id = v_member_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
    IF v_rows_updated <> 1 THEN
        RAISE EXCEPTION 'RLS FAIL B2: member should update own row exactly once, got %', v_rows_updated;
    END IF;

    UPDATE public.members SET updated_at = updated_at WHERE id = v_other_branch_member_id;
    GET DIAGNOSTICS v_rows_updated = ROW_COUNT;
    IF v_rows_updated <> 0 THEN
        RAISE EXCEPTION 'RLS FAIL B3: member should NOT update another row, got % rows updated', v_rows_updated;
    END IF;

    -- B4/B5: a member cannot self-promote or self-approve (guard trigger).
    BEGIN
        UPDATE public.members SET system_role = 'admin' WHERE id = v_member_id;
        RAISE EXCEPTION 'RLS FAIL B4: member changed their own system_role';
    EXCEPTION
        WHEN insufficient_privilege THEN
            NULL;
    END;

    BEGIN
        UPDATE public.members
           SET approval_status = CASE WHEN approval_status = 'approved' THEN 'pending' ELSE 'approved' END
         WHERE id = v_member_id;
        RAISE EXCEPTION 'RLS FAIL B5: member changed their own approval_status';
    EXCEPTION
        WHEN insufficient_privilege THEN
            NULL;
    END;

    -- ---------------------------------------------------------------------
    -- Test C: Safeguarding and audit data are hidden from a plain member
    -- ---------------------------------------------------------------------
    SELECT COUNT(*) INTO v_count FROM public.member_health_records;
    IF v_count <> 0 THEN
        RAISE EXCEPTION 'RLS FAIL C1: plain member can see % health records', v_count;
    END IF;

    IF EXISTS (
        SELECT 1 FROM public.audit_log WHERE actor_member_id IS DISTINCT FROM v_member_id
    ) THEN
        RAISE EXCEPTION 'RLS FAIL C2: member can see audit_log rows of other actors';
    END IF;

    IF to_regclass('public.row_audit_log') IS NOT NULL THEN
        SELECT COUNT(*) INTO v_count FROM public.row_audit_log;
        IF v_count <> 0 THEN
            RAISE EXCEPTION 'RLS FAIL C3: plain member can see % row_audit_log rows', v_count;
        END IF;

        PERFORM set_config('app.member_id', v_ba_member_id::TEXT, TRUE);
        SELECT COUNT(*) INTO v_count FROM public.row_audit_log;
        IF v_count <> 0 THEN
            RAISE EXCEPTION 'RLS FAIL C4: branch admin can see % row_audit_log rows', v_count;
        END IF;
    END IF;

    -- ---------------------------------------------------------------------
    -- Test D: Admin context sees every selected row
    -- ---------------------------------------------------------------------
    PERFORM set_config('app.member_id', v_admin_member_id::TEXT, TRUE);

    SELECT COUNT(*) INTO v_count
    FROM public.members
    WHERE id IN (v_member_id, v_other_branch_member_id);
    IF v_count <> 2 THEN
        RAISE EXCEPTION 'RLS FAIL D1: admin should see both rows, got count %', v_count;
    END IF;

    RAISE NOTICE 'RLS smoke tests passed for role % (branch admin %, branch %, member %, other-branch member %).',
        current_user, v_ba_member_id, v_ba_branch_id, v_member_id, v_other_branch_member_id;
END
$$ LANGUAGE plpgsql;

ROLLBACK;

-- ==========================================================================
-- END OF RLS SMOKE TESTS
-- ==========================================================================
