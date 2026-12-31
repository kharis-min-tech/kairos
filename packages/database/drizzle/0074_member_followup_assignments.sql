-- 0074: who is following up whom.
--
-- Being assigned a person is what confers the right to follow them up. Before
-- this table the two follow-up guards admitted a group's lead and deputy and
-- nobody else, so a 50-person ushers department had two people carrying 50 and
-- no way to share the load. `member_followups.assigned_to_id` could not do it:
-- it sits on the follow-up RECORD rather than on the person, and nothing ever
-- read it to decide authority.
--
-- Shaped like `member_followups`, context CHECK included, because one person
-- can be followed up on two different relationships at once and an assignment
-- that did not say which would grant reach across both.

CREATE TABLE IF NOT EXISTS member_followup_assignments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  branch_id      UUID NOT NULL REFERENCES branches(id) ON DELETE CASCADE,
  context_kind   VARCHAR(20) NOT NULL,
  fellowship_id  UUID REFERENCES fellowships(id) ON DELETE CASCADE,
  department_id  UUID REFERENCES branch_departments(id) ON DELETE CASCADE,
  member_id      UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  assigned_to_id UUID NOT NULL REFERENCES members(id) ON DELETE CASCADE,
  -- `restrict`, not `set null`: this row is what grants someone access to
  -- another member's contact details, so "who authorised that" must stay
  -- answerable.
  assigned_by_id UUID NOT NULL REFERENCES members(id) ON DELETE RESTRICT,
  assigned_at    TIMESTAMP NOT NULL DEFAULT NOW(),
  is_active      BOOLEAN NOT NULL DEFAULT true,
  ended_at       TIMESTAMP,
  ended_reason   VARCHAR(30),
  ended_by_id    UUID REFERENCES members(id) ON DELETE SET NULL,
  notes          TEXT,
  created_at     TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at     TIMESTAMP NOT NULL DEFAULT NOW(),

  -- Copied from member_followups: a context is always declared and always
  -- matches the id that is set, so 'branch' is a named choice and never a
  -- forgotten field.
  CONSTRAINT chk_mfa_context CHECK (
    (context_kind = 'fellowship' AND fellowship_id IS NOT NULL AND department_id IS NULL)
    OR (context_kind = 'department' AND department_id IS NOT NULL AND fellowship_id IS NULL)
    OR (context_kind = 'branch' AND fellowship_id IS NULL AND department_id IS NULL)
  ),
  CONSTRAINT chk_mfa_ended_reason CHECK (
    ended_reason IS NULL OR ended_reason IN (
      'unassigned', 'joined_group', 'left_group', 'assignee_left', 'subject_inactive'
    )
  ),
  CONSTRAINT chk_mfa_ended_pair CHECK (
    (is_active = true AND ended_at IS NULL) OR (is_active = false AND ended_at IS NOT NULL)
  )
);

CREATE INDEX IF NOT EXISTS idx_mfa_branch_id      ON member_followup_assignments (branch_id);
CREATE INDEX IF NOT EXISTS idx_mfa_fellowship_id  ON member_followup_assignments (fellowship_id);
CREATE INDEX IF NOT EXISTS idx_mfa_department_id  ON member_followup_assignments (department_id);
CREATE INDEX IF NOT EXISTS idx_mfa_member_id      ON member_followup_assignments (member_id);
CREATE INDEX IF NOT EXISTS idx_mfa_assigned_to_id ON member_followup_assignments (assigned_to_id);
CREATE INDEX IF NOT EXISTS idx_mfa_context_kind   ON member_followup_assignments (context_kind);

-- Several people may hold the same subject at once, which is the point, so the
-- uniqueness is on the PAIR within a context rather than on the subject. Keyed
-- on COALESCE because NULL never equals NULL in a unique index, so a branch
-- assignment (both container ids null) would otherwise be duplicable.
-- Partial, because an ended assignment must be re-creatable.
CREATE UNIQUE INDEX IF NOT EXISTS uq_mfa_active_pair
  ON member_followup_assignments (
    member_id,
    assigned_to_id,
    context_kind,
    COALESCE(fellowship_id, '00000000-0000-0000-0000-000000000000'::uuid),
    COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::uuid)
  )
  WHERE is_active = true;

-- The hot path: "is this caller assigned to this subject, in this context?" is
-- asked on every follow-up read and write, so it gets a covering index.
CREATE INDEX IF NOT EXISTS idx_mfa_active_lookup
  ON member_followup_assignments (assigned_to_id, member_id, context_kind)
  WHERE is_active = true;

-- Postgres has no CREATE TRIGGER IF NOT EXISTS, so drop first to keep the
-- migration re-runnable (same as 0056 and 0059).
DROP TRIGGER IF EXISTS set_member_followup_assignments_updated_at ON member_followup_assignments;
CREATE TRIGGER set_member_followup_assignments_updated_at
  BEFORE UPDATE ON member_followup_assignments
  FOR EACH ROW EXECUTE FUNCTION update_updated_at_column();
