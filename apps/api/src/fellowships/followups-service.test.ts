import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { grantedElsewhere, groupGrant, testAuth } from '../test-helpers';

vi.mock('../notifications/concerns', () => ({ dispatchConcernsRaised: vi.fn() }));

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoUpdate',
    'update', 'set', 'delete', 'groupBy',
  ];
  for (const method of methods) {
    chain[method] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (value: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectIndex: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectIndex = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const result = selectResults[selectIndex] ?? selectResults[selectResults.length - 1];
    selectIndex++;
    return createChain(result);
  });
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupDelete(result: unknown = undefined) {
  (mockDb.delete as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

const branchId = '220e8400-0000-0000-0000-000000000002';
const fellowshipId = '440e8400-0000-0000-0000-000000000004';
const memberAId = '111-mem-a';
const memberBId = '222-mem-b';
const followupId = '660e8400-0000-0000-0000-000000000099';

const adminAuth = { memberId: '000-admin', email: 'a@x', systemRole: 'admin' as const, branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId: memberAId, email: 'm@x', systemRole: 'member' as const, branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherBranchLeaderAuth = { memberId: '000-o', email: 'o@x', systemRole: 'member' as const, branchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderAuth = { memberId: '000-leader', email: 'l@x', systemRole: 'member' as const, branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const nonFellowshipLeaderAuth = { memberId: '000-other-leader', email: 'ol@x', systemRole: 'member' as const, branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleFellowship = {
  id: fellowshipId,
  branchId,
  leaderId: leaderAuth.memberId,
  coLeaderId: null,
  isActive: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

import { dispatchConcernsRaised } from '../notifications/concerns';
import {
  createFellowshipFollowup,
  updateFellowshipFollowup,
  deleteFellowshipFollowup,
  listFellowshipFollowupsForMember,
  listFellowshipFollowups,
  listOverdueFellowshipFollowups,
} from './followups-service';

describe('createFellowshipFollowup', () => {
  it('logs followup for an active fellowship member', async () => {
    setupSelectSequence([sampleFellowship], [{ id: 'fm-1' }]);
    setupInsert([{ id: followupId, memberId: memberAId }]);

    const result = await createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      durationMinutes: 15,
      notes: 'Caught up',
    });

    expect(result.id).toBe(followupId);
  });
  it('throws ForbiddenError for a regular member', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      createFellowshipFollowup(mockDb, memberAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws ForbiddenError for a branch leader who does not lead the fellowship', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      createFellowshipFollowup(mockDb, nonFellowshipLeaderAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError when fellowship missing', async () => {
    setupSelectSequence([]);

    await expect(
      createFellowshipFollowup(mockDb, adminAuth, 'bad', memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Fellowship not found');
  });

  it('throws ValidationError when member is not in the fellowship', async () => {
    setupSelectSequence([sampleFellowship], []);

    await expect(
      createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Member is not part of this fellowship');
  });

  it('throws ValidationError on zero duration', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
        durationMinutes: 0,
      }),
    ).rejects.toThrow('Duration must be at least 1 minute');
  });
});

describe('updateFellowshipFollowup', () => {
  it('updates an existing followup', async () => {
    setupSelectSequence([sampleFellowship], [{ id: followupId, fellowshipId }]);
    setupUpdate([{ id: followupId, notes: 'new' }]);

    const result = await updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, {
      notes: 'new',
    });

    expect(result.notes).toBe('new');
  });

  it('throws NotFoundError when followup is missing', async () => {
    setupSelectSequence([sampleFellowship], []);

    await expect(
      updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });

  it('throws NotFoundError when followup belongs to another fellowship', async () => {
    setupSelectSequence([sampleFellowship], [{ id: followupId, fellowshipId: 'other-fellowship' }]);

    await expect(
      updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      updateFellowshipFollowup(mockDb, memberAuth, fellowshipId, followupId, { notes: 'x' }),
    ).rejects.toThrow('Only fellowship leaders or above');
  });
});

describe('deleteFellowshipFollowup', () => {
  it('hard-deletes the followup', async () => {
    setupSelectSequence([sampleFellowship], [{ id: followupId, fellowshipId }]);
    setupDelete();

    const result = await deleteFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId);

    expect(result.id).toBe(followupId);
    expect(mockDb.delete).toHaveBeenCalled();
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      deleteFellowshipFollowup(mockDb, memberAuth, fellowshipId, followupId),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError when missing', async () => {
    setupSelectSequence([sampleFellowship], []);

    await expect(
      deleteFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId),
    ).rejects.toThrow('Followup not found');
  });
});

describe('listFellowshipFollowupsForMember', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      listFellowshipFollowupsForMember(mockDb, memberAuth, fellowshipId, memberAId),
    ).rejects.toThrow('Only fellowship leaders or above');
  });
});

describe('listFellowshipFollowups', () => {
  it('returns rows with default limit', async () => {
    const rows = [{ id: followupId, memberId: memberAId, contactedAt: new Date() }];
    setupSelectSequence([sampleFellowship], rows);

    const result = await listFellowshipFollowups(mockDb, adminAuth, fellowshipId, {});

    expect(result).toEqual(rows);
  });

  it('throws ForbiddenError for cross-branch leader', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      listFellowshipFollowups(mockDb, otherBranchLeaderAuth, fellowshipId, {}),
    ).rejects.toThrow('You can only access fellowships in your branch');
  });
});

describe('listOverdueFellowshipFollowups', () => {
  it('returns members with no followups and stale followups', async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
    const roster = [
      { memberId: memberAId, firstName: 'A', lastName: 'A', photoUrl: null, email: 'a@x' },
      { memberId: memberBId, firstName: 'B', lastName: 'B', photoUrl: null, email: 'b@x' },
      { memberId: 'mem-c', firstName: 'C', lastName: 'C', photoUrl: null, email: 'c@x' },
    ];
    const lastFollowups = [
      { memberId: memberAId, lastContactedAt: tenDaysAgo },
      { memberId: 'mem-c', lastContactedAt: oneDayAgo },
    ];
    setupSelectSequence([sampleFellowship], roster, lastFollowups);

    const result = await listOverdueFellowshipFollowups(mockDb, adminAuth, fellowshipId, 7);

    expect(result.map((member) => member.memberId).sort()).toEqual([memberAId, memberBId].sort());
    expect(result[0]?.memberId).toBe(memberBId);
    expect(result[0]?.lastContactedAt).toBeNull();
    expect(result[0]?.daysSinceFollowup).toBeNull();
    const memberA = result.find((member) => member.memberId === memberAId);
    expect(memberA?.daysSinceFollowup).toBe(10);
    expect(memberA?.isOverdue).toBe(true);
  });

  it('returns empty array when fellowship has no roster', async () => {
    setupSelectSequence([sampleFellowship], []);

    const result = await listOverdueFellowshipFollowups(mockDb, adminAuth, fellowshipId);

    expect(result).toEqual([]);
  });
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleFellowship]);

    await expect(
      listOverdueFellowshipFollowups(mockDb, memberAuth, fellowshipId),
    ).rejects.toThrow('Only fellowship leaders or above');
  });
});

// ── Branch scoping: a grant is effective only where it was granted ─────────
//
// `authHasCapability(auth, cap)` called with two arguments is true when the
// caller holds `cap` over ANY branch, so every guard in this module passed
// for every branch in the church. Measured: a Branch Data Admin granted over
// Freetown, home branch London Central, read London Central's rows and could
// not read Freetown's.
//
// HOME is the caller's home branch, GRANTED the one branch they hold a grant
// over, FOREIGN a third branch held by nobody. FOREIGN is what makes the
// `enforceBranchScope` rows mean anything: with only HOME and GRANTED every
// row is green before and after the fix, because both already passed.
//
// The table IS this module's surface. An export added without a row here
// shows up in review.
// Every export here routes through `enforceFellowshipAccess`, which runs
// `enforceBranchScope` then `enforceLeaderOrAbove`, so the FOREIGN rows all
// stop at the branch guard. The lead guard's own change — refusing a
// fellowship in the caller's HOME branch when the grant is elsewhere — gets
// its own case below.
const HOME_BRANCH = '220e8400-0000-0000-0000-0000000000a1';
const GRANTED_BRANCH = '220e8400-0000-0000-0000-0000000000a2';
const FOREIGN_BRANCH = '220e8400-0000-0000-0000-0000000000a3';
const NOT_THE_CALLER = '000-somebody-else';

const grantElsewhereAuth = grantedElsewhere({
  home: HOME_BRANCH,
  granted: GRANTED_BRANCH,
});

const BRANCH_REFUSAL = 'You can only access fellowships in your branch';
const LEAD_REFUSAL = 'Only fellowship leaders or above can perform this action';

function fellowshipIn(branch: string) {
  return { ...sampleFellowship, branchId: branch, leaderId: NOT_THE_CALLER, coLeaderId: null };
}

type ScopeEntry = [string, (auth: AuthContext) => Promise<unknown>];

const SCOPE_ENTRY_POINTS: ScopeEntry[] = [
  ['createFellowshipFollowup', (a) =>
    createFellowshipFollowup(mockDb, a, fellowshipId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
    })],
  ['updateFellowshipFollowup', (a) =>
    updateFellowshipFollowup(mockDb, a, fellowshipId, followupId, { notes: 'edited' })],
  ['deleteFellowshipFollowup', (a) =>
    deleteFellowshipFollowup(mockDb, a, fellowshipId, followupId)],
  ['listFellowshipFollowupsForMember', (a) =>
    listFellowshipFollowupsForMember(mockDb, a, fellowshipId, memberAId)],
  ['listFellowshipFollowups', (a) => listFellowshipFollowups(mockDb, a, fellowshipId, {})],
  ['listOverdueFellowshipFollowups', (a) =>
    listOverdueFellowshipFollowups(mockDb, a, fellowshipId)],
];

describe('fellowship follow-ups: cross-branch scoping', () => {
  it.each(SCOPE_ENTRY_POINTS)(
    '%s refuses a fellowship in a branch the caller holds no grant over',
    async (_name, call) => {
      setupSelectSequence([fellowshipIn(FOREIGN_BRANCH)], []);
      setupInsert([{ id: followupId }]);
      setupUpdate([{ id: followupId }]);
      setupDelete([]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(BRANCH_REFUSAL);
    },
  );

  it("refuses a write on a fellowship in the caller's OWN branch when the grant is elsewhere", async () => {
    // Past the branch guard (home branch always reads), stopped by the lead
    // guard — which used to pass on the strength of a grant held elsewhere.
    setupSelectSequence([fellowshipIn(HOME_BRANCH)], []);
    setupInsert([{ id: followupId }]);
    await expect(
      createFellowshipFollowup(mockDb, grantElsewhereAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(LEAD_REFUSAL);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("allows the branch the grant names, and still allows the fellowship's own leader", async () => {
    setupSelectSequence([fellowshipIn(GRANTED_BRANCH)], []);
    await expect(
      listFellowshipFollowups(mockDb, grantElsewhereAuth, fellowshipId, {}),
    ).resolves.toBeDefined();

    const leaderInHome = testAuth({
      memberId: '000-leader-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('fellowship', fellowshipId, HOME_BRANCH)],
    });
    setupSelectSequence(
      [{ ...fellowshipIn(HOME_BRANCH), leaderId: leaderInHome.memberId }],
      [],
    );
    await expect(
      listFellowshipFollowups(mockDb, leaderInHome, fellowshipId, {}),
    ).resolves.toBeDefined();
  });
});

// ── concerns ──────────────────────────────────────────────
//
// The fellowship twin of the department cases. Same two defects: the concern
// flags dispatched nothing, and the update patch never wrote them.

describe('createFellowshipFollowup — raising a concern', () => {
  function lastConcernCall() {
    const calls = vi.mocked(dispatchConcernsRaised).mock.calls;
    return calls[calls.length - 1]?.[1];
  }

  it('announces a safeguarding concern with the fellowship branch', async () => {
    setupSelectSequence([sampleFellowship], [{ id: 'fm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: false, safeguardingConcern: true },
    ]);
    await createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      safeguardingConcern: true,
    });
    expect(lastConcernCall()).toEqual({
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });
  });

  it('announces a welfare concern', async () => {
    setupSelectSequence([sampleFellowship], [{ id: 'fm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: true, safeguardingConcern: false },
    ]);
    await createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      welfareConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: false });
  });

  it('announces nothing for an ordinary follow-up', async () => {
    setupSelectSequence([sampleFellowship], [{ id: 'fm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createFellowshipFollowup(mockDb, adminAuth, fellowshipId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
    });
    expect(lastConcernCall()).toMatchObject({ welfare: false, safeguarding: false });
  });
});

describe('updateFellowshipFollowup — the fields that were silently dropped', () => {
  function patchSent() {
    const setFn = vi.mocked(mockDb.update).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    return setFn['set']!.mock.calls[0]![0] as Record<string, unknown>;
  }

  it('writes the concern flags', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: followupId, fellowshipId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: true, safeguardingConcern: false }]);
    await updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, {
      welfareConcern: true,
    });
    expect(patchSent()['welfareConcern']).toBe(true);
  });

  it('writes the rest of the 0046 visit-shape fields too', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: followupId, fellowshipId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: false }]);
    await updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, {
      type: 'visit',
      visitKind: 'in_person',
      interestLevel: 'interested',
    });
    expect(patchSent()).toMatchObject({
      type: 'visit',
      visitKind: 'in_person',
      interestLevel: 'interested',
    });
  });

  it('announces a concern raised on an edit', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: followupId, fellowshipId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: true }]);
    await updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, {
      safeguardingConcern: true,
    });
    expect(vi.mocked(dispatchConcernsRaised).mock.calls[0]![1]).toMatchObject({
      safeguarding: true,
    });
  });

  it('does not re-announce a concern that was already set', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: followupId, fellowshipId, welfareConcern: true, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: true, safeguardingConcern: false }]);
    await updateFellowshipFollowup(mockDb, adminAuth, fellowshipId, followupId, {
      notes: 'typo fixed',
    });
    expect(vi.mocked(dispatchConcernsRaised).mock.calls[0]![1]).toMatchObject({
      welfare: false,
      safeguarding: false,
    });
  });
});
