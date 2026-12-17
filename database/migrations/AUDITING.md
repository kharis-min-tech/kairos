# Auditing Guide

Kairos audits at three layers:

1. **Application security events** — `audit_log` (Drizzle migration `0035`), written by the API: sign-ins, password and e-mail changes, role grants and revokes.
2. **Row-change audit** — `row_audit_log` (`11_audit_trail.sql`): database triggers store before/after row images for sensitive tables, independent of the application.
3. **Native PostgreSQL statement logging** — `12_pgaudit.sql`: statement and timing visibility in the server log.

| | `audit_log` | `row_audit_log` | Server log |
|---|---|---|---|
| Written by | API (`recordAuditEvent`) | Database triggers | PostgreSQL |
| Answers | Who signed in / was granted what? | What did this row look like before and after? | Which statements ran, how long? |
| Read access | Admin; members read their own events (`GET /me/audit-log`) | Admin only | Server log access |

## Scripts

1. `11_audit_trail.sql`
   - Creates `public.row_audit_log` and its indexes (RLS: admin-only `SELECT`).
   - Creates `public.audit_row_change()` (`SECURITY DEFINER`), which stores `old_row` / `new_row` as JSONB.
   - Attaches the `audit_row_changes` trigger to the allowlisted tables only.
2. `12_pgaudit.sql`
   - `log_statement = 'mod'` (data-changing and DDL statements) and `log_duration = 'on'`.
   - `log_parameter_max_length = 0` (PostgreSQL 13+) so bound parameter values are never written to the log. The API uses bound parameters and `members` holds `password_hash` and `password_reset_token`.

Both are idempotent. `db:fresh` drops the `public` schema, so re-run them afterwards (see `README.md`).

## Tables with row-image auditing

`members`, `member_roles`, `branch_leadership`, `member_health_records`, `consent_records`, `email_change_requests`, `souls`, `follow_ups`, `fellowship_followups`, `department_followups`, `mentor_followups`, `new_believer_enrollments`, `form_submissions`, `service_attendance`, `fellowship_meeting_attendance`.

Every other table relies on statement logging only. To audit another table, add it to the allowlist in `11_audit_trail.sql` and re-run the script.

### Credential redaction

The allowlist maps each table to columns that are stripped from the stored row images (passed as trigger arguments):

| Table | Redacted columns |
|-------|------------------|
| `members` | `password_hash`, `password_reset_token` |
| `email_change_requests` | `confirm_token_hash`, `undo_token_hash` |

Add credential columns here whenever a newly audited table has them.

## What `row_audit_log` captures

- `schema_name`, `table_name`, `operation` (`INSERT` / `UPDATE` / `DELETE`)
- `record_id` — the row's `id` (NULL for composite-key tables such as `service_attendance`)
- `changed_at`, `changed_by_role` (database role), `changed_by_member_id` (from `app.member_id`, NULL for service/migration sessions)
- `txid`, `application_name`, `client_addr`
- `old_row`, `new_row` (JSONB, redacted)

`TRUNCATE` is not captured by the row trigger.

## Prerequisites for `12_pgaudit.sql`

1. A role that can `ALTER DATABASE` for the target database (these settings are superuser-only).
2. PostgreSQL logging enabled and retained by your deployment.
3. New connections after applying it — database-level settings do not affect existing sessions.

## Verification

```sql
-- Native logging
SHOW log_statement;
SHOW log_duration;
SHOW log_parameter_max_length;   -- 0 on PostgreSQL 13+
SELECT datname, datconfig FROM pg_database WHERE datname = current_database();

-- Row audit table and recent activity (as admin / table owner)
SELECT to_regclass('public.row_audit_log') AS audit_table;

SELECT table_name, operation, record_id, changed_at, changed_by_role, changed_by_member_id
FROM public.row_audit_log
ORDER BY id DESC
LIMIT 20;

-- Which tables have the audit trigger
SELECT event_object_table AS table_name
FROM information_schema.triggers
WHERE trigger_schema = 'public'
  AND trigger_name = 'audit_row_changes'
GROUP BY event_object_table
ORDER BY event_object_table;

-- History of one record
SELECT operation, changed_at, old_row, new_row
FROM public.row_audit_log
WHERE table_name = 'members' AND record_id = '<members.id>'
ORDER BY id;
```

`14_audit_members_demo.sql` inserts and updates a demo member and shows the resulting audit rows, including that `password_hash` is absent from the images:

```bash
psql -d kairos -f database/migrations/14_audit_members_demo.sql
```

## Operational guidance

1. **Log volume** — `log_statement='mod'` is noisy under heavy writes; tune rotation and retention.
2. **Storage growth** — `row_audit_log` grows with every change on audited tables (logins update `members.last_login_at`, which is audited). Plan retention or partitioning.
3. **Access control** — keep `row_audit_log` restricted. It is revoked from `PUBLIC` and, if present, `powerbi_ro`, `etl_rw` and `app_ro`, and RLS limits `SELECT` to admins. Row images may contain personal data.
4. **Performance** — triggers add write overhead; keep the allowlist focused.
5. **Immutability** — RLS-bound roles have no update/delete policy on either audit table, but the table owner can still modify them. Protect the owner role accordingly.

## Recommended retention

1. Ship server logs to centralized storage for the compliance period.
2. Keep `row_audit_log` online for operational forensics (for example 90–180 days).
3. Archive older rows to cold storage.
