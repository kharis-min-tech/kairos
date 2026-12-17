# RLS Test Users Guide

- Script: `database/migrations/13_rls_test_users.sql`

For development and testing only.

## What It Does

1. Maps three logins to real members (it fails with a clear message if none exist):
   - `u_member`: active, approved, non-admin adult member with no active grants and no children.
   - `u_branch_admin`: member holding an active Branch System Admin (preferred) or Branch Data Admin grant.
   - `u_admin`: member with `system_role = 'admin'`.
2. Creates group roles `kairos_member`, `kairos_branch_admin`, `kairos_admin` and login roles `u_member`, `u_branch_admin`, `u_admin`.
3. Grants the minimum for RLS testing: `CONNECT`, `USAGE` on `public`, `SELECT` on the tested tables (`members`, `member_roles`, `roles`, `branches`, `branch_leadership`, `member_health_records`, `souls`, `follow_ups`, `service_attendance`, `audit_log`, and `row_audit_log` if present) and `UPDATE` on `members`.
4. Sets `app.member_id` as a role-level default for each login. No admin flag is needed: admin status is read from `members.system_role`.

## Run It

Requires seed data (`npx turbo db:fresh`) and scripts 09 and 11 applied. Run as a superuser or the database owner:

```bash
cd database/migrations
psql -d kairos -f 13_rls_test_users.sql
```

## Default Test Credentials

- `u_member` / `kairos_member_pw`
- `u_branch_admin` / `kairos_branch_admin_pw`
- `u_admin` / `kairos_admin_pw`

Change these passwords outside local development.

## Login Examples And Queries

### 1) Member

```bash
PGPASSWORD='kairos_member_pw' psql -h localhost -U u_member -d kairos
```

```sql
SELECT current_user, current_setting('app.member_id', true) AS app_member_id;

SELECT id, first_name, last_name, home_branch_id
FROM members
ORDER BY last_name;
```

Expected: only the mapped member's own row.

### 2) Branch admin

```bash
PGPASSWORD='kairos_branch_admin_pw' psql -h localhost -U u_branch_admin -d kairos
```

```sql
SELECT current_user, current_setting('app.member_id', true) AS app_member_id;

SELECT id, first_name, last_name, home_branch_id
FROM members
ORDER BY last_name;
```

Expected: members of the admin's branch (including minors, which branch admins may access) and the admin's own row. Nothing from other branches.

### 3) Admin

```bash
PGPASSWORD='kairos_admin_pw' psql -h localhost -U u_admin -d kairos
```

```sql
SELECT current_user, current_setting('app.member_id', true) AS app_member_id;

SELECT count(*) FROM members;
SELECT count(*) FROM row_audit_log;
```

Expected: all members and all audit rows.

## Trying Another Identity

Within a session, switch who the policies see with:

```sql
SELECT set_config('app.member_id', '<members.id>', false);
```

An empty or malformed value is treated as "no identity" and returns no member-scoped rows.
