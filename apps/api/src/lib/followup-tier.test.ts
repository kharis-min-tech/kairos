import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  hasActiveAssignment,
  assignedSubjectIds,
  isLiveAssignment,
  type FollowupContext,
} from './followup-tier';
import { testAuth, boundValues, referencedColumns, sqlFragments } from '../test-helpers';

const BRANCH = 'branch-1';
const FELLOWSHIP = 'fellowship-1';
const DEPARTMENT = 'department-1';
const SUBJECT = 'grace-1';
const ESTHER = 'esther-1';

function createChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'limit']) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let chain: Record<string, ReturnType<typeof vi.fn>>;
const mockDb = { select: vi.fn() } as unknown as import('@kairos/database').Database;

function setup(result: unknown) {
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    chain = createChain(result) as Record<string, ReturnType<typeof vi.fn>>;
    return chain;
  });
}

const esther = testAuth({ memberId: ESTHER, branchId: BRANCH });

beforeEach(() => {
  vi.clearAllMocks();
  setup([]);
});

function whereArg() {
  return chain['where']!.mock.calls[0]![0];
}

describe('hasActiveAssignment', () => {
  it('binds the subject, the assignee and the context', async () => {
    setup([{ id: 'assignment-1' }]);
    const ctx: FollowupContext = { kind: 'department', branchId: BRANCH, departmentId: DEPARTMENT };

    expect(await hasActiveAssignment(mockDb, esther, ctx, SUBJECT)).toBe(true);

    const bound = boundValues(whereArg());
    expect(bound).toContain(BRANCH);
    expect(bound).toContain(DEPARTMENT);
    expect(bound).toContain(SUBJECT);
    expect(bound).toContain(ESTHER);
  });

  it('is false when no row comes back', async () => {
    setup([]);
    const ctx: FollowupContext = { kind: 'department', branchId: BRANCH, departmentId: DEPARTMENT };
    expect(await hasActiveAssignment(mockDb, esther, ctx, SUBJECT)).toBe(false);
  });

  it('requires both container ids to be null for a branch context', async () => {
    setup([{ id: 'assignment-1' }]);
    const ctx: FollowupContext = { kind: 'branch', branchId: BRANCH };

    await hasActiveAssignment(mockDb, esther, ctx, SUBJECT);

    // Without the IS NULL pair, a fellowship assignment would satisfy a branch
    // question for anybody holding both, widening their reach silently.
    const cols = referencedColumns(whereArg());
    expect(cols).toContain('fellowship_id');
    expect(cols).toContain('department_id');
  });

  it('binds the fellowship id for a fellowship context', async () => {
    setup([{ id: 'assignment-1' }]);
    const ctx: FollowupContext = { kind: 'fellowship', branchId: BRANCH, fellowshipId: FELLOWSHIP };
    await hasActiveAssignment(mockDb, esther, ctx, SUBJECT);
    expect(boundValues(whereArg())).toContain(FELLOWSHIP);
  });

  it('never matches an ended assignment', async () => {
    setup([{ id: 'assignment-1' }]);
    const ctx: FollowupContext = { kind: 'branch', branchId: BRANCH };
    await hasActiveAssignment(mockDb, esther, ctx, SUBJECT);
    // An assignment is ended rather than deleted, so without this the history
    // of who used to hold somebody would keep granting access.
    expect(referencedColumns(whereArg())).toContain('is_active');
  });
});

describe('assignedSubjectIds', () => {
  it('returns the caller’s subjects, deduped', async () => {
    setup([{ memberId: SUBJECT }, { memberId: 'joy-1' }, { memberId: SUBJECT }]);
    const ctx: FollowupContext = { kind: 'department', branchId: BRANCH, departmentId: DEPARTMENT };
    expect(await assignedSubjectIds(mockDb, esther, ctx)).toEqual([SUBJECT, 'joy-1']);
  });

  it('returns an empty list rather than everything when the caller holds nobody', async () => {
    setup([]);
    const ctx: FollowupContext = { kind: 'department', branchId: BRANCH, departmentId: DEPARTMENT };
    // `[]` means "nothing", never "no filter". The same contract leader-scope
    // pins, and the one a caller is most likely to get backwards.
    expect(await assignedSubjectIds(mockDb, esther, ctx)).toEqual([]);
  });

  it('does not bind a subject id, since it is asking which subjects', async () => {
    setup([]);
    const ctx: FollowupContext = { kind: 'branch', branchId: BRANCH };
    await assignedSubjectIds(mockDb, esther, ctx);
    expect(boundValues(whereArg())).toContain(ESTHER);
    expect(boundValues(whereArg())).not.toContain(SUBJECT);
  });
});

/**
 * The expiry half of "is this assignment live".
 *
 * It matters because the branch runs mass follow-up campaigns in which anyone
 * is assigned anyone for a few days (14/12/2026), and the date is the
 * revocation: authority is computed per request, so access stops at the stroke
 * of the expiry with no sweep having to run. These assert on the condition
 * rather than on filtered rows, because the Drizzle doubles never build real
 * SQL and a mock that returns a row cannot express "and the date has passed".
 */
describe('isLiveAssignment', () => {
  it('asks about the expiry as well as the flag', () => {
    const node = isLiveAssignment();

    // The whole hazard this helper exists for: six queries decide authority or
    // workload from this table, and one that checks `is_active` alone keeps
    // showing an assignee the telephone number past the date.
    expect(referencedColumns(node)).toContain('is_active');
    expect(referencedColumns(node)).toContain('expires_at');
  });

  it('treats an assignment with NO expiry as live', () => {
    const frags = sqlFragments(isLiveAssignment()).join('');

    // The arm that carries the entire Follow-Up Team. Drop it and every
    // standing assignment in the church stops conferring anything overnight,
    // silently, because a null expiry would fail the comparison instead of
    // skipping it. Asserted on the fragments because `referencedColumns` sees
    // which columns a condition touches and never how.
    expect(frags).toContain(' is null');
    expect(frags).toContain(' or ');
  });

  it('counts an expiry AHEAD of the clock as live, not behind it', () => {
    const frags = sqlFragments(isLiveAssignment()).join('');

    // One character apart from the inversion that makes only expired
    // assignments confer anything, which would be invisible in any test that
    // only asks whether the column is mentioned.
    expect(frags).toContain(' > ');
    expect(frags).not.toContain(' < ');
  });

  it('binds the clock it was given, so the boundary is testable', () => {
    const at = new Date('2026-12-18T09:00:00.000Z');

    expect(boundValues(isLiveAssignment(at))).toContain(at);
  });

  it('is the only place the raw flag check is written', async () => {
    // A grep rather than a behaviour assertion, deliberately: this is the rule
    // that cannot be enforced by types. The one legitimate exception is the
    // duplicate-pair check in assignments-service.ts, which must mirror
    // `uq_mfa_active_pair` and so knows nothing about expiry.
    const { readFileSync, readdirSync, statSync } = await import('node:fs');
    const { join } = await import('node:path');

    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry);
        if (statSync(full).isDirectory()) {
          walk(full);
        } else if (entry.endsWith('.ts') && !entry.includes('.test.')) {
          const text = readFileSync(full, 'utf8');
          if (text.includes('memberFollowupAssignments.isActive, true')) offenders.push(full);
        }
      }
    };
    walk(join(__dirname, '..'));

    const allowed = ['followup-tier.ts', 'assignments-service.ts', 'followup-assignment-expiry.ts'];
    const unexpected = offenders.filter((f) => !allowed.some((a) => f.endsWith(a)));
    expect(unexpected, `these read the flag without the expiry: ${unexpected.join(', ')}`).toEqual(
      [],
    );
  });
});

describe('the expiry reaches the reads that decide authority', () => {
  const ctx: FollowupContext = { kind: 'branch', branchId: BRANCH };

  it('hasActiveAssignment checks the date', async () => {
    setup([{ id: 'a-1' }]);

    await hasActiveAssignment(mockDb, esther, ctx, SUBJECT);

    // Without this, somebody assigned for a three-day campaign keeps logging
    // follow-ups and reading contact details for good.
    expect(referencedColumns(whereArg())).toContain('expires_at');
  });

  it('assignedSubjectIds checks the date', async () => {
    setup([{ memberId: SUBJECT }]);

    await assignedSubjectIds(mockDb, esther, ctx);

    // The assignee's own inbox is built from this, so an expired campaign would
    // otherwise go on listing people they may no longer contact.
    expect(referencedColumns(whereArg())).toContain('expires_at');
  });
});
