import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { boundValues, grantedElsewhere, groupGrant, referencedColumns, testAuth } from '../test-helpers';

vi.mock('../notifications/concerns', () => ({ dispatchConcernsRaised: vi.fn() }));

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoUpdate',
    'update', 'set', 'delete', 'groupBy',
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

/**
 * The department row, then no assignment.
 *
 * Every refusal test needs both halves now: a caller with no branch grant and
 * who is not the lead is refused only if they also hold no assignment. The
 * sequence helper repeats its LAST result forever, so a bare
 * `setupSelectSequence([sampleBd])` made the assignment lookup return the
 * department row and the caller read as an assignee. Stating the empty second
 * result is the test saying "nobody handed this person anyone".
 */
function setupNoAssignment(bd: unknown) {
  setupSelectSequence([bd], []);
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
const branchDeptId = '440e8400-0000-0000-0000-000000000004';
const memberAId = '111-mem-a';
const memberBId = '222-mem-b';
const followupId = '660e8400-0000-0000-0000-000000000099';

const adminAuth = { memberId: '000-admin', email: 'a@x', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId: memberAId, email: 'm@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherBranchAuth = { memberId: '000-o', email: 'o@x', systemRole: 'member' as const, branchId: 'other-branch', homeBranchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderAuth = { memberId: '000-leader', email: 'l@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleBd = {
  id: branchDeptId,
  branchId,
  leadMemberId: leaderAuth.memberId,
  deputyMemberId: null,
  isActive: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

import { dispatchConcernsRaised } from '../notifications/concerns';
import {
  createFollowup,
  updateFollowup,
  listFollowupsForMember,
  listFollowupsForDepartment,
  listOverdueFollowups,
} from './followups-service';

// ── createFollowup ────────────────────────────────────────

describe('createFollowup', () => {
  it('logs followup for an active department member', async () => {
    setupSelectSequence([sampleBd], [{ id: 'dm-1' }]);
    setupInsert([{ id: followupId, memberId: memberAId }]);
    const result = await createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      durationMinutes: 15,
      notes: 'Caught up',
    });
    expect(result.id).toBe(followupId);
  });
  it('throws ForbiddenError for regular member', async () => {
    setupNoAssignment(sampleBd);
    await expect(
      createFollowup(mockDb, memberAuth, branchDeptId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
  });

  it('throws NotFoundError when dept missing', async () => {
    setupSelectSequence([]);
    await expect(
      createFollowup(mockDb, adminAuth, 'bad', memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Department not found');
  });

  it('throws ValidationError when member is not in dept', async () => {
    setupSelectSequence([sampleBd], []);
    await expect(
      createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow('Member is not part of this department');
  });

  it('throws ValidationError on zero duration', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
        durationMinutes: 0,
      }),
    ).rejects.toThrow('Duration must be at least 1 minute');
  });

  /**
   * An explicit null is "I am not recording a duration", which is a different
   * statement from zero and must not hit the minimum. `null < 1` coerces to
   * `0 < 1` and is true, so the guard needs `!== null` as well as
   * `!== undefined` — the fellowship twin has had both since it shipped and
   * this one had only the second.
   */
  it('accepts an explicit null duration rather than reading it as zero', async () => {
    setupSelectSequence([sampleBd], [{ id: 'dm-1' }]);
    setupInsert([{ id: followupId, memberId: memberAId }]);
    const result = await createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      durationMinutes: null,
      notes: null,
      nextFollowUpDate: null,
      assignedToId: null,
    });
    expect(result.id).toBe(followupId);
  });
});

// ── updateFollowup ────────────────────────────────────────

describe('updateFollowup', () => {
  it('updates an existing followup', async () => {
    setupSelectSequence([sampleBd], [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: leaderAuth.memberId }]);
    setupUpdate([{ id: followupId, notes: 'new' }]);
    const result = await updateFollowup(mockDb, adminAuth, branchDeptId, followupId, {
      notes: 'new',
    });
    expect(result.notes).toBe('new');
  });

  it('throws NotFoundError when followup missing', async () => {
    setupSelectSequence([sampleBd], []);
    await expect(
      updateFollowup(mockDb, adminAuth, branchDeptId, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });

  it('throws NotFoundError when followup belongs to another dept', async () => {
    setupSelectSequence([sampleBd], [{ id: followupId, branchDepartmentId: 'other-bd', recordedById: 'x' }]);
    await expect(
      updateFollowup(mockDb, adminAuth, branchDeptId, followupId, { notes: 'x' }),
    ).rejects.toThrow('Followup not found');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupNoAssignment(sampleBd);
    await expect(
      updateFollowup(mockDb, memberAuth, branchDeptId, followupId, { notes: 'x' }),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
  });
});

// ── deleteFollowup ────────────────────────────────────────

describe('a follow-up cannot be deleted', () => {
  it('exports no delete function', async () => {
    const mod = await import('./followups-service');
    // Decided 12/12/2026: follow-ups are corrected, never destroyed. A welfare
    // or safeguarding concern lives on one of these rows, and the function
    // that used to be here hard-deleted it with no audit trail. Correction
    // goes through updateFollowup.
    expect('deleteFollowup' in mod).toBe(false);
  });
});

// ── listFollowupsForMember ────────────────────────────────

describe('listFollowupsForMember', () => {
  it('throws ForbiddenError for member', async () => {
    setupNoAssignment(sampleBd);
    await expect(
      listFollowupsForMember(mockDb, memberAuth, branchDeptId, memberAId),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
  });
});

// ── listFollowupsForDepartment ────────────────────────────

describe('listFollowupsForDepartment', () => {
  it('returns rows with default limit', async () => {
    const rows = [{ id: followupId, memberId: memberAId, contactedAt: new Date() }];
    setupSelectSequence([sampleBd], rows);
    const result = await listFollowupsForDepartment(mockDb, adminAuth, branchDeptId, {});
    expect(result).toEqual(rows);
  });

  it('throws ForbiddenError for cross-branch leader', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      listFollowupsForDepartment(mockDb, otherBranchAuth, branchDeptId, {}),
    ).rejects.toThrow('You can only access departments in your branch');
  });
});

// ── listOverdueFollowups ──────────────────────────────────

describe('listOverdueFollowups', () => {
  it('returns members with no followups (never contacted) and stale ones', async () => {
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    const oneDayAgo = new Date(Date.now() - 1 * 24 * 60 * 60 * 1000);
    const roster = [
      { memberId: memberAId, firstName: 'A', lastName: 'A', photoUrl: null, email: 'a@x' },
      { memberId: memberBId, firstName: 'B', lastName: 'B', photoUrl: null, email: 'b@x' },
      { memberId: 'mem-c', firstName: 'C', lastName: 'C', photoUrl: null, email: 'c@x' },
    ];
    const lastFollowups = [
      { memberId: memberAId, lastContactedAt: tenDaysAgo },
      { memberId: 'mem-c', lastContactedAt: oneDayAgo }, // recent — excluded
    ];
    setupSelectSequence([sampleBd], roster, lastFollowups);
    const result = await listOverdueFollowups(mockDb, adminAuth, branchDeptId, 7);
    // Member B (never contacted) and Member A (10 days ago); not C (1 day ago)
    expect(result.map((m) => m.memberId).sort()).toEqual([memberAId, memberBId].sort());
    // Never-contacted comes first
    expect(result[0]?.memberId).toBe(memberBId);
    expect(result[0]?.lastContactedAt).toBeNull();
    expect(result[0]?.daysSinceFollowup).toBeNull();
    const memberA = result.find((m) => m.memberId === memberAId);
    expect(memberA?.daysSinceFollowup).toBe(10);
    expect(memberA?.isOverdue).toBe(true);
  });

  it('returns empty array when dept has no roster', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await listOverdueFollowups(mockDb, adminAuth, branchDeptId);
    expect(result).toEqual([]);
  });
  it('throws ForbiddenError for regular member', async () => {
    setupNoAssignment(sampleBd);
    await expect(
      listOverdueFollowups(mockDb, memberAuth, branchDeptId),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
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
const HOME_BRANCH = '220e8400-0000-0000-0000-0000000000a1';
const GRANTED_BRANCH = '220e8400-0000-0000-0000-0000000000a2';
const FOREIGN_BRANCH = '220e8400-0000-0000-0000-0000000000a3';
const NOT_THE_CALLER = '000-somebody-else';

const grantElsewhereAuth = grantedElsewhere({
  home: HOME_BRANCH,
  granted: GRANTED_BRANCH,
});

const BRANCH_REFUSAL = 'You can only access departments in your branch';
// The refusal now names both doors, because there are two: being the
// leadership, or holding an assignment to the member in question.
const LEAD_REFUSAL =
  'Only department leads, or someone assigned this member, can perform this action';

/** The department row as it loads from a given branch, led by someone else. */
function bdIn(branch: string) {
  return { ...sampleBd, branchId: branch, leadMemberId: NOT_THE_CALLER, deputyMemberId: null };
}

type ScopeEntry = [string, 'branch' | 'lead', (auth: AuthContext) => Promise<unknown>];

const SCOPE_ENTRY_POINTS: ScopeEntry[] = [
  ['createFollowup', 'lead', (a) =>
    createFollowup(mockDb, a, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
    })],
  ['updateFollowup', 'lead', (a) =>
    updateFollowup(mockDb, a, branchDeptId, followupId, { notes: 'edited' })],
  ['listFollowupsForMember', 'lead', (a) =>
    listFollowupsForMember(mockDb, a, branchDeptId, memberAId)],
  ['listFollowupsForDepartment', 'branch', (a) =>
    listFollowupsForDepartment(mockDb, a, branchDeptId, {})],
  ['listOverdueFollowups', 'branch', (a) => listOverdueFollowups(mockDb, a, branchDeptId)],
];

describe('department follow-ups: cross-branch scoping', () => {
  it.each(SCOPE_ENTRY_POINTS)(
    '%s refuses a department in a branch the caller holds no grant over (%s guard)',
    async (_name, guard, call) => {
      setupSelectSequence([bdIn(FOREIGN_BRANCH)], []);
      setupInsert([{ id: followupId }]);
      setupUpdate([{ id: followupId }]);
      setupDelete([]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(
        guard === 'branch' ? BRANCH_REFUSAL : LEAD_REFUSAL,
      );
    },
  );

  it("refuses a write on a department in the caller's OWN branch when the grant is elsewhere", async () => {
    // A Chatham grant confers nothing over Bristol. `enforceLeaderOrAbove`
    // used to let this through purely because the caller holds `branch:read`
    // somewhere.
    setupSelectSequence([bdIn(HOME_BRANCH)], []);
    setupInsert([{ id: followupId }]);
    await expect(
      createFollowup(mockDb, grantElsewhereAuth, branchDeptId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Successful',
      }),
    ).rejects.toThrow(LEAD_REFUSAL);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("allows the branch the grant names, and still allows the department's own lead", async () => {
    // Regression guards, not red-first cases: both passed before the fix.
    // They are here so a later narrowing cannot take the grant with it.
    setupSelectSequence([bdIn(GRANTED_BRANCH)], []);
    await expect(
      listFollowupsForDepartment(mockDb, grantElsewhereAuth, branchDeptId, {}),
    ).resolves.toBeDefined();

    const leadInHome = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('department', branchDeptId, HOME_BRANCH)],
    });
    setupSelectSequence([{ ...bdIn(HOME_BRANCH), leadMemberId: leadInHome.memberId }], []);
    await expect(
      listFollowupsForMember(mockDb, leadInHome, branchDeptId, memberAId),
    ).resolves.toBeDefined();
  });
});

// ── concerns ──────────────────────────────────────────────
//
// Until this PR the two concern flags were written to the row and dispatched
// nothing: the inbox was pull-only, so a safeguarding concern reached nobody
// until somebody chose to open the tab.

describe('createFollowup — raising a concern', () => {
  function lastConcernCall() {
    const calls = vi.mocked(dispatchConcernsRaised).mock.calls;
    return calls[calls.length - 1]?.[1];
  }

  it('announces a safeguarding concern with the department branch', async () => {
    setupSelectSequence([sampleBd], [{ id: 'dm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: false, safeguardingConcern: true },
    ]);
    await createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      safeguardingConcern: true,
    });
    // The subject's branch, taken from the department, not the caller's.
    expect(lastConcernCall()).toEqual({
      branchId,
      followupId,
      welfare: false,
      safeguarding: true,
    });
  });

  it('announces a welfare concern', async () => {
    setupSelectSequence([sampleBd], [{ id: 'dm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: true, safeguardingConcern: false },
    ]);
    await createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
      welfareConcern: true,
    });
    expect(lastConcernCall()).toMatchObject({ welfare: true, safeguarding: false });
  });

  it('announces nothing for an ordinary follow-up', async () => {
    setupSelectSequence([sampleBd], [{ id: 'dm-1' }]);
    setupInsert([
      { id: followupId, memberId: memberAId, welfareConcern: false, safeguardingConcern: false },
    ]);
    await createFollowup(mockDb, adminAuth, branchDeptId, memberAId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Successful',
    });
    expect(lastConcernCall()).toMatchObject({ welfare: false, safeguarding: false });
  });
});

describe('updateFollowup — the fields that were silently dropped', () => {
  function patchSent() {
    const setFn = vi.mocked(mockDb.update).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    return setFn['set']!.mock.calls[0]![0] as Record<string, unknown>;
  }

  it('writes the concern flags', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: leaderAuth.memberId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: true }]);
    await updateFollowup(mockDb, adminAuth, branchDeptId, followupId, {
      safeguardingConcern: true,
    });
    // The patch stopped at assignedToId, so ticking "safeguarding concern" on
    // an edit returned 200 and changed nothing at all.
    expect(patchSent()['safeguardingConcern']).toBe(true);
  });

  it('writes the rest of the 0046 visit-shape fields too', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: leaderAuth.memberId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: false }]);
    await updateFollowup(mockDb, adminAuth, branchDeptId, followupId, {
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      companionMemberIds: [memberBId],
    });
    // Same defect, same line. The Zod schema accepts all twelve.
    expect(patchSent()).toMatchObject({
      type: 'visit',
      visitOutcome: 'present',
      contactReached: true,
      companionMemberIds: [memberBId],
    });
  });

  it('announces a concern raised on an edit', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: leaderAuth.memberId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: true }]);
    await updateFollowup(mockDb, adminAuth, branchDeptId, followupId, {
      safeguardingConcern: true,
    });
    expect(vi.mocked(dispatchConcernsRaised).mock.calls[0]![1]).toMatchObject({
      safeguarding: true,
    });
  });

  it('does not re-announce a concern that was already set', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: leaderAuth.memberId, welfareConcern: false, safeguardingConcern: true }],
    );
    setupUpdate([{ id: followupId, welfareConcern: false, safeguardingConcern: true }]);
    await updateFollowup(mockDb, adminAuth, branchDeptId, followupId, { notes: 'typo fixed' });
    // Editing the notes on a flagged row must not fire again, or the inbox
    // trains its readers to ignore the alert.
    expect(vi.mocked(dispatchConcernsRaised).mock.calls[0]![1]).toMatchObject({
      welfare: false,
      safeguarding: false,
    });
  });
});

// ── The assignment tier ────────────────────────────────────
//
// Being assigned a person is what confers the right to follow them up (ruled
// 09/12/2026). Before this the guard admitted the lead and the deputy and
// nobody else, so a 50-person department had two people carrying 50 and no way
// to share the load: assigning somebody granted them nothing, because
// `member_followups.assigned_to_id` is written at 26 sites and read at none.
//
// These tests exist to stop the tier becoming the same kind of decoration.

describe('the assignment tier', () => {
  /** A plain usher: no grants, not the lead, not the deputy. */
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
    // department row, then the assignment lookup finds one, then the
    // department-membership check finds the member.
    setupTrackedSelects([sampleBd], [{ id: 'assignment-1' }], [{ id: 'dm-1' }]);
    setupInsert([{ id: followupId }]);

    await expect(
      createFollowup(mockDb, estherAuth, branchDeptId, memberAId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Reached',
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses an assignee on a member they do not hold', async () => {
    setupTrackedSelects([sampleBd], []);

    // This is the assertion that proves assignment is doing the work rather
    // than department membership: Esther is in the department, and still
    // cannot log on somebody nobody gave her.
    await expect(
      createFollowup(mockDb, estherAuth, branchDeptId, memberBId, {
        contactMethod: 'Phone Call',
        contactStatus: 'Reached',
      }),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
  });

  it('asks about the SUBJECT, not merely whether the caller holds anybody', async () => {
    setupTrackedSelects([sampleBd], [{ id: 'assignment-1' }], [{ id: 'dm-1' }]);
    setupInsert([{ id: followupId }]);

    await createFollowup(mockDb, estherAuth, branchDeptId, memberBId, {
      contactMethod: 'Phone Call',
      contactStatus: 'Reached',
    });

    // The mock never evaluates a WHERE, so "holds Grace but not Michael"
    // cannot be expressed as a result. What CAN be checked is that the
    // question named Michael: drop the subject from the tier call and the
    // lookup becomes "do you hold anyone here", which would let an usher
    // holding Grace log on all fifty.
    expect(boundValues(whereOf(1))).toContain(memberBId);
  });

  it('narrows an assignee’s read of a member to the rows they recorded', async () => {
    setupTrackedSelects([sampleBd], [{ id: 'assignment-1' }], []);

    await listFollowupsForMember(mockDb, estherAuth, branchDeptId, memberAId);

    // chains[2] is the follow-up query. The recorder condition is what stops
    // one usher reading the lead's notes, or another usher's, on the same
    // person. Without it the tier would be decoration.
    expect(boundValues(whereOf(2))).toContain(estherAuth.memberId);
    expect(referencedColumns(whereOf(2))).toContain('recorded_by_id');
  });

  it('does not narrow a lead’s read', async () => {
    setupTrackedSelects([sampleBd], []);

    await listFollowupsForMember(mockDb, adminAuth, branchDeptId, memberAId);

    // A lead sees everything, as before. chains[1] is the follow-up query:
    // resolving the tier costs the lead no assignment lookup at all.
    expect(referencedColumns(whereOf(1))).not.toContain('recorded_by_id');
  });

  it('narrows an assignee’s group-wide list without refusing it', async () => {
    // No subject on a group-wide list, so the tier comes from "do you hold
    // anybody here", and the narrowing decides what comes back.
    setupTrackedSelects([sampleBd], [{ memberId: memberAId }], []);

    await listFollowupsForDepartment(mockDb, estherAuth, branchDeptId, {});

    expect(referencedColumns(whereOf(2))).toContain('recorded_by_id');
  });

  it('refuses the group-wide list to someone who holds nobody', async () => {
    setupTrackedSelects([sampleBd], []);
    await expect(
      listFollowupsForDepartment(mockDb, estherAuth, branchDeptId, {}),
    ).rejects.toThrow(/Only department leads, or someone assigned/);
  });

  it('shows an assignee only their own people on the overdue list', async () => {
    setupTrackedSelects(
      [sampleBd],
      [{ memberId: memberAId }],                       // the tier lookup
      [                                                 // the roster
        { memberId: memberAId, firstName: 'Grace', lastName: 'M', photoUrl: null, email: null },
        { memberId: memberBId, firstName: 'Michael', lastName: 'A', photoUrl: null, email: null },
      ],
      [{ memberId: memberAId }],                        // assignedSubjectIds
      [],                                               // last follow-ups
    );

    const rows = await listOverdueFollowups(mockDb, estherAuth, branchDeptId);

    // The narrowing is on the ROSTER, not the follow-ups: an overdue row is
    // produced by the ABSENCE of a follow-up, so filtering the follow-ups
    // would leave every unheld member looking overdue to everybody.
    expect(rows.map((r) => r.memberId)).toEqual([memberAId]);
  });

  it('refuses an assignee editing a follow-up somebody else recorded', async () => {
    setupTrackedSelects(
      [sampleBd],
      [{ memberId: memberAId }],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: 'the-lead', welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId }]);

    // A follow-up is never deletable and editing is the only fix, so letting
    // an assignee edit the lead's notes would hand them the only mutation path
    // there is over somebody else's account of a conversation.
    await expect(
      updateFollowup(mockDb, estherAuth, branchDeptId, followupId, { notes: 'x' }),
    ).rejects.toThrow(/only edit follow-ups you recorded/i);
  });

  it('lets an assignee correct their own follow-up', async () => {
    setupTrackedSelects(
      [sampleBd],
      [{ memberId: memberAId }],
      [{ id: followupId, branchDepartmentId: branchDeptId, recordedById: estherAuth.memberId, welfareConcern: false, safeguardingConcern: false }],
    );
    setupUpdate([{ id: followupId }]);

    await expect(
      updateFollowup(mockDb, estherAuth, branchDeptId, followupId, { notes: 'x' }),
    ).resolves.toBeTruthy();
  });
});
