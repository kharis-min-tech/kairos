import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import {
  boundValues,
  grantedElsewhere,
  groupGrant,
  referencedColumns,
  testAuth,
} from '../test-helpers';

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

function setupNoAssignment(fellowship: unknown) {
  // The fellowship row, then an EMPTY assignment lookup. Spelling the second
  // result out is the point: the sequence helper repeats its last result
  // forever, so a bare [fellowship] would hand the assignment query the
  // fellowship row back and the caller would read as an assignee.
  setupSelectSequence([fellowship], []);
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

const adminAuth = { memberId: '000-admin', email: 'a@x', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId: memberAId, email: 'm@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherBranchLeaderAuth = { memberId: '000-o', email: 'o@x', systemRole: 'member' as const, branchId: 'other-branch', homeBranchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderAuth = { memberId: '000-leader', email: 'l@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const nonFellowshipLeaderAuth = { memberId: '000-other-leader', email: 'ol@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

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
    setupNoAssignment(sampleFellowship);

    await expect(
      createFellowshipFollowup(mockDb, memberAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
  });

  it('throws ForbiddenError for a branch leader who does not lead the fellowship', async () => {
    setupNoAssignment(sampleFellowship);

    await expect(
      createFellowshipFollowup(mockDb, nonFellowshipLeaderAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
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
    setupNoAssignment(sampleFellowship);

    await expect(
      updateFellowshipFollowup(mockDb, memberAuth, fellowshipId, followupId, { notes: 'x' }),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
  });
});

describe('a follow-up cannot be deleted', () => {
  it('exports no delete function', async () => {
    const mod = await import('./followups-service');
    // Decided 12/12/2026: follow-ups are corrected, never destroyed. See the
    // department twin.
    expect('deleteFellowshipFollowup' in mod).toBe(false);
  });
});

describe('listFellowshipFollowupsForMember', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupNoAssignment(sampleFellowship);

    await expect(
      listFellowshipFollowupsForMember(mockDb, memberAuth, fellowshipId, memberAId),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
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
    setupNoAssignment(sampleFellowship);

    await expect(
      listOverdueFellowshipFollowups(mockDb, memberAuth, fellowshipId),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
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
const LEAD_REFUSAL =
  'Only fellowship leaders, or someone assigned this member, can perform this action';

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


// ── The assignment tier ────────────────────────────────────────────────────
//
// Deliberately the same shape as the department twin, which carries the full
// reasoning. The two services are near-identical and a divergence in what
// their tests pin would be a difference nobody intended.
describe('the assignment tier', () => {
  /** A plain fellowship member: no grants, not the leader, not the co-leader. */
  const estherAuth = {
    memberId: 'esther-1',
    email: 'e@x',
    systemRole: 'member' as const,
    branchId,
    homeBranchId: branchId,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    grants: [],
  };

  /** Chains handed out in order, so a test can inspect what a query bound. */
  let chains: Array<Record<string, ReturnType<typeof vi.fn>>>;

  function setupTrackedSelects(...results: unknown[]) {
    chains = [];
    let idx = 0;
    (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const r = results[idx] ?? results[results.length - 1];
      idx++;
      const chain = createChain(r) as Record<string, ReturnType<typeof vi.fn>>;
      chains.push(chain);
      return chain;
    });
  }

  function whereOf(i: number) {
    return chains[i]!['where']!.mock.calls[0]![0];
  }

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('lets an assignee log on the member they hold', async () => {
    // fellowship row, then the assignment lookup finds one, then the
    // fellowship-membership check finds the member.
    setupTrackedSelects([sampleFellowship], [{ id: 'assignment-1' }], [{ id: 'fm-1' }]);
    setupInsert([{ id: followupId }]);

    await expect(
      createFellowshipFollowup(mockDb, estherAuth, fellowshipId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses an assignee on a member they do not hold', async () => {
    setupTrackedSelects([sampleFellowship], []);

    // Assignment is doing the work, not fellowship membership: Esther is in
    // the fellowship and still cannot log on somebody nobody gave her.
    await expect(
      createFellowshipFollowup(mockDb, estherAuth, fellowshipId, memberBId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
  });

  it('asks about the SUBJECT, not merely whether the caller holds anybody', async () => {
    setupTrackedSelects([sampleFellowship], [{ id: 'assignment-1' }], [{ id: 'fm-1' }]);
    setupInsert([{ id: followupId }]);

    await createFellowshipFollowup(mockDb, estherAuth, fellowshipId, memberBId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
    });

    // The mock never evaluates a WHERE, so "holds Grace but not Michael"
    // cannot be expressed as a result. What CAN be checked is that the
    // question named Michael: drop the subject from the tier call and the
    // lookup becomes "do you hold anyone here".
    expect(boundValues(whereOf(1))).toContain(memberBId);
  });

  it('narrows an assignee read of a member to the rows they recorded', async () => {
    setupTrackedSelects([sampleFellowship], [{ id: 'assignment-1' }], []);

    await listFellowshipFollowupsForMember(mockDb, estherAuth, fellowshipId, memberAId);

    // chains[2] is the follow-up query. The recorder condition is what stops
    // one member reading the leader's notes, or another assignee's, on the
    // same person. Without it the tier would be decoration.
    expect(boundValues(whereOf(2))).toContain(estherAuth.memberId);
    expect(referencedColumns(whereOf(2))).toContain('recorded_by_id');
  });

  it('does not narrow a lead read', async () => {
    setupTrackedSelects([sampleFellowship], []);

    await listFellowshipFollowupsForMember(mockDb, adminAuth, fellowshipId, memberAId);

    // chains[1] is the follow-up query: resolving the tier costs a lead no
    // assignment lookup at all.
    expect(referencedColumns(whereOf(1))).not.toContain('recorded_by_id');
  });

  it('narrows an assignee group-wide list without refusing it', async () => {
    // No subject on a group-wide list, so the tier comes from "do you hold
    // anybody here", and the narrowing decides what comes back.
    setupTrackedSelects([sampleFellowship], [{ memberId: memberAId }], []);

    await listFellowshipFollowups(mockDb, estherAuth, fellowshipId, {});

    expect(referencedColumns(whereOf(2))).toContain('recorded_by_id');
  });

  it('refuses the group-wide list to someone who holds nobody', async () => {
    setupTrackedSelects([sampleFellowship], []);
    await expect(
      listFellowshipFollowups(mockDb, estherAuth, fellowshipId, {}),
    ).rejects.toThrow(/Only fellowship leaders, or someone assigned/);
  });

  it('shows an assignee only their own people on the overdue list', async () => {
    setupTrackedSelects(
      [sampleFellowship],
      [{ memberId: memberAId }],                        // the tier lookup
      [                                                 // the roster
        { memberId: memberAId, firstName: 'Grace', lastName: 'M', photoUrl: null, email: null },
        { memberId: memberBId, firstName: 'Michael', lastName: 'A', photoUrl: null, email: null },
      ],
      [{ memberId: memberAId }],                        // assignedSubjectIds
      [],                                               // last follow-ups
    );

    const rows = await listOverdueFellowshipFollowups(mockDb, estherAuth, fellowshipId);

    // The narrowing is on the ROSTER, not the follow-ups: an overdue row is
    // produced by the ABSENCE of a follow-up, so filtering the follow-ups
    // would leave every unheld member looking overdue to everybody.
    expect(rows.map((r) => r.memberId)).toEqual([memberAId]);
  });

  it('refuses an assignee editing a follow-up somebody else recorded', async () => {
    setupTrackedSelects(
      [sampleFellowship],
      [{ memberId: memberAId }],
      [{ id: followupId, fellowshipId, recordedById: 'the-leader', welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId }]);

    // A follow-up is never deletable and editing is the only fix, so letting
    // an assignee edit the leader's notes would hand them the only mutation
    // path there is over somebody else's account of a conversation.
    await expect(
      updateFellowshipFollowup(mockDb, estherAuth, fellowshipId, followupId, { notes: 'x' }),
    ).rejects.toThrow(/only edit follow-ups you recorded/i);
  });

  it('lets an assignee correct their own follow-up', async () => {
    setupTrackedSelects(
      [sampleFellowship],
      [{ memberId: memberAId }],
      [{ id: followupId, fellowshipId, recordedById: estherAuth.memberId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId }]);

    await expect(
      updateFellowshipFollowup(mockDb, estherAuth, fellowshipId, followupId, { notes: 'x' }),
    ).resolves.toBeTruthy();
  });
});
