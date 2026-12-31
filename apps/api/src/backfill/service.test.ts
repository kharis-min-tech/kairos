import { describe, it, expect, vi, beforeEach } from 'vitest';
import { testAuth, bdaOver, boundValues } from '../test-helpers';

const HOME = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const M1 = 'aaaaaaaa-1111-4111-8111-111111111111';
const M2 = 'aaaaaaaa-2222-4222-8222-222222222222';

// ── The single certification path is mocked, deliberately ──
// `recordBackfill` must not reimplement membership certification. It has to go
// through `setMembershipClassCompleted`, which is the one function that keeps
// `memberType` in lockstep and fires the confirmation notification. Asserting
// on the call is how that stays true.
const setMembershipClassCompleted = vi.fn((..._args: unknown[]) => Promise.resolve({}));
vi.mock('../members/service', () => ({
  setMembershipClassCompleted: (...args: unknown[]) => setMembershipClassCompleted(...args),
}));

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  for (const m of [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoNothing', 'update', 'set',
  ]) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectIndex: number;
let selectChains: Array<Record<string, ReturnType<typeof vi.fn>>>;
let insertChains: Array<Record<string, ReturnType<typeof vi.fn>>>;
let updateChains: Array<Record<string, ReturnType<typeof vi.fn>>>;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelects(...results: unknown[]) {
  selectResults = results;
  selectIndex = 0;
  selectChains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectIndex] ?? selectResults[selectResults.length - 1];
    selectIndex++;
    const chain = createChain(r);
    selectChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  insertChains = [];
  updateChains = [];
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const chain = createChain([{ id: 'new-enrollment' }]);
    insertChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const chain = createChain([{ id: 'updated' }]);
    updateChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
  setupSelects([]);
});

const granted = testAuth({ branchId: HOME, grants: [bdaOver(HOME)] });

describe('recordBackfill — membership', () => {
  it('certifies through setMembershipClassCompleted rather than writing members directly', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1, membershipClassCompleted: false }]);

    await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      memberIds: [M1],
      completedAt: '2024-03-09',
    });

    expect(setMembershipClassCompleted).toHaveBeenCalledTimes(1);
    const [, memberId, completion] = setMembershipClassCompleted.mock.calls[0] as [
      unknown, string, { completed: boolean; completedAt: Date | null },
    ];
    expect(memberId).toBe(M1);
    expect(completion.completed).toBe(true);
    // Parsed as a LOCAL date, so a UK-entered 09/03/2024 cannot slip to the 8th.
    expect(completion.completedAt?.getFullYear()).toBe(2024);
    expect(completion.completedAt?.getMonth()).toBe(2);
    expect(completion.completedAt?.getDate()).toBe(9);
    // It must never reach for members.update itself.
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('records a completion with no date when the branch does not know it', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1, membershipClassCompleted: false }]);

    await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      memberIds: [M1],
      completedAt: null,
    });

    const [, , completion] = setMembershipClassCompleted.mock.calls[0] as [
      unknown, string, { completed: boolean; completedAt: Date | null },
    ];
    // The whole point of splitting the flag from the date: completed, no date.
    expect(completion).toEqual({ completed: true, completedAt: null });
  });

  it('skips a member who is already certified instead of re-stamping them', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([
      { id: M1, membershipClassCompleted: true },
      { id: M2, membershipClassCompleted: false },
    ]);

    const result = await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      memberIds: [M1, M2],
      completedAt: null,
    });

    expect(setMembershipClassCompleted).toHaveBeenCalledTimes(1);
    expect((setMembershipClassCompleted.mock.calls[0] as unknown[])[1]).toBe(M2);
    expect(result.recorded).toBe(1);
    expect(result.skipped).toEqual([M1]);
  });
});

describe('recordBackfill — new believers', () => {
  it('completes an existing enrollment rather than opening a second one', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects(
      [{ id: M1 }],
      [{ id: 'enr-1', memberId: M1, stage: 'session-3', completedAt: null }],
    );

    const result = await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'new-believers',
      memberIds: [M1],
      completedAt: '2024-02-04',
    });

    expect(mockDb.update).toHaveBeenCalledTimes(1);
    expect(mockDb.insert).not.toHaveBeenCalled();
    const set = updateChains[0]!['set']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(set['stage']).toBe('completed');
    expect(result.recorded).toBe(1);
  });

  it('opens a completed enrollment for someone who never had one', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1 }], []);

    await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'new-believers',
      memberIds: [M1],
      completedAt: null,
    });

    expect(mockDb.insert).toHaveBeenCalledTimes(1);
    const values = insertChains[0]!['values']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(values['stage']).toBe('completed');
    expect(values['memberId']).toBe(M1);
    expect(values['branchId']).toBe(HOME);
    // Completed with no date is representable here without a schema change:
    // `stage` is the signal and `completedAt` has always been nullable.
    expect(values['completedAt']).toBeNull();
  });

  it('does not touch membership when the class is new believers', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1 }], []);

    await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'new-believers',
      memberIds: [M1],
      completedAt: null,
    });

    // The two records are independent. Completing one must never imply the
    // other, which is the mistake the admin UI has to avoid too.
    expect(setMembershipClassCompleted).not.toHaveBeenCalled();
  });
});

describe('recordBackfill — scope', () => {
  it('refuses a branch the caller holds no grant over', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1, membershipClassCompleted: false }]);

    await expect(
      recordBackfill(mockDb, granted, {
        branchId: OTHER,
        class: 'membership',
        memberIds: [M1],
        completedAt: null,
      }),
    ).rejects.toThrow(/cannot record/i);
    expect(setMembershipClassCompleted).not.toHaveBeenCalled();
  });

  it('binds the target branch so a member of another branch cannot be reached', async () => {
    const { recordBackfill } = await import('./service');
    setupSelects([{ id: M1, membershipClassCompleted: false }]);

    await recordBackfill(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      memberIds: [M1],
      completedAt: null,
    });

    const where = selectChains[0]!['where']!.mock.calls[0]![0];
    expect(boundValues(where)).toContain(HOME);
  });
});

describe('matchBackfillLines', () => {
  it('splits matched, already-recorded, unknown and ambiguous lines', async () => {
    const { matchBackfillLines } = await import('./service');
    setupSelects([
      { id: M1, firstName: 'Grace', lastName: 'Mensah', email: 'grace@x.com', alreadyRecorded: false },
      { id: M2, firstName: 'Esther', lastName: 'Bello', email: 'esther@x.com', alreadyRecorded: true },
      { id: 'dup-1', firstName: 'Joy', lastName: 'Eze', email: 'joy1@x.com', alreadyRecorded: false },
      { id: 'dup-2', firstName: 'Joy', lastName: 'Eze', email: 'joy2@x.com', alreadyRecorded: false },
    ]);

    const result = await matchBackfillLines(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      lines: ['Grace Mensah', 'Esther Bello', 'Joy Eze', 'Blessing Nwosu'],
    });

    expect(result.matched.map((m) => m.memberId)).toEqual([M1]);
    expect(result.alreadyRecorded.map((m) => m.memberId)).toEqual([M2]);
    expect(result.notFound).toEqual(['Blessing Nwosu']);
    // Two people with the same name are never guessed between: the caller is
    // asked which, the same way the members list refuses to merge duplicates.
    expect(result.ambiguous).toHaveLength(1);
    expect(result.ambiguous[0]!.line).toBe('Joy Eze');
    expect(result.ambiguous[0]!.candidates).toHaveLength(2);
  });

  it('matches on email as well as name', async () => {
    const { matchBackfillLines } = await import('./service');
    setupSelects([
      { id: M1, firstName: 'Samuel', lastName: 'Okafor', email: 'samuel.okafor@example.com', alreadyRecorded: false },
    ]);

    const result = await matchBackfillLines(mockDb, granted, {
      branchId: HOME,
      class: 'membership',
      lines: ['samuel.okafor@example.com'],
    });

    expect(result.matched.map((m) => m.memberId)).toEqual([M1]);
  });
});
