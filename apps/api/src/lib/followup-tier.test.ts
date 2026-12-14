import { describe, it, expect, vi, beforeEach } from 'vitest';
import { hasActiveAssignment, assignedSubjectIds, type FollowupContext } from './followup-tier';
import { testAuth, boundValues, referencedColumns } from '../test-helpers';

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
