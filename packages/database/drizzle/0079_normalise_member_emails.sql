-- Email addresses are case-insensitive in practice. `members.email` is a
-- plain varchar compared with `=`, so a member stored as `Daniel@kharis.org`
-- could not sign in as `daniel@kharis.org`, got silence rather than an error
-- from the password-reset form (it returns success either way to stop email
-- enumeration), and signed in with Microsoft as a SECOND member, because the
-- OAuth path lowercases before it looks anyone up. Signup's duplicate check
-- was case-sensitive too, so both rows were allowed to exist.
--
-- Two halves: normalise what is already stored, then make the invariant the
-- database's job rather than the application's memory.

-- 1. Refuse rather than merge. If two live rows differ only by case, this
--    migration has no business choosing which one survives: that is a
--    decision about a person's account, their follow-ups and their consent
--    records, and it belongs to an administrator. Fail loudly and name the
--    count so whoever runs it knows what to go and look at.
DO $$
DECLARE
  dup_count integer;
BEGIN
  SELECT count(*) INTO dup_count
  FROM (
    SELECT lower(trim(email)) AS normalised
    FROM members
    GROUP BY lower(trim(email))
    HAVING count(*) > 1
  ) duplicates;

  IF dup_count > 0 THEN
    RAISE EXCEPTION
      'Refusing to normalise: % email address(es) are held by more than one member once case is ignored. Merge those accounts first, then re-run. Find them with: SELECT lower(trim(email)), count(*) FROM members GROUP BY 1 HAVING count(*) > 1;',
      dup_count;
  END IF;
END $$;

-- 2. Normalise the stored addresses.
UPDATE members
SET email = lower(trim(email))
WHERE email <> lower(trim(email));

-- 3. Stop it recurring, including from a path that forgets to normalise. The
--    existing UNIQUE on `email` is case-sensitive and stays: it is the one
--    the ORM knows about. This one is the invariant that matters.
CREATE UNIQUE INDEX IF NOT EXISTS idx_members_email_lower
  ON members (lower(email));
