-- ---------------------------------------------------------------------------
-- 0078 — BRANCH TYPE: FIVE VALUES DOWN TO TWO
--
-- branches.ts has carried CHECK (branch_type IN ('Main','Satellite','Cell',
-- 'Campus','Online')) since 0000. Only two of those describe anything the
-- church has: a Kharis Church branch and a Kharis Phase 2 branch.
--
-- Stored values are 'Main' and 'Phase2'. Stored values should outlive wording,
-- so 'Phase2' survives a rebrand that "Kharis Phase 2" would not, and 'KP2' is
-- already in the branch name so the type must not repeat it. Keeping 'Main'
-- means only the seeded 'Satellite' rows need remapping. Display is
-- BranchTypeLabel in @kairos/types ("Kharis Church" / "Kharis Phase 2") and
-- BranchTypeShortLabel for badges ("Church" / "KP2").
--
-- The change is contained because branch type is display-only: nothing in RBAC
-- or any business rule reads it. The single piece of logic anywhere is the gold
-- "Main" badge in apps/mobile/app/my-branch.tsx.
--
-- Like the branch_leadership CHECK in 0054, this constraint has never actually
-- been emitted as DDL — Drizzle treats a bare sql`CHECK (...)` in the table
-- extras as documentation and 0000 shipped none. So the DROP below is a no-op
-- on every database we have and the ADD creates the constraint for the first
-- time, which is the point: the vocabulary should be enforced, not described.
-- ---------------------------------------------------------------------------

ALTER TABLE branches DROP CONSTRAINT IF EXISTS branches_branch_type_check;

-- ── 1. Refuse to guess at the three dead values ────────────
--
-- 'Satellite' is the seed's name for a Kharis Phase 2 branch and remaps
-- cleanly below. 'Cell', 'Campus' and 'Online' never described a real branch,
-- so a row holding one is a surprise, not a migration case. Stop rather than
-- relabel it: a branch silently retyped is a branch somebody has to notice is
-- wrong.
DO $$
DECLARE
  offenders TEXT;
BEGIN
  SELECT string_agg(branch_name || ' (' || branch_type || ')', ', ' ORDER BY branch_name)
    INTO offenders
  FROM branches
  WHERE branch_type NOT IN ('Main', 'Satellite', 'Phase2');

  IF offenders IS NOT NULL THEN
    RAISE EXCEPTION
      'Cannot narrow branch_type: these branches hold a value with no mapping to Main or Phase2: %. Retype them by hand first.',
      offenders;
  END IF;
END $$;

-- ── 2. Satellite → Phase2 ──────────────────────────────────
UPDATE branches SET branch_type = 'Phase2' WHERE branch_type = 'Satellite';

-- ── 3. Enforce the two-value vocabulary ────────────────────
ALTER TABLE branches
  ADD CONSTRAINT branches_branch_type_check
  CHECK (branch_type IN ('Main', 'Phase2'));
