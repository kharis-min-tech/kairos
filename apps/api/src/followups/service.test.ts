import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../notifications/concerns', () => ({ dispatchConcernsRaised: vi.fn() }));

import { dispatchConcernsRaised } from '../notifications/concerns';
import { createBranchFollowup } from './service';
import { bdaOver, grantedElsewhere, testAuth } from '../test-helpers';

/**
 * Branch-context follow-ups had no service test file at all, which is how the
 * concern flags came to be written to the row and dispatched to nobody. This
 * is the branch sibling of the fellowship and department cases.
 */

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit',
    'insert', 'values', 'returning',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectIdx: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectIdx = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectIdx] ?? selectResults[selectResults.length - 1];
    selectIdx++;
    return createChain(r);
  });
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

const HOME = '220e8400-0000-0000-0000-00000000home';
const GRANTED = '220e8400-0000-0000-0000-0000000grant';
const memberId = '111-mem-a';
const followupId = '660e8400-0000-0000-0000-000000000099';

const adminAuth = testAuth({ systemRole: 'admin', branchId: HOME });

const baseInput = {
  memberId,
  contactMethod: 'Phone Call',
  contactStatus: 'Successful',
  type: 'contact' as const,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('createBranchFollowup — scope', () => {
  it('files the row under the subject branch, not the caller branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, baseInput);

    const values = vi.mocked(mockDb.insert).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    // An admin acting across branches must not file it under theirs.
    expect(values['values']!.mock.calls[0]![0]).toMatchObject({
      branchId: GRANTED,
      contextKind: 'branch',
    });
  });

  it('refuses a caller whose grant is for a different branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    // Granted over GRANTED, standing in HOME. A grant is effective only where
    // it was granted, so this must not reach the caller's own branch either.
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).rejects.toThrow(
      'You cannot record branch follow-ups in this branch',
    );
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('admits a caller granted over the subject branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    const auth = testAuth({ branchId: HOME, grants: [bdaOver(GRANTED)] });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).resolves.toMatchObject({
      id: followupId,
    });
  });

  it('throws NotFound for an unknown member, before any authority check', async () => {
    setupSelectSequence([]);
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    await expect(createBranchFollowup(mockDb, auth, baseInput)).rejects.toThrow(
      'Member not found',
    );
  });
});

describe('createBranchFollowup — raising a concern', () => {
  function lastConcernCall() {
    const calls = vi.mocked(dispatchConcernsRaised).mock.calls;
    return calls[calls.length - 1]?.[1];
  }

  it('announces a safeguarding concern against the subject branch', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: GRANTED }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: true },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      safeguardingConcern: true,
    });
    // The branch the concern is ABOUT, which is where its Safeguarding Lead
    // and Main Pastor sit. Not the branch the caller happens to stand in.
    expect(lastConcernCall()).toEqual({
      branchId: GRANTED,
      followupId,
      welfare: false,
      safeguarding: true,
    });
  });

  it('announces a welfare concern', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: true, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, { ...baseInput, welfareConcern: true });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: false });
  });

  it('announces both when both are ticked', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: true, safeguardingConcern: true },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      welfareConcern: true,
      safeguardingConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: true });
  });

  it('announces nothing for an ordinary follow-up', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, baseInput);
    expect(lastConcernCall()).toMatchObject({ welfare: false, safeguarding: false });
  });

  it('reads the flags off the written row, not off the input', async () => {
    setupSelectSequence([{ id: memberId, homeBranchId: HOME }]);
    // The row is the record. If a default or a trigger ever disagreed with
    // the input, the announcement must follow what was actually stored.
    setupInsert([
      { id: followupId, memberId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createBranchFollowup(mockDb, adminAuth, {
      ...baseInput,
      safeguardingConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ safeguarding: false });
  });
});
