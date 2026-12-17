-- ============================================================================
-- Kairos Church Administration System - Members Audit Demo
-- File: 14_audit_members_demo.sql
-- Purpose: Demonstrate members INSERT/UPDATE auditing using public.row_audit_log,
--          including redaction of credential columns
-- Execution: Optional/manual (run with psql as the table owner)
-- Dependencies: Drizzle migrations, 09, 11, and at least one branch
-- ============================================================================

-- ---------------------------------------------------------------------------
-- 1) Pick an active branch, insert a demo member, and save returned values
-- ---------------------------------------------------------------------------
-- chosen_branch: selects one active branch so the home_branch_id FK is valid.
-- inserted: inserts one demo member row and returns key values.
-- \gset: stores returned columns into psql variables (:member_id, :email, :phone).
\echo 'Step 1: Insert demo member'
WITH chosen_branch AS (
    SELECT id
    FROM public.branches
    WHERE is_active = TRUE
    ORDER BY branch_name
    LIMIT 1
), inserted AS (
    INSERT INTO public.members (
        first_name,
        last_name,
        gender,
        email,
        phone,
        city,
        home_branch_id,
        password_hash,
        membership_date,
        is_active
    )
    SELECT
        'Audit',
        'Sample',
        'Male',
        'audit_' || substring(md5(random()::text || clock_timestamp()::text), 1, 10) || '@example.com',
        '+1555' || lpad((floor(random() * 1000000))::text, 6, '0'),
        'InitialCity',
        id,
        'demo-not-a-real-hash',
        CURRENT_DATE,
        TRUE
    FROM chosen_branch
    RETURNING id, email, phone
)
SELECT id AS member_id, email, phone
FROM inserted
\gset

-- ---------------------------------------------------------------------------
-- 2) Update the inserted member
-- ---------------------------------------------------------------------------
-- Appends '9' to phone, changes city and rotates the password hash.
-- This should produce an UPDATE audit row without the hash values.
\echo 'Step 2: Update demo member'
UPDATE public.members
SET phone = phone || '9',
    city = 'UpdatedCity',
    password_hash = 'demo-rotated-hash'
WHERE id = :'member_id';

-- ---------------------------------------------------------------------------
-- 3) Show current member state after UPDATE
-- ---------------------------------------------------------------------------
\echo 'Step 3: Show final member row'
SELECT
    id,
    email,
    phone,
    city
FROM public.members
WHERE id = :'member_id';

-- ---------------------------------------------------------------------------
-- 4) Query row-level audit evidence in public.row_audit_log
-- ---------------------------------------------------------------------------
-- Before/after values for INSERT/UPDATE. The last two columns show that the
-- redacted credential columns are absent from the stored row images.
\echo 'Step 4: Show audit rows for the inserted/updated member'
SELECT
    id AS audit_id,
    operation,
    changed_at,
    changed_by_role,
    txid,
    record_id,
    old_row ->> 'email' AS old_email,
    new_row ->> 'email' AS new_email,
    old_row ->> 'phone' AS old_phone,
    new_row ->> 'phone' AS new_phone,
    old_row ->> 'city' AS old_city,
    new_row ->> 'city' AS new_city,
    COALESCE(old_row ? 'password_hash', FALSE) AS old_has_password_hash,
    COALESCE(new_row ? 'password_hash', FALSE) AS new_has_password_hash
FROM public.row_audit_log
WHERE table_name = 'members'
  AND record_id = :'member_id'
ORDER BY id;

-- ---------------------------------------------------------------------------
-- 5) Optional cleanup (uncomment to remove demo member after presentation)
-- ---------------------------------------------------------------------------
-- DELETE FROM public.members WHERE id = :'member_id';
-- SELECT *
-- FROM public.row_audit_log
-- WHERE table_name = 'members'
--   AND operation = 'DELETE'
--   AND record_id = :'member_id'
-- ORDER BY id DESC
-- LIMIT 1;
