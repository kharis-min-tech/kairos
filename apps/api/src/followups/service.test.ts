import { describe, it, expect, vi, beforeEach } from 'vitest';

vi.mock('../notifications/concerns', () => ({ dispatchConcernsRaised: vi.fn() }));
vi.mock('../audit/service', () => ({ recordAuditEvent: vi.fn() }));

import { dispatchConcernsRaised } from '../notifications/concerns';
import { createBranchFollowup, updateBranchFollowup } from './service';
import { recordAuditEvent } from '../audit/service';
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
    'insert', 'values', 'returning', 'update', 'set', 'delete',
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
  update: vi.fn(),
  delete: vi.fn(),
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

function setupUpdate(result: unknown) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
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

// ── updateBranchFollowup ──────────────────────────────────
//
// The correction path. Decided 12/12/2026: follow-ups are corrected, never
// deleted, so this is the only way a mistake on a branch follow-up is fixed
// and the only way a concern leaves the inbox.

const branchRow = {
  id: followupId,
  branchId: HOME,
  contextKind: 'branch',
  welfareConcern: false,
  safeguardingConcern: false,
};

describe('updateBranchFollowup', () => {
  function patchSent() {
    const chain = vi.mocked(mockDb.update).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    return chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
  }

  it('corrects the notes on a branch follow-up', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([{ ...branchRow, notes: 'corrected' }]);
    const result = await updateBranchFollowup(mockDb, adminAuth, followupId, {
      notes: 'corrected',
    });
    expect(patchSent()['notes']).toBe('corrected');
    expect(result).toMatchObject({ id: followupId });
  });

  it('writes every field the schema accepts', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([branchRow]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      interestLevel: 'interested',
      durationMinutes: 20,
    });
    // The twin services shipped an update that declared twelve fields and
    // wrote none of them. Written down here so this one cannot repeat it.
    expect(patchSent()).toMatchObject({
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      interestLevel: 'interested',
      durationMinutes: 20,
    });
  });

  it('writes the concern flags to the patch, both ways', async () => {
    setupSelectSequence([{ ...branchRow, welfareConcern: true }]);
    setupUpdate([{ ...branchRow, welfareConcern: false, safeguardingConcern: true }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      welfareConcern: false,
      safeguardingConcern: true,
    });
    // Asserted on the PATCH, not on the row the double hands back. The twin
    // services shipped an update whose patch silently omitted these two, and
    // every test that read the returned row passed anyway: the double had
    // been told what to return. A mutation removing these two lines from the
    // branch service survived the first version of this suite for the same
    // reason.
    expect(patchSent()).toMatchObject({
      welfareConcern: false,
      safeguardingConcern: true,
    });
  });

  it('refuses a fellowship-context row', async () => {
    setupSelectSequence([{ ...branchRow, contextKind: 'fellowship' }]);
    // Context is declared at the point of writing and never inferred. Editing
    // across the boundary would make attribution ambiguous in exactly the
    // records where it matters.
    await expect(
      updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found in the branch context');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('refuses a caller granted over a different branch', async () => {
    setupSelectSequence([{ ...branchRow, branchId: HOME }]);
    const auth = grantedElsewhere({ home: HOME, granted: GRANTED });
    // A grant is effective only where it was granted, and the branch checked
    // is the record's, not the caller's.
    await expect(
      updateBranchFollowup(mockDb, auth, followupId, { notes: 'x' }),
    ).rejects.toThrow('You cannot record branch follow-ups in this branch');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('throws NotFound for an unknown id', async () => {
    setupSelectSequence([]);
    await expect(
      updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });
});

describe('updateBranchFollowup — a concern leaving the inbox is written down', () => {
  function auditedMetadata() {
    const call = vi.mocked(recordAuditEvent).mock.calls[0]?.[1];
    return call?.metadata as Record<string, unknown> | undefined;
  }

  it('records unticking a safeguarding concern', async () => {
    setupSelectSequence([{ ...branchRow, safeguardingConcern: true }]);
    setupUpdate([{ ...branchRow, safeguardingConcern: false }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      safeguardingConcern: false,
    });
    // This is the delete we took away. Without the row, the removal is
    // indistinguishable from a concern never having been raised.
    expect(auditedMetadata()).toMatchObject({ safeguardingConcern: 'removed' });
  });

  it('records ticking one too', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([{ ...branchRow, welfareConcern: true }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, { welfareConcern: true });
    // A concern raised on an edit is invisible in the row's created_at.
    expect(auditedMetadata()).toMatchObject({ welfareConcern: 'raised' });
  });

  it('carries no concern detail', async () => {
    setupSelectSequence([{ ...branchRow, safeguardingConcern: true }]);
    setupUpdate([{ ...branchRow, safeguardingConcern: false, notes: 'bruising on the arm' }]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, {
      safeguardingConcern: false,
      notes: 'bruising on the arm',
    });
    // An audit log holding special-category data is a second copy of it under
    // a different retention period and a different access rule.
    expect(JSON.stringify(auditedMetadata())).not.toContain('bruising');
  });

  it('writes nothing when neither flag moved', async () => {
    setupSelectSequence([branchRow]);
    setupUpdate([branchRow]);
    await updateBranchFollowup(mockDb, adminAuth, followupId, { notes: 'typo' });
    // A log that fires on every edit is a log nobody reads.
    expect(recordAuditEvent).not.toHaveBeenCalled();
  });
});

describe('a branch follow-up cannot be deleted', () => {
  it('the service exports no delete function', async () => {
    const mod = await import('./service');
    // Decided 12/12/2026. The two group deletes that did exist were removed
    // in the same change; this one was never built and will not be.
    expect(Object.keys(mod).some((k) => k.toLowerCase().includes('delete'))).toBe(false);
  });
});
