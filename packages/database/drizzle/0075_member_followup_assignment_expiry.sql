-- 0075: an assignment can be given an end date when it is made.
--
-- The branch runs mass follow-up campaigns: for a few days, anyone is assigned
-- anyone (ruled 14/12/2026). Until now an assignment ended only when somebody
-- ended it or when a group handoff ended it, so a three-day campaign over two
-- hundred people left two hundred live rows, each still showing that assignee
-- the subject's telephone number and email until a human cleared it one at a
-- time. That is a permanent widening of contact-detail reach created by a
-- three-day event, which is hard to defend on data minimisation.
--
-- Nullable on purpose. Every existing row, and every assignment the Follow-Up
-- Team makes week to week, has no expiry and is unaffected.
--
-- ## Why there is BOTH a date check on reads and a nightly sweep
--
-- Authority is computed per request from this row (`hasActiveAssignment`), so
-- the date passing is itself the revocation: no sweep has to run for access to
-- stop, and a cron outage cannot leave two hundred people holding live reach.
--
-- The sweep is not for that. It is for `uq_mfa_active_pair`, which is keyed on
-- `is_active`: an expired row that still reads as active would block the same
-- pair being assigned again next campaign. So the sweep flips the flag and the
-- index frees up. The reads are the guarantee; the sweep is the housekeeping.
--
-- `expired` joins the reason enum for the rows the sweep closes, so a campaign
-- that simply ran out is told apart from a deliberate unassignment afterwards.

ALTER TABLE member_followup_assignments
  ADD COLUMN IF NOT EXISTS expires_at timestamp;

-- The sweep reads exactly this: live rows whose date has passed. Partial, so it
-- stays small no matter how many assignments the table carries, and it indexes
-- only the rows that can ever be swept.
CREATE INDEX IF NOT EXISTS idx_mfa_expiring
  ON member_followup_assignments (expires_at)
  WHERE is_active = true AND expires_at IS NOT NULL;

ALTER TABLE member_followup_assignments DROP CONSTRAINT IF EXISTS chk_mfa_ended_reason;
ALTER TABLE member_followup_assignments ADD CONSTRAINT chk_mfa_ended_reason CHECK (
  ended_reason IS NULL OR ended_reason IN (
    'unassigned', 'joined_group', 'left_group', 'assignee_left', 'subject_inactive', 'expired'
  )
);

-- An expiry in the past on a row that is still active is the state the sweep
-- exists to clear, so it is legal rather than forbidden. What is never legal is
-- an expiry before the assignment was made: that is a typo, and it would mean a
-- row that granted nothing from the moment it was written.
ALTER TABLE member_followup_assignments DROP CONSTRAINT IF EXISTS chk_mfa_expiry_after_start;
ALTER TABLE member_followup_assignments ADD CONSTRAINT chk_mfa_expiry_after_start CHECK (
  expires_at IS NULL OR expires_at > assigned_at
);
