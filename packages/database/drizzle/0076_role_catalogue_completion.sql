-- ---------------------------------------------------------------------------
-- 0076 — ROLE CATALOGUE COMPLETION
--
-- Ten of the twelve role names in DB_ROLE_NAME_TO_FUNCTIONAL
-- (apps/api/src/lib/grants.ts) are inserted by a migration: 0027 created six,
-- then 0048, 0051, 0054 and 0059 added one each. Two were only ever created by
-- `seed.ts`, which never runs against production:
--
--   * Branch System Admin — the only role carrying `branch:rbac`. Without it
--     nobody but a global admin can grant a role, so every grant in a
--     23-branch church routes through one person.
--   * Safeguarding Lead — without it a branch cannot have one. The concern
--     notification and the aged-out-child alert both resolve a branch Lead as
--     a recipient, and would dispatch short and log the zero-recipient
--     warning that notifications/service.ts was changed to surface.
--
-- Neither failure raises an error. Both are silent until somebody needs the
-- authority and finds it absent, which is why this is a migration rather than
-- a seed fix: production is built from migrations alone.
--
-- Idempotent via INSERT … SELECT … WHERE NOT EXISTS, the same guard 0048,
-- 0051, 0054 and 0059 use, so this is a no-op on staging where the seed has
-- already created both.
-- ---------------------------------------------------------------------------

INSERT INTO roles (role_name, description)
SELECT
  'Branch System Admin',
  'Branch-level RBAC and access management. Can assign or revoke roles within the branch, approve signups, and read the branch welfare queue. The only role carrying branch:rbac.'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'Branch System Admin');

INSERT INTO roles (role_name, description)
SELECT
  'Safeguarding Lead',
  'Authorised to view and manage safeguarding and health records for minors in one branch. Branch-scoped, and deliberately independent of branch leadership.'
WHERE NOT EXISTS (SELECT 1 FROM roles WHERE role_name = 'Safeguarding Lead');

-- ── Assert the catalogue is complete ───────────────────────
--
-- All twelve names the API resolves must now exist. A grant written against a
-- role name resolveGrants cannot find is skipped silently, so this fails the
-- migration rather than letting an incomplete catalogue reach production.
DO $$
DECLARE
  missing TEXT;
BEGIN
  SELECT string_agg(expected.role_name, ', ' ORDER BY expected.role_name)
    INTO missing
  FROM (VALUES
    ('Branch System Admin'),
    ('Branch Data Admin'),
    ('Safeguarding Lead'),
    ('Safeguarding Head'),
    ('Fellowship Leader'),
    ('Department Lead'),
    ('Department Deputy'),
    ('New Believers Mentor'),
    ('New Believers Teacher'),
    ('Membership Admin'),
    ('Membership Champion'),
    ('Gift Aid Admin')
  ) AS expected(role_name)
  WHERE NOT EXISTS (
    SELECT 1 FROM roles r WHERE r.role_name = expected.role_name
  );

  IF missing IS NOT NULL THEN
    RAISE EXCEPTION 'Role catalogue incomplete. Missing: %', missing;
  END IF;
END $$;
