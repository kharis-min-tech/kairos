import { describe, it, expect, vi, beforeEach } from 'vitest';
import { boundValues, referencedColumns, testAuth } from '../test-helpers';
import {
  endBranchAssignmentsOnGroupJoin,
  endFellowshipAssignmentsOnLeave,
  endDepartmentAssignmentsOnLeave,
} from './handoff-service';

const mockDispatch = vi.fn();
vi.mock('../notifications/service', () => ({
  dispatchNotification: (...a: unknown[]) => mockDispatch(...a),
}));

function createChain(result: unknown) {
  const chain: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'limit', 'update', 'set', 'returning']) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

const mockDb = {
  select: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

let updateChain: Record<string, ReturnType<typeof vi.fn>>;

function setupEnded(rows: unknown[], subject: unknown[] = [{ firstName: 'Grace', lastName: 'Mensah' }]) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    updateChain = createChain(rows) as Record<string, ReturnType<typeof vi.fn>>;
    return updateChain;
  });
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(subject));
}

const branchId = '220e8400-0000-0000-0000-000000000002';
const fellowshipId = '440e8400-0000-0000-0000-000000000004';
const deptId = '550e8400-0000-0000-0000-000000000005';
const graceId = '880e8400-0000-0000-0000-000000000011';
const estherId = '880e8400-0000-0000-0000-000000000022';
const michaelId = '880e8400-0000-0000-0000-000000000033';

const endedRow = {
  id: 'assignment-1',
  branchId,
  memberId: graceId,
  assignedToId: estherId,
};

const auth = testAuth({ memberId: 'the-lead', branchId });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('joining a group', () => {
  it('ends the branch assignment and keeps the row', async () => {
    setupEnded([endedRow]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    const patch = updateChain['set']!.mock.calls[0]![0];
    // Ended, never deleted: who was responsible for whom is the same kind of
    // record as a follow-up itself, and `endedReason` is what tells a handoff
    // apart from a deliberate unassignment afterwards.
    expect(patch).toMatchObject({ isActive: false, endedReason: 'joined_group' });
    expect(patch.endedAt).toBeInstanceOf(Date);
  });

  it('records who caused it, not who held the person', async () => {
    setupEnded([endedRow]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    // The audit question is "who ended this", and on a handoff the answer is
    // whoever added them to the group.
    expect(updateChain['set']!.mock.calls[0]![0].endedById).toBe(auth.memberId);
  });

  it('tells every assignee who held them', async () => {
    setupEnded([endedRow, { ...endedRow, id: 'assignment-2', assignedToId: michaelId }]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    // A person can be assigned to a few people at once, which is why the table
    // is a join table. Telling only the first would leave the second checking
    // on somebody who has moved on.
    expect(mockDispatch.mock.calls[0]![1].recipientMemberIds).toEqual([estherId, michaelId]);
  });

  it('names the person in the message', async () => {
    setupEnded([endedRow]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    // Unlike the concerns emails, this one names them: the recipient already
    // held their contact details, and "somebody has left your list" is not
    // actionable.
    expect(mockDispatch.mock.calls[0]![1].payload.subjectName).toBe('Grace Mensah');
  });

  it('touches only the BRANCH context', async () => {
    setupEnded([endedRow]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    // Joining a fellowship must not end the department lead's assignment on
    // the same person. Those are two different relationships, which is the
    // whole reason the table carries a context.
    const where = updateChain['where']!.mock.calls[0]![0];
    expect(boundValues(where)).toContain('branch');
    expect(referencedColumns(where)).toContain('context_kind');
  });

  it('tells nobody when the person was on nobody’s list', async () => {
    setupEnded([]);

    await endBranchAssignmentsOnGroupJoin(mockDb, auth, graceId);

    expect(mockDispatch).not.toHaveBeenCalled();
  });
});

describe('leaving a group', () => {
  it('ends that fellowship’s assignments', async () => {
    setupEnded([{ ...endedRow, id: 'assignment-3' }]);

    await endFellowshipAssignmentsOnLeave(mockDb, auth, fellowshipId, graceId);

    const where = updateChain['where']!.mock.calls[0]![0];
    // Named, so leaving one fellowship cannot end an assignment made in
    // another.
    expect(boundValues(where)).toContain(fellowshipId);
    expect(updateChain['set']!.mock.calls[0]![0].endedReason).toBe('left_group');
  });

  it('ends that department’s assignments', async () => {
    setupEnded([{ ...endedRow, id: 'assignment-4' }]);

    await endDepartmentAssignmentsOnLeave(mockDb, auth, deptId, graceId);

    expect(boundValues(updateChain['where']!.mock.calls[0]![0])).toContain(deptId);
    expect(updateChain['set']!.mock.calls[0]![0].endedReason).toBe('left_group');
  });

  it('ends only ACTIVE rows', async () => {
    setupEnded([endedRow]);

    await endFellowshipAssignmentsOnLeave(mockDb, auth, fellowshipId, graceId);

    // Without this an already-ended row is re-ended, which rewrites its
    // `endedReason` and re-emails somebody about a handoff from last March.
    expect(referencedColumns(updateChain['where']!.mock.calls[0]![0])).toContain('is_active');
  });
});
