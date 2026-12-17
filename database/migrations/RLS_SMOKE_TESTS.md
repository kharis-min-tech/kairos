# RLS Smoke Tests Guide

- Script: `database/migrations/10_rls_smoke_tests.sql`
- Validates: the rules in `09_row_level_security.sql`

## What It Tests

Using dynamically selected sample data:

1. **Branch admin isolation** (a Branch System Admin / Branch Data Admin with a single branch grant)
   - A1/A2: sees a member in their own branch, not a member in another branch.
   - A3: sees their own row.
   - A4: sees no `member_roles` rows outside their branch (other than their own).
   - A5: cannot change `members.system_role` (guard trigger, `insufficient_privilege`).
2. **Plain member**
   - B1: sees exactly one `members` row — their own.
   - B2/B3: can update their own row, not another member's.
   - B4/B5: cannot change their own `system_role` or `approval_status`.
3. **Sensitive and audit data hidden from a plain member**
   - C1: no `member_health_records`.
   - C2: `audit_log` shows only their own events.
   - C3/C4: no `row_audit_log` rows, for the member or the branch admin.
4. **Admin**
   - D1: sees members from both branches.

## How It Works

1. Pre-flight guards abort the run if the login is a superuser, has `BYPASSRLS`, owns `public.members`, or is not mapped to an admin member. Sample data is discovered under the admin context, because a non-owner role sees no rows until an identity is set.
2. It switches identity with `set_config('app.member_id', ..., true)`. Admin status comes from `members.system_role`, so there is no admin flag to set.
3. Each rule is an assertion that raises a labelled exception (for example `RLS FAIL A2`); success raises a pass notice.
4. Everything runs inside `BEGIN ... ROLLBACK`; nothing is committed.

## How To Run

Prerequisites:

1. Schema, seed data and policies applied (`db:fresh`, then `09_row_level_security.sql` and `11_audit_trail.sql`).
2. Test logins created with `13_rls_test_users.sql` (see `RLS_TEST_USERS.md`).
3. Seed data with at least one branch admin, one plain member in that branch, and one plain member in another branch.

```bash
cd database/migrations
PGPASSWORD='kairos_admin_pw' psql -h localhost -U u_admin -d kairos -f 10_rls_smoke_tests.sql
```

Expected outcome:

- Success: `NOTICE: RLS smoke tests passed for role u_admin (...)`.
- Failure: execution stops with a descriptive exception, for example `RLS FAIL A2: branch admin should NOT see other-branch member ...`.
