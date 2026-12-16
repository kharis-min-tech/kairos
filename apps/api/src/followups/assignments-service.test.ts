import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import type { Grant } from '@kairos/types';
import { bdaOver, boundValues, referencedColumns, testAuth } from '../test-helpers';
import {
  assignFollowup,
  endAssignment,
  listAssignableMembers,
  listContextAssignments,
} from './assignments-service';

/**
 * Who may hand one member to another.
 *
 * The assertion this file exists for is the Branch Data Admin refusal. Every
 * other guard in the follow-up code admits a `branch:write` holder, so a test
 * suite that only proved "the leader can and a stranger cannot" would pass
 * with the ruling's one explicit exclusion missing.
 */

function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'update', 'set', 'groupBy',
  ];
  for (const method of methods) {
    chain[method] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (value: unknown) => void) => resolve(result);
  return chain;
}

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

let chains: Array<Record<string, ReturnType<typeof vi.fn>>>;

function setupSelects(...results: unknown[]) {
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

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

const branchId = '220e8400-0000-0000-0000-000000000002';
const otherBranchId = '220e8400-0000-0000-0000-000000000009';
const fellowshipId = '440e8400-0000-0000-0000-000000000004';
const deptId = '550e8400-0000-0000-0000-000000000005';
const assignmentId = '770e8400-0000-0000-0000-000000000007';
const graceId = '880e8400-0000-0000-0000-000000000011';
const estherId = '880e8400-0000-0000-0000-000000000022';

const LEADER = '990e8400-0000-0000-0000-000000000001';
const PASTOR = '990e8400-0000-0000-0000-000000000002';

function pastorGrant(branch: string): Grant {
  return {
    role: FunctionalRole.BranchPastor,
    scope: { kind: 'branch', id: branch },
    branchId: branch,
  };
}

const fellowshipRow = {
  id: fellowshipId,
  branchId,
  leaderId: LEADER,
  coLeaderId: null,
};
const deptRow = {
  id: deptId,
  branchId,
  leadMemberId: LEADER,
  deputyMemberId: null,
};
/** Both people exist and are active: the lookup `assignFollowup` makes second. */
const bothActive = [
  { id: graceId, homeBranchId: branchId, secondaryBranchId: null },
  { id: estherId, homeBranchId: branchId, secondaryBranchId: null },
];

/**
 * The assignee belongs to the group: the lookup `assignFollowup` makes third,
 * after the two people and before the duplicate check. Spelled out at every
 * happy path rather than left to fall through, because `setupSelects` repeats
 * its last result forever and a sequence one short would hand this query the
 * duplicate check's answer.
 */
const assigneeInGroup = [{ memberId: estherId }];

const FELLOWSHIP_ASSIGN = {
  contextKind: 'fellowship' as const,
  fellowshipId,
  memberId: graceId,
  assignedToId: estherId,
};

beforeEach(() => {
  vi.clearAllMocks();
});

describe('assignFollowup', () => {
  it("lets the fellowship's leader assign", async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    const created = await assignFollowup(
      mockDb,
      testAuth({ memberId: LEADER, branchId }),
      FELLOWSHIP_ASSIGN,
    );

    expect(created.id).toBe(assignmentId);
  });

  it("lets the branch's Main Pastor assign inside a group they do not lead", async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await expect(
      assignFollowup(
        mockDb,
        testAuth({ memberId: PASTOR, branchId, grants: [pastorGrant(branchId)] }),
        FELLOWSHIP_ASSIGN,
      ),
    ).resolves.toBeTruthy();
  });

  it('refuses a Branch Data Admin', async () => {
    setupSelects([fellowshipRow], bothActive, []);
    setupInsert([{ id: assignmentId }]);

    // The ruling (09/12/2026) names the lead, the deputy and the Main Pastor,
    // and says explicitly: no branch admin. A Data Admin passes every other
    // guard in the follow-up code on the strength of `branch:write`, so this
    // is the one assertion that would fail if `mayAssign` were ever
    // refactored into the tier check it sits beside.
    await expect(
      assignFollowup(
        mockDb,
        testAuth({ memberId: 'the-data-admin', branchId, grants: [bdaOver(branchId)] }),
        FELLOWSHIP_ASSIGN,
      ),
    ).rejects.toThrow(/Only the fellowship leader/);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('refuses a Main Pastor of a different branch', async () => {
    setupSelects([fellowshipRow], bothActive, []);

    // A grant is effective only where it was granted.
    await expect(
      assignFollowup(
        mockDb,
        testAuth({ memberId: PASTOR, branchId, grants: [pastorGrant(otherBranchId)] }),
        FELLOWSHIP_ASSIGN,
      ),
    ).rejects.toThrow(/Only the fellowship leader/);
  });

  it('refuses an assignee passing their person on', async () => {
    setupSelects([fellowshipRow], bothActive, []);

    // No onward delegation. Holding Grace lets Esther ring her, not hand her
    // to Samuel.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: estherId, branchId }), {
        ...FELLOWSHIP_ASSIGN,
        assignedToId: 'samuel-1',
      }),
    ).rejects.toThrow(/Only the fellowship leader/);
  });

  it("lets the department's lead assign", async () => {
    setupSelects([deptRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'department',
        departmentId: deptId,
        memberId: graceId,
        assignedToId: estherId,
      }),
    ).resolves.toBeTruthy();
  });

  it("takes the branch from the CONTAINER, not from the caller", async () => {
    setupSelects([{ ...fellowshipRow, branchId: otherBranchId }], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(
      mockDb,
      testAuth({ memberId: LEADER, branchId, systemRole: 'admin' }),
      FELLOWSHIP_ASSIGN,
    );

    // An admin acting across branches must not file the assignment under
    // their own branch, or the scoped reads will never find it again.
    const values = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value['values'].mock.calls[0][0];
    expect(values.branchId).toBe(otherBranchId);
  });

  it('refuses assigning somebody to themselves', async () => {
    setupSelects([fellowshipRow], bothActive, []);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        ...FELLOWSHIP_ASSIGN,
        assignedToId: graceId,
      }),
    ).rejects.toThrow(/cannot be assigned to follow themselves/);
  });

  it('refuses a second active assignment of the same pair', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, [{ id: 'already-there' }]);

    // Also enforced by the partial unique index. Caught here so a double-tap
    // in the UI reads as "already assigned" rather than a 500.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/already assigned/);
  });

  it('refuses an assignee who is not an active member', async () => {
    setupSelects([fellowshipRow], [{ id: graceId, homeBranchId: branchId, secondaryBranchId: null }], []);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/Assignee not found/);
  });

  it('stamps the assigner', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN);

    const values = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value['values'].mock.calls[0][0];
    // This row is what grants somebody reach into another member's contact
    // details, so "who decided that" is not optional.
    expect(values.assignedById).toBe(LEADER);
  });
});

describe('the branch queue', () => {
  const teamRow = { leadMemberId: LEADER, deputyMemberId: null };
  const BRANCH_ASSIGN = {
    contextKind: 'branch' as const,
    memberId: graceId,
    assignedToId: estherId,
  };

  it("lets the branch's Follow-Up Team lead assign", async () => {
    setupSelects([teamRow], bothActive, []);
    setupInsert([{ id: assignmentId }]);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), BRANCH_ASSIGN),
    ).resolves.toBeTruthy();
  });

  it("lets the branch's Main Pastor assign, without consulting the team at all", async () => {
    setupSelects(bothActive, []);
    setupInsert([{ id: assignmentId }]);

    // Confirmed 10/12/2026: the Main Pastor assigns on the branch queue too,
    // because the branch queue is exactly the people in no group and they are
    // the pastor's responsibility.
    await expect(
      assignFollowup(
        mockDb,
        testAuth({ memberId: PASTOR, branchId, grants: [pastorGrant(branchId)] }),
        BRANCH_ASSIGN,
      ),
    ).resolves.toBeTruthy();
  });

  it('refuses an ordinary member', async () => {
    setupSelects([teamRow], bothActive, []);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: 'nobody-1', branchId }), BRANCH_ASSIGN),
    ).rejects.toThrow(/Follow-Up Team lead or the branch Main Pastor/);
  });

  it('refuses when the branch has no Follow-Up Team', async () => {
    setupSelects([], bothActive, []);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), BRANCH_ASSIGN),
    ).rejects.toThrow(/Follow-Up Team lead or the branch Main Pastor/);
  });
});

describe('endAssignment', () => {
  const storedRow = {
    id: assignmentId,
    branchId,
    contextKind: 'fellowship',
    fellowshipId,
    departmentId: null,
    isActive: true,
  };

  it('ends the row rather than deleting it', async () => {
    setupSelects([storedRow], [fellowshipRow]);
    setupUpdate([{ id: assignmentId, isActive: false }]);

    await endAssignment(mockDb, testAuth({ memberId: LEADER, branchId }), assignmentId, {});

    const patch = (mockDb.update as ReturnType<typeof vi.fn>).mock.results[0]!
      .value['set'].mock.calls[0][0];
    // Who was responsible for whom is the same kind of record as a follow-up
    // itself, and `endedReason` is what tells a deliberate unassignment apart
    // from a handoff afterwards.
    expect(patch).toMatchObject({
      isActive: false,
      endedReason: 'unassigned',
      endedById: LEADER,
    });
    expect(patch.endedAt).toBeInstanceOf(Date);
  });

  it('takes authority from the STORED context, not from the caller', async () => {
    setupSelects([storedRow], [fellowshipRow]);
    setupUpdate([{ id: assignmentId }]);

    await endAssignment(mockDb, testAuth({ memberId: LEADER, branchId }), assignmentId, {});

    // chains[1] is the fellowship lookup. If the context came from the request
    // instead, a caller could name a group they DO lead and end an assignment
    // in one they do not.
    expect(boundValues(chains[1]!['where']!.mock.calls[0]![0])).toContain(fellowshipId);
  });

  it('refuses somebody who may not assign in that context', async () => {
    setupSelects([storedRow], [fellowshipRow]);

    await expect(
      endAssignment(mockDb, testAuth({ memberId: 'nobody-1', branchId }), assignmentId, {}),
    ).rejects.toThrow(/Only the fellowship leader/);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('refuses to end an assignment twice', async () => {
    setupSelects([{ ...storedRow, isActive: false }], [fellowshipRow]);

    await expect(
      endAssignment(mockDb, testAuth({ memberId: LEADER, branchId }), assignmentId, {}),
    ).rejects.toThrow(/already ended/);
  });

  it('404s on an unknown assignment', async () => {
    setupSelects([]);

    await expect(
      endAssignment(mockDb, testAuth({ memberId: LEADER, branchId }), assignmentId, {}),
    ).rejects.toThrow(/Assignment not found/);
  });
});

describe('listContextAssignments', () => {
  it('flags the people nobody holds', async () => {
    setupSelects(
      [fellowshipRow],
      [
        { memberId: graceId, firstName: 'Grace', lastName: 'M', photoUrl: null },
        { memberId: 'michael-1', firstName: 'Michael', lastName: 'A', photoUrl: null },
      ],
      [{ id: assignmentId, memberId: graceId, assignedToId: estherId, assignedToFirstName: 'Esther', assignedToLastName: 'B', assignedAt: new Date(), notes: null }],
    );

    const rows = await listContextAssignments(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'fellowship',
      fellowshipId,
    });

    // The unassigned rows are the whole point of the screen: a lead looking at
    // 50 ushers needs to see the ones nobody holds, which is why this lists
    // the roster and joins the assignments rather than listing assignments.
    expect(rows.map((r) => [r.memberId, r.isUnassigned])).toEqual([
      [graceId, false],
      ['michael-1', true],
    ]);
  });

  it('refuses a caller who may not assign there', async () => {
    setupSelects([fellowshipRow]);

    await expect(
      listContextAssignments(mockDb, testAuth({ memberId: 'nobody-1', branchId }), {
        contextKind: 'fellowship',
        fellowshipId,
      }),
    ).rejects.toThrow(/Only the fellowship leader/);
  });

  it('returns an empty list for an empty roster without querying assignments', async () => {
    setupSelects([fellowshipRow], []);

    const rows = await listContextAssignments(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'fellowship',
      fellowshipId,
    });

    expect(rows).toEqual([]);
    // inArray over an empty list is a SQL error in some drivers, and there is
    // nothing to ask about anyway.
    expect(chains.length).toBe(2);
  });
});

/**
 * The ruling of 14/12/2026, in the user's words: *how can an usher head assign
 * choir follow up?* The person being handed the work has to belong to the group
 * the work is in.
 *
 * Note which of the two people this constrains. The SUBJECT was already the
 * group's own roster, because the follow-up services refuse to log on somebody
 * who is not a member. This is about the ASSIGNEE, and `reads the assignee's id`
 * below is the test that pins the difference: swap the two ids in the query and
 * an ushers lead could hand a choir member an usher, which is the same defect
 * wearing the other hat.
 */
describe('an assignee has to be in the group', () => {
  const notInGroup: unknown[] = [];

  it('refuses somebody who is not in the fellowship', async () => {
    setupSelects([fellowshipRow], bothActive, notInGroup);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/only be assigned to a member of that fellowship/);
  });

  it('refuses somebody who is not in the department', async () => {
    setupSelects([deptRow], bothActive, notInGroup);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'department' as const,
        departmentId: deptId,
        memberId: graceId,
        assignedToId: estherId,
      }),
    ).rejects.toThrow(/only be assigned to a member of that department/);
  });

  /**
   * The branch queue is the exception, and it is an exception the user named
   * rather than one the code drifted into. Corrected 14/12/2026: the branch runs
   * mass follow-up campaigns in which anyone may be assigned anyone for a few
   * days. The Follow-Up Team is who ASSIGNS there week to week, which
   * `resolveContext` already enforces, not who may receive.
   */
  it('lets ANYONE in the branch be assigned on the branch queue', async () => {
    setupSelects([{ leadMemberId: LEADER, deputyMemberId: null }], bothActive, []);
    setupInsert([{ id: assignmentId }]);

    // Esther is in no group at all here: no fellowship row, no department row,
    // and crucially not on the Follow-Up Team. A campaign must still reach her.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'branch' as const,
        memberId: graceId,
        assignedToId: estherId,
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses somebody who belongs to a different branch', async () => {
    setupSelects(
      [{ leadMemberId: LEADER, deputyMemberId: null }],
      [
        { id: graceId, homeBranchId: branchId, secondaryBranchId: null },
        { id: estherId, homeBranchId: otherBranchId, secondaryBranchId: null },
      ],
      [],
    );

    // Wide is not unbounded. Chatham's campaign does not reach into Bristol.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'branch' as const,
        memberId: graceId,
        assignedToId: estherId,
      }),
    ).rejects.toThrow(/only be assigned to a member of that branch/);
  });

  it('accepts somebody whose SECONDARY branch is this one', async () => {
    setupSelects(
      [{ leadMemberId: LEADER, deputyMemberId: null }],
      [
        { id: graceId, homeBranchId: branchId, secondaryBranchId: null },
        { id: estherId, homeBranchId: otherBranchId, secondaryBranchId: branchId },
      ],
      [],
    );
    setupInsert([{ id: assignmentId }]);

    // A visit adds a branch and never takes one away, so somebody who attends
    // here is somebody who can knock on a door here.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'branch' as const,
        memberId: graceId,
        assignedToId: estherId,
      }),
    ).resolves.toBeTruthy();
  });

  it('holds the Main Pastor to it as well as the lead', async () => {
    // The ruling named the groups, not the assigner. Extending it to the Main
    // Pastor is consistency rather than a separate decision, and it is written
    // down as such in docs/church-process-decisions.md, so this test is where
    // it gets corrected if that reading is wrong.
    setupSelects([fellowshipRow], bothActive, notInGroup);

    await expect(
      assignFollowup(
        mockDb,
        testAuth({ memberId: PASTOR, branchId, grants: [pastorGrant(branchId)] }),
        FELLOWSHIP_ASSIGN,
      ),
    ).rejects.toThrow(/only be assigned to a member of that fellowship/);
  });

  it("reads the assignee's id, not the subject's", async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN);

    const where = chains
      .map((c) => c['where']?.mock.calls[0]?.[0])
      .find((node) => node && referencedColumns(node).includes('fellowship_id') &&
        referencedColumns(node).includes('member_id'));
    expect(where, 'no query checked fellowship membership').toBeTruthy();
    const bound = boundValues(where);
    expect(bound).toContain(estherId);
    expect(bound).not.toContain(graceId);
  });

  it('lets the assignment through when they are in the group', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    const created = await assignFollowup(
      mockDb,
      testAuth({ memberId: LEADER, branchId }),
      FELLOWSHIP_ASSIGN,
    );

    expect(created.id).toBe(assignmentId);
  });

  /**
   * These two read the bound conditions rather than the thrown message, because
   * mocked rows cannot tell an active membership from a lapsed one, nor the
   * Follow-Up Team from any other department. Both were written after the
   * mutation that deleted the condition passed the suite untouched.
   */
  it('requires the group membership to be active, not merely to exist', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN);

    const where = chains
      .map((c) => c['where']?.mock.calls[0]?.[0])
      .find((n) => n && referencedColumns(n).includes('fellowship_id') &&
        referencedColumns(n).includes('member_id'));
    expect(referencedColumns(where)).toContain('is_active');
    // Someone dropped from the fellowship last month must not still be
    // assignable inside it.
    expect(boundValues(where)).toContain(true);
    expect(boundValues(where)).not.toContain(false);
  });

  it('asks no membership question at all on the branch queue', async () => {
    setupSelects([{ leadMemberId: LEADER, deputyMemberId: null }], bothActive, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'branch' as const,
      memberId: graceId,
      assignedToId: estherId,
    });

    // Three selects: the team lookup for authority, the two people, the
    // duplicate check. A fourth would mean somebody re-narrowed the branch
    // queue to a group, which is what the campaign case forbids.
    expect(chains.length).toBe(3);
    const named = chains
      .map((c) => c['where']?.mock.calls[0]?.[0])
      .filter((n) => n && referencedColumns(n).includes('department_name'));
    expect(named).toHaveLength(1);
  });
});

/**
 * The list the assign dialogs offer. It exists so a client cannot put somebody
 * in front of the lead that `assignFollowup` will then refuse, and it has to
 * agree with `ensureAssigneeInContext` or it recreates the dead end it was
 * written to close.
 */
describe('listAssignableMembers', () => {
  const roster = [{ memberId: estherId, firstName: 'Esther', lastName: 'B', photoUrl: null }];

  it("returns a fellowship's own roster", async () => {
    setupSelects([fellowshipRow], roster);

    const rows = await listAssignableMembers(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'fellowship',
      fellowshipId,
    });

    expect(rows.map((r) => r.memberId)).toEqual([estherId]);
    expect(boundValues(chains[1]!['where']!.mock.calls[0]![0])).toContain(fellowshipId);
  });

  it("returns the branch's Follow-Up Team as a shortlist, not the branch queue", async () => {
    setupSelects([{ leadMemberId: LEADER, deputyMemberId: null }], roster);

    await listAssignableMembers(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'branch',
      branchId,
    });

    // The branch queue's rows are people in NO group; this is the Follow-Up
    // Team. Returning the queue here would offer the lead the very people they
    // are trying to get followed up.
    //
    // A shortlist and not a gate: anyone in the branch may be assigned on the
    // branch queue, so `assignFollowup` accepts people who are not in here and
    // the dialog searches past it. See `assignments-service.ts`.
    const where = chains[1]!['where']!.mock.calls[0]![0];
    expect(boundValues(where)).toContain('Follow-Up Team');
    expect(referencedColumns(where)).toContain('department_name');
  });

  it('is a shortlist on the branch queue, not the eligible set', async () => {
    // Stated as a test because the two differ only on the branch queue, and a
    // future reader looking at `listAssignableMembers` alone would reasonably
    // conclude otherwise.
    setupSelects(
      [{ leadMemberId: LEADER, deputyMemberId: null }],
      [{ id: graceId, homeBranchId: branchId, secondaryBranchId: null },
       { id: 'nobody-in-any-group', homeBranchId: branchId, secondaryBranchId: null }],
      [],
    );
    setupInsert([{ id: assignmentId }]);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
        contextKind: 'branch',
        memberId: graceId,
        assignedToId: 'nobody-in-any-group',
      }),
    ).resolves.toBeTruthy();
  });

  it('refuses a caller who may not assign there', async () => {
    setupSelects([fellowshipRow]);

    // Same gate as assigning. Who is eligible is not public information: it is
    // a group's membership list.
    await expect(
      listAssignableMembers(mockDb, testAuth({ memberId: 'nobody-1', branchId }), {
        contextKind: 'fellowship',
        fellowshipId,
      }),
    ).rejects.toThrow(/Only the fellowship leader/);
  });

  it('only offers active members', async () => {
    setupSelects([deptRow], roster);

    await listAssignableMembers(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'department',
      departmentId: deptId,
    });

    const where = chains[1]!['where']!.mock.calls[0]![0];
    expect(boundValues(where)).toContain(true);
    expect(boundValues(where)).not.toContain(false);
  });
});

/**
 * The end date, for the mass campaigns. Option taken 15/12/2026: an assignment
 * can be given an expiry when it is made, and the date is the revocation
 * because authority is computed per request. The nightly sweep that follows is
 * housekeeping for `uq_mfa_active_pair`, not enforcement.
 */
describe('an assignment can be given an end date', () => {
  const expiresAt = new Date('2026-12-20T09:00:00.000Z');

  it('stores the date it was given', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), {
      ...FELLOWSHIP_ASSIGN,
      expiresAt,
    });

    const values = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value['values'].mock.calls[0][0];
    expect(values.expiresAt).toBe(expiresAt);
  });

  it('stores null when none was given, which is the common case', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, []);
    setupInsert([{ id: assignmentId }]);

    await assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN);

    // Every assignment the Follow-Up Team makes week to week runs until
    // somebody ends it. Undefined here would write SQL DEFAULT rather than
    // null, which is the same thing today and would stop being so the moment
    // the column gained one.
    const values = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value['values'].mock.calls[0][0];
    expect(values.expiresAt).toBeNull();
  });

  it('checks the duplicate pair on the FLAG, not on the expiry', async () => {
    setupSelects([fellowshipRow], bothActive, assigneeInGroup, [{ id: 'already-there' }]);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/already assigned/);

    // The one place in this file that must NOT use `isLiveAssignment`. It
    // mirrors `uq_mfa_active_pair`, which is keyed on the flag and knows
    // nothing about expiry, so an expired row the sweep has not reached still
    // occupies the index. Asking the authority question here would let the
    // insert through to a unique violation and a 500 instead of this conflict.
    const where = chains
      .map((c) => c['where']?.mock.calls[0]?.[0])
      .find((n) => n && referencedColumns(n).includes('assigned_to_id'));
    expect(referencedColumns(where)).toContain('is_active');
    expect(referencedColumns(where)).not.toContain('expires_at');
  });

  it('shows the date on the queue, so a lead can see what they set', async () => {
    setupSelects(
      [fellowshipRow],
      [{ memberId: graceId, firstName: 'Grace', lastName: 'M', photoUrl: null }],
      [
        {
          id: assignmentId,
          memberId: graceId,
          assignedToId: estherId,
          assignedToFirstName: 'Esther',
          assignedToLastName: 'B',
          assignedAt: new Date(),
          expiresAt,
          notes: null,
        },
      ],
    );

    const rows = await listContextAssignments(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'fellowship',
      fellowshipId,
    });

    // A campaign assignment that does not say when it ends is indistinguishable
    // from a standing one, which defeats the point of setting a date.
    expect(rows[0]!.assignments[0]!.expiresAt).toBe(expiresAt);
  });

  it('narrows the queue to live assignments', async () => {
    setupSelects(
      [fellowshipRow],
      [{ memberId: graceId, firstName: 'Grace', lastName: 'M', photoUrl: null }],
      [],
    );

    await listContextAssignments(mockDb, testAuth({ memberId: LEADER, branchId }), {
      contextKind: 'fellowship',
      fellowshipId,
    });

    // Between the expiry passing and the sweep running, an expired row must not
    // read as somebody holding this person, or the lead sees cover that is not
    // there.
    expect(referencedColumns(chains[2]!['where']!.mock.calls[0]![0])).toContain('expires_at');
  });
});
