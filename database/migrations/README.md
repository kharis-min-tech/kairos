# Database Security, Auditing and Staging Scripts

The Kairos schema is managed by Drizzle (`packages/database`): TypeScript definitions in `src/schema`, raw SQL migrations in `drizzle/`, UUID primary keys, everything in the `public` schema. The scripts in this directory are applied **on top of** that schema.

## Setup

```bash
# 1. Build the schema (and seed data) with Drizzle
npx turbo db:fresh            # or: npm run db:migrate --workspace=@kairos/database

# 2. Apply the security layer as the table owner (the role that ran the migrations)
cd database/migrations
psql -d kairos -v ON_ERROR_STOP=1 -f 09_row_level_security.sql
psql -d kairos -v ON_ERROR_STOP=1 -f 11_audit_trail.sql
psql -d kairos -v ON_ERROR_STOP=1 -f 12_pgaudit.sql      # needs ALTER DATABASE rights
```

`db:fresh` / `db:drop` run `DROP SCHEMA public CASCADE`, which removes the RLS functions, policies, audit table and triggers. **Re-run 09, 11 and 12 after every `db:fresh`.** All scripts are idempotent.

## Scripts

| Script | Purpose | Required |
|--------|---------|----------|
| `09_row_level_security.sql` | Helper functions, RLS policies, privileged-column guard on `members` | Yes |
| `11_audit_trail.sql` | `row_audit_log` table and trigger-based row auditing of sensitive tables | Yes |
| `12_pgaudit.sql` | Native statement logging (`log_statement='mod'`, `log_duration`, parameters hidden) | Yes |
| `09_staging_schema.sql` | `staging` schema mirroring every `public` table, for ETL and legacy loads | Optional |
| `10_rls_smoke_tests.sql` | Assertions for the RLS rules (see `RLS_SMOKE_TESTS.md`) | Optional |
| `13_rls_test_users.sql` | `u_member`, `u_branch_admin`, `u_admin` login roles (see `RLS_TEST_USERS.md`) | Optional |
| `14_audit_members_demo.sql` | Demonstrates row auditing and credential redaction on `members` | Optional |

Order: `09_row_level_security` → `11_audit_trail` → `12_pgaudit`. Test scripts run afterwards (`13` → `10`). `09_staging_schema.sql` is independent of the others.

See [AUDITING.md](AUDITING.md) for the two audit layers.

## Row-Level Security model

RLS mirrors the application's authorization model (`apps/api/src/lib/grants.ts`), so the database enforces the same boundaries as the API:

- `members.system_role = 'admin'` is the break-glass platform admin and sees everything. It is **read from the database**, not from a session flag.
- Authority comes from active `member_roles` grants (role + `scope_kind` + `scope_id`):

  | Role name | Scope | Used as |
  |-----------|-------|---------|
  | Branch System Admin | `branch` | `branch:read/write/rbac` |
  | Branch Data Admin | `branch` | `branch:read/write` |
  | Safeguarding Lead | `branch` | minors' records and health data |
  | Fellowship Leader | `fellowship` | that fellowship |
  | Department Lead / Department Deputy | `department` (`branch_departments.id`) | that department |

  A branch-tier grant also covers fellowships and departments in that branch.
- "Pastor" is a display-only honorific (`members.honorific`, `branch_leadership`) and grants nothing.

### Session context

The connection must identify the acting member for each transaction:

```sql
SELECT set_config('app.member_id', '<members.id>', true);   -- true = transaction-local
```

A missing or malformed value means "no identity": no member-scoped rows are visible. Pre-identity flows (sign-in, self sign-up, password reset, sign-in-failure audit events) have no member and must run on a privileged service role (table owner or `BYPASSRLS`); the policies are written for roles acting on behalf of an identified member. Table owners and superusers bypass RLS.

### Policy summary

| Table(s) | Who can read | Who can write |
|----------|--------------|---------------|
| `members` | admin; self; guardian; branch admin (home or active secondary branch); Safeguarding Lead (minors only); fellowship/department leaders (non-minor members of their group) | admin; self; branch admin; Safeguarding Lead (minors) · insert: admin / branch admin · delete: admin |
| `branch_leadership` | admin; self; branch admin | admin; Branch System Admin |
| `member_roles` | admin; self; branch admin | admin; Branch System Admin (branch grants); branch admin (fellowship/department grants) |
| `member_health_records` | admin; guardian; branch admin; Safeguarding Lead | same |
| `consent_records` | admin; self | self insert; admin all |
| `email_change_requests`, `notification_events` | admin; self | admin |
| `notification_preferences` | admin; self | admin; self |
| `audit_log` | admin; own events | insert only (append-only) |
| `souls`, `follow_ups`, `outreach_participants` | admin; assigned member / follow-up author; outreach coordinator or creator; branch admin; fellowship/department leader of the program | same |
| `service_attendance` | self; admin; branch admin; Admin-department volunteers | admin; branch admin; Admin-department volunteers |
| `fellowship_meeting_attendance` | self; admin; fellowship leader / branch admin | admin; fellowship leader / branch admin |
| `fellowship_followups`, `department_followups` | admin; recorder; assignee; group leader / branch admin (not the subject) | same |
| `new_believer_enrollments`, `new_believer_attendance`, `mentor_followups` | admin; branch admin; assigned teacher / mentor | same |
| `fellowship_join_requests`, `department_join_requests` | admin; requester; group leader / branch admin (department: interviewers) | requester inserts; leaders/interviewers review |
| `form_submissions` | admin; submitter; branch admin; Admin-department volunteers | same |
| `row_audit_log` | admin | none (written by trigger) |

Not covered by RLS (reference data, no personal data): `regions`, `branches`, `roles`, `departments`, `branch_departments`, `fellowships`, `fellowship_members`, `department_members`, `services`, rota tables, uniform tables, `new_believer_sessions`, `fellowship_meetings`, `outreach_programs`.

Notes:
- RLS filters rows, not columns. The API still redacts a minor's sensitive fields for viewers without safeguarding access.
- Because RLS cannot restrict columns, a `BEFORE UPDATE` trigger on `members` blocks non-admins from changing `system_role`, and anyone other than an admin or the member's branch admin from changing `approval_status` or `email_verified`.
- Peers in the same branch are intentionally **not** granted read access to each other's `members` rows at database level (the API's directory view is served by a privileged connection).
- Admin-desk volunteers get the branch-level superset of `form_submissions`; the API narrows them to front-desk form types.

### Adding a table

When a new Drizzle table holds personal or authority data, add RLS policies to `09_row_level_security.sql` and an entry (with any credential columns to redact) to the allowlist in `11_audit_trail.sql`.

## Staging schema

`09_staging_schema.sql` recreates the `staging` schema from `public` (`CREATE TABLE ... LIKE ... INCLUDING ALL`, so columns, defaults, checks and unique indexes carry over; foreign keys, triggers and RLS do not). Re-run it after schema changes. It drops `staging` first, so it destroys staged data.

`database/staging_seed_legacy_groups.py` generates `database/staging_seed_legacy_groups.sql` (branches, departments, K-Groups and placeholder lead members with an unusable password hash) from the legacy groups JSON:

```bash
python3 database/staging_seed_legacy_groups.py --json-path /path/to/getAllGroups.json
psql -d kairos -v ON_ERROR_STOP=1 -f database/migrations/09_staging_schema.sql
psql -d kairos -v ON_ERROR_STOP=1 -f database/staging_seed_legacy_groups.sql
```

## Troubleshooting

- **`function current_member_id() does not exist` / policies missing after `db:fresh`**: re-run 09, 11, 12.
- **Everything returns zero rows for an app role**: `app.member_id` is not set for the transaction, or the role has no `GRANT` on the table (RLS filters rows; privileges still apply).
- **`12_pgaudit.sql` permission error**: it needs rights to `ALTER DATABASE` (settings such as `log_statement` are superuser-only).
- **RLS seems ignored**: the connecting role is the table owner, a superuser or has `BYPASSRLS`.
