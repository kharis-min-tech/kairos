import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import type { Grant } from '@kairos/types';
import { bdaOver, boundValues, testAuth } from '../test-helpers';
import {
  assignFollowup,
  endAssignment,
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
  { id: graceId, homeBranchId: branchId },
  { id: estherId, homeBranchId: branchId },
];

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
    setupSelects([fellowshipRow], bothActive, []);
    setupInsert([{ id: assignmentId }]);

    const created = await assignFollowup(
      mockDb,
      testAuth({ memberId: LEADER, branchId }),
      FELLOWSHIP_ASSIGN,
    );

    expect(created.id).toBe(assignmentId);
  });

  it("lets the branch's Main Pastor assign inside a group they do not lead", async () => {
    setupSelects([fellowshipRow], bothActive, []);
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
    setupSelects([deptRow], bothActive, []);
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
    setupSelects([{ ...fellowshipRow, branchId: otherBranchId }], bothActive, []);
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
    setupSelects([fellowshipRow], bothActive, [{ id: 'already-there' }]);

    // Also enforced by the partial unique index. Caught here so a double-tap
    // in the UI reads as "already assigned" rather than a 500.
    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/already assigned/);
  });

  it('refuses an assignee who is not an active member', async () => {
    setupSelects([fellowshipRow], [{ id: graceId, homeBranchId: branchId }], []);

    await expect(
      assignFollowup(mockDb, testAuth({ memberId: LEADER, branchId }), FELLOWSHIP_ASSIGN),
    ).rejects.toThrow(/Assignee not found/);
  });

  it('stamps the assigner', async () => {
    setupSelects([fellowshipRow], bothActive, []);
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
