/**
 * The end date on an assignment, against a REAL Postgres (PGlite, in-process).
 *
 * Everything else about the expiry is tested through mocked Drizzle chains,
 * which hand back whatever the test provides and never execute a line of SQL.
 * That is enough to prove a condition was BUILT, and the mutation run leaned on
 * it heavily, but it cannot prove the condition WORKS: a mock cannot tell
 * `expires_at > now()` from `expires_at < now()`, nor a partial unique index
 * that frees up from one that does not.
 *
 * Three claims are worth executing rather than reasoning about, because each
 * one is load-bearing and each was a surviving mutation at some point:
 *
 *   1. An expired assignment confers nothing, with no sweep having run. This is
 *      the entire security argument for the feature.
 *   2. The sweep closes lapsed rows and leaves standing ones alone, which holds
 *      because of SQL's three-valued logic rather than because of the query's
 *      IS NOT NULL arm. That arm turns out to be redundant, and running these
 *      against real SQL is how that was found rather than assumed.
 *   3. The sweep actually frees `uq_mfa_active_pair`, so the same pair can be
 *      assigned again next campaign. That index is the only reason the sweep
 *      exists, and nothing short of real SQL can show it.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import { and, eq } from 'drizzle-orm';
import { memberFollowupAssignments, type Database } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  hasActiveAssignment,
  isLiveAssignment,
  type FollowupContext,
} from '../lib/followup-tier';
import { runFollowupAssignmentExpiry } from '../cron/followup-assignment-expiry';

const BRANCH = '33333333-3333-3333-3333-333333333333';
const GRACE = '11111111-1111-1111-1111-111111111111';
const MICHAEL = '44444444-4444-4444-4444-444444444444';
const ESTHER = '22222222-2222-2222-2222-222222222222';
const LEAD = '55555555-5555-5555-5555-555555555555';

const esther = { memberId: ESTHER, branchId: BRANCH } as unknown as AuthContext;
const ctx: FollowupContext = { kind: 'branch', branchId: BRANCH };

let db: Database;
let pg: PGlite;

beforeAll(async () => {
  pg = new PGlite();
  // The real DDL for the columns and constraints under test, 0074 plus 0075.
  await pg.exec(`
    CREATE TABLE member_followup_assignments (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      branch_id uuid NOT NULL,
      context_kind varchar(20) NOT NULL,
      fellowship_id uuid,
      department_id uuid,
      member_id uuid NOT NULL,
      assigned_to_id uuid NOT NULL,
      assigned_by_id uuid NOT NULL,
      assigned_at timestamp NOT NULL DEFAULT now(),
      is_active boolean NOT NULL DEFAULT true,
      ended_at timestamp,
      ended_reason varchar(30),
      ended_by_id uuid,
      expires_at timestamp,
      notes text,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now(),
      CONSTRAINT chk_mfa_ended_pair CHECK (
        (is_active = true AND ended_at IS NULL) OR (is_active = false AND ended_at IS NOT NULL)
      ),
      CONSTRAINT chk_mfa_expiry_after_start CHECK (expires_at IS NULL OR expires_at > assigned_at)
    );
    CREATE UNIQUE INDEX uq_mfa_active_pair ON member_followup_assignments (
      branch_id, context_kind,
      COALESCE(fellowship_id, '00000000-0000-0000-0000-000000000000'::uuid),
      COALESCE(department_id, '00000000-0000-0000-0000-000000000000'::uuid),
      member_id, assigned_to_id
    ) WHERE is_active = true;
  `);
  db = drizzle(pg) as unknown as Database;
});

/** Insert one branch-context assignment. `expires` is SQL, so `null` is standing. */
async function assign(subject: string, holder: string, expires: string | null, ago = '0 days') {
  const res = await pg.query<{ id: string }>(
    `INSERT INTO member_followup_assignments
       (branch_id, context_kind, member_id, assigned_to_id, assigned_by_id, assigned_at, expires_at)
     VALUES ($1, 'branch', $2, $3, $4, now() - $5::interval, ${expires ?? 'NULL'})
     RETURNING id`,
    [BRANCH, subject, holder, LEAD, ago],
  );
  return res.rows[0]!.id;
}

beforeEach(async () => {
  await pg.exec('DELETE FROM member_followup_assignments');
});

describe('an expired assignment confers nothing, before any sweep runs', () => {
  it('grants reach while the date is still ahead', async () => {
    await assign(GRACE, ESTHER, `now() + interval '3 days'`);

    expect(await hasActiveAssignment(db, esther, ctx, GRACE)).toBe(true);
  });

  it('grants reach forever when there is no date, which is the common case', async () => {
    await assign(GRACE, ESTHER, null);

    // The whole of the Follow-Up Team's week-to-week work.
    expect(await hasActiveAssignment(db, esther, ctx, GRACE)).toBe(true);
  });

  it('grants nothing once the date has passed, with the row still flagged active', async () => {
    const id = await assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days');

    // No sweep has run: the row is still `is_active = true`.
    const row = await pg.query<{ is_active: boolean }>(
      'SELECT is_active FROM member_followup_assignments WHERE id = $1',
      [id],
    );
    expect(row.rows[0]!.is_active).toBe(true);

    // And it confers nothing regardless. This is the security argument for the
    // whole feature: the date is the revocation, so a cron outage cannot leave
    // two hundred campaign assignees holding live reach.
    expect(await hasActiveAssignment(db, esther, ctx, GRACE)).toBe(false);
  });
});

describe('the sweep closes the lapsed and leaves the rest', () => {
  it('touches the lapsed row only', async () => {
    const standing = await assign(GRACE, ESTHER, null);
    const lapsed = await assign(MICHAEL, ESTHER, `now() - interval '1 day'`, '5 days');
    const future = await assign(GRACE, LEAD, `now() + interval '2 days'`);

    const count = await runFollowupAssignmentExpiry(db);

    expect(count).toBe(1);
    const after = await pg.query<{ id: string; is_active: boolean; ended_reason: string | null }>(
      'SELECT id, is_active, ended_reason FROM member_followup_assignments',
    );
    const by = Object.fromEntries(after.rows.map((r) => [r.id, r]));
    // Standing assignments are safe, and real SQL is what shows WHY: `NULL <=
    // now()` is unknown rather than true, so this row is excluded by the
    // comparison itself. The sweep's `IS NOT NULL` arm states that intent and
    // does not create it, which a mocked chain could never have told apart.
    expect(by[standing]!.is_active).toBe(true);
    expect(by[future]!.is_active).toBe(true);
    expect(by[lapsed]!.is_active).toBe(false);
    expect(by[lapsed]!.ended_reason).toBe('expired');
  });

  it('leaves endedById null, because nobody ended it', async () => {
    await assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days');

    await runFollowupAssignmentExpiry(db);

    const r = await pg.query<{ ended_by_id: string | null }>(
      'SELECT ended_by_id FROM member_followup_assignments',
    );
    expect(r.rows[0]!.ended_by_id).toBeNull();
  });

  it('does nothing twice', async () => {
    await assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days');

    expect(await runFollowupAssignmentExpiry(db)).toBe(1);
    // The second run must find nothing rather than rewriting ended_at, or every
    // night would reset when the assignment actually ended.
    expect(await runFollowupAssignmentExpiry(db)).toBe(0);
  });
});

describe('the sweep frees the unique index, which is the only reason it exists', () => {
  it('lets the same pair be assigned again next campaign', async () => {
    await assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days');

    // Before the sweep the expired row still occupies the partial unique index,
    // which is keyed on `is_active` and knows nothing about expiry.
    await expect(assign(GRACE, ESTHER, `now() + interval '3 days'`)).rejects.toThrow();

    await runFollowupAssignmentExpiry(db);

    // After it, the slot is free. Nothing short of real SQL can show this: a
    // mocked chain has no index to violate.
    await expect(assign(GRACE, ESTHER, `now() + interval '3 days'`)).resolves.toBeTruthy();
    expect(await hasActiveAssignment(db, esther, ctx, GRACE)).toBe(true);
  });

  it('still refuses the same pair twice while both are live', async () => {
    await assign(GRACE, ESTHER, null);

    await expect(assign(GRACE, ESTHER, null)).rejects.toThrow();
  });
});

describe('the table refuses an expiry that predates the assignment', () => {
  it('rejects it outright', async () => {
    // A row that granted nothing from the moment it was written. The service
    // refuses this earlier, in Zod; the constraint is the floor under that.
    await expect(
      assign(GRACE, ESTHER, `now() - interval '10 days'`, '0 days'),
    ).rejects.toThrow();
  });

  it('allows a past expiry on a row that was made before it', async () => {
    // Legal on purpose: it is exactly the state the sweep exists to clear.
    await expect(
      assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days'),
    ).resolves.toBeTruthy();
  });
});

describe('the predicate reaches Drizzle queries, not just raw SQL', () => {
  it('narrows a Drizzle select the same way', async () => {
    await assign(GRACE, ESTHER, `now() - interval '1 day'`, '5 days');
    await assign(MICHAEL, ESTHER, null);

    const live = await db
      .select({ memberId: memberFollowupAssignments.memberId })
      .from(memberFollowupAssignments)
      .where(
        and(eq(memberFollowupAssignments.assignedToId, ESTHER), isLiveAssignment()),
      );

    // Esther holds two rows and one has lapsed, so her workload is Michael.
    expect(live.map((r) => r.memberId)).toEqual([MICHAEL]);
  });
});
