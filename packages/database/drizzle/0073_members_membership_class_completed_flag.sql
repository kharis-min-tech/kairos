-- 0073: split the Membership completion SIGNAL from its DATE.
--
-- Until now `members.membership_class_completed_at` was both. A NULL meant
-- "not a confirmed Member", so there was no way to record the case the
-- onboarding backfill runs into constantly: the branch knows the person did
-- the membership class and nobody remembers the date. The alternative was to
-- invent a date, which puts a day in the register that the class was not
-- completed on, so the column was split instead.
--
-- After this migration:
--   membership_class_completed     the signal. Read this.
--   membership_class_completed_at  the date, or NULL for "not recorded".

ALTER TABLE members
  ADD COLUMN IF NOT EXISTS membership_class_completed BOOLEAN NOT NULL DEFAULT false;

-- Backfill: every row that already carried a date was already a Member. This
-- is the whole reason the default is false rather than true — a row with no
-- date was not a Member before and must not become one here.
UPDATE members
   SET membership_class_completed = true
 WHERE membership_class_completed_at IS NOT NULL
   AND membership_class_completed = false;

-- A date without the flag is the one drift direction that silently
-- UNDERCOUNTS Members, which is the direction that matters: it would drop
-- people off the directory roll and the growth chart. The reverse (flag with
-- no date) is the legitimate "date not recorded" row, so it is allowed.
ALTER TABLE members
  DROP CONSTRAINT IF EXISTS chk_members_membership_class_completed;
ALTER TABLE members
  ADD CONSTRAINT chk_members_membership_class_completed
  CHECK (membership_class_completed_at IS NULL OR membership_class_completed = true);

-- isRealMember() filters on this column on the directory, the growth chart and
-- every pastoral-scope count, so it carries the same partial index the
-- timestamp never had.
CREATE INDEX IF NOT EXISTS idx_members_membership_class_completed
  ON members (home_branch_id)
  WHERE membership_class_completed = true;
