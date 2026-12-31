import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import { boundValues } from '../test-helpers';

// ── Flexible Drizzle mock builder ─────────────────────────
function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoUpdate',
    'update', 'set',
    'groupBy',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;
let lastOrderByArgs: unknown[] = [];
/**
 * The chains handed out, in order, so a test can say which query carried
 * which condition. `listEnrollments` now runs three selects per call and two
 * of them deliberately carry different conditions, which cannot be asserted
 * from the last chain alone.
 */
let selectChains: Array<Record<string, ReturnType<typeof vi.fn>>> = [];
const selectChain = (i: number) => selectChains[i]!;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  lastOrderByArgs = [];
  selectChains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    const chain = createChain(r);
    // Capture the orderBy arguments so we can assert sortBy behaviour
    chain.orderBy = vi.fn((...args: unknown[]) => {
      lastOrderByArgs = args;
      return chain;
    });
    selectChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
}

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

// ── Mock email sender (fire-and-forget) ───────────────────
vi.mock('@kairos/utils', async () => {
  const actual = await vi.importActual<typeof import('@kairos/utils')>('@kairos/utils');
  return {
    ...actual,
    sendMentorAssignedEmail: vi.fn(() => Promise.resolve()),
  };
});

// ── Fixtures ──────────────────────────────────────────────

const branchId = '220e8400-0000-0000-0000-000000000002';
const otherBranchId = '330e8400-0000-0000-0000-000000000003';
const memberId = '440e8400-0000-0000-0000-000000000004';
const teacherId = '550e8400-0000-0000-0000-000000000005';
const enrollmentId = '660e8400-0000-0000-0000-000000000006';
const enrollment2Id = '660e8400-0000-0000-0000-000000000007';
const enrollment3Id = '660e8400-0000-0000-0000-000000000008';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderAuth = { memberId: '000-leader', email: 'leader@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const leaderOtherBranch = { memberId: '000-leader-b', email: 'leader-b@test.com', systemRole: 'member' as const, branchId: otherBranchId, homeBranchId: otherBranchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

beforeEach(() => {
  vi.clearAllMocks();
});

// ── listEnrollments ───────────────────────────────────────

describe('listEnrollments', () => {
  it('refuses a non-admin query for a branch they hold nothing over', async () => {
    // BEHAVIOUR CHANGE, deliberate, and the same one made in
    // `getHealthSummary`. This used to DISCARD `query.branchId` for every
    // non-admin and answer with their own branch's rows instead. Two problems
    // in one line: you were handed a different branch's data than the one you
    // asked for, with nothing saying so, and a Data Admin granted over
    // Chatham could never list Chatham because their own request was thrown
    // away before it was ever checked.
    //
    // Named means checked, absent means mine — the house rule from
    // `forms/service.ts` and `attendance`.
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await expect(
      listEnrollments(mockDb, leaderAuth, { branchId: otherBranchId, page: 1, limit: 20 }),
    ).rejects.toThrow('You can only access new believers data for your branch');
  });

  /**
   * The pipeline board draws six stage columns and a "Joined a Department"
   * tile, and every one of those counts came from `.filter()` over whatever
   * the page had loaded. At 200 rows of a 400-row pipeline the columns were
   * reading half the branch and presenting it as the branch, next to an
   * "Active" tile showing the real total. The tally is computed over the
   * whole scope so those numbers agree.
   */
  it('tallies every stage over the whole pipeline, not the page on screen', async () => {
    setupSelectSequence([], [{ total: 412 }], [
      { stage: 'session-1', value: 120 },
      { stage: 'session-4', value: 80 },
      { stage: 'integrated', value: 212 },
    ]);
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, adminAuth, { branchId, page: 1, limit: 200 });

    expect(result.total).toBe(412);
    expect(result.summary.byStage['session-1']).toBe(120);
    expect(result.summary.byStage['session-4']).toBe(80);
    expect(result.summary.byStage['integrated']).toBe(212);
    // A stage nobody is at reads zero rather than undefined, so a column
    // header never renders blank.
    expect(result.summary.byStage['session-2']).toBe(0);

    // The tally query counts the scope, so it must not be windowed.
    expect(selectChain(2)['groupBy']).toHaveBeenCalled();
    expect(selectChain(2)['limit']).not.toHaveBeenCalled();
    expect(selectChain(2)['offset']).not.toHaveBeenCalled();
  });

  /**
   * Stated with `stage` rather than any other filter because this is the one
   * filter the tally must ignore: it narrows the same dimension the tally
   * describes, so honouring it would leave exactly one non-zero column every
   * time and the other five reading zero while holding people.
   */
  it('narrows the page by stage without narrowing the tally', async () => {
    setupSelectSequence([], [{ total: 20 }], [{ stage: 'session-2', value: 20 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, adminAuth, {
      branchId,
      stage: 'session-2',
      page: 1,
      limit: 200,
    });

    expect(boundValues(selectChain(0)['where']!.mock.calls[0]![0])).toContain('session-2');
    expect(boundValues(selectChain(1)['where']!.mock.calls[0]![0])).toContain('session-2');
    expect(boundValues(selectChain(2)['where']!.mock.calls[0]![0])).not.toContain('session-2');
  });

  /**
   * Every other filter chooses which pipeline is being talked about, so the
   * tally has to honour it. A teacher's board tallying the whole branch would
   * put numbers on their columns that have nothing to do with their rows.
   */
  it('keeps the branch and teacher filters on the tally', async () => {
    setupSelectSequence([], [{ total: 3 }], [{ stage: 'session-1', value: 3 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, adminAuth, { branchId, teacherId, page: 1, limit: 200 });

    const tallyValues = boundValues(selectChain(2)['where']!.mock.calls[0]![0]);
    expect(tallyValues).toContain(branchId);
    expect(tallyValues).toContain(teacherId);
  });

  it('honors sortBy=date-added (default) by ordering on enrolledAt desc', async () => {
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, adminAuth, { branchId, page: 1, limit: 20 });
    // Default sort: a single orderBy argument
    expect(lastOrderByArgs.length).toBe(1);
  });

  it('honors sortBy=name by ordering on member firstName + lastName', async () => {
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, adminAuth, { branchId, sortBy: 'name', page: 1, limit: 20 });
    // Name sort: two columns (first then last)
    expect(lastOrderByArgs.length).toBe(2);
  });

  it('refuses a foreign branch on the name-sort path too, before the join runs', async () => {
    // The join-driven path has its own query builder, so it gets its own
    // assertion: the refusal happens before any of it, not inside one branch
    // of the sort logic.
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await expect(
      listEnrollments(mockDb, leaderAuth, {
        branchId: otherBranchId,
        sortBy: 'name',
        page: 1,
        limit: 20,
      }),
    ).rejects.toThrow('You can only access new believers data for your branch');
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('still runs the name-sort join for a branch the caller can reach', async () => {
    // Non-vacuity for the above: the name-sort path itself still works, so
    // the refusal is about the branch and not about the sort.
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, leaderAuth, { sortBy: 'name', page: 1, limit: 20 });
    expect(lastOrderByArgs.length).toBe(2);
  });

  it('honors sortBy=last-activity by ordering on updatedAt desc', async () => {
    setupSelectSequence([], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, adminAuth, { branchId, sortBy: 'last-activity', page: 1, limit: 20 });
    expect(lastOrderByArgs.length).toBe(1);
  });

  it('admin can list across any branch', async () => {
    setupSelectSequence(
      [{ id: enrollmentId, memberId, branchId, stage: 'enrolled', memberFirstName: 'A', memberLastName: 'B' }],
      [{ total: 1 }],
    );
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, adminAuth, { branchId: otherBranchId, page: 1, limit: 20 });
    expect(result.total).toBe(1);
    expect(result.data).toHaveLength(1);
  });

  // ── Persona scope (non-admin / non-pastor) ────────────────

  it('non-admin / non-pastor: checks NB-dept-leader + NB-Teacher role before listing', async () => {
    // 1: isNewBelieversDeptLeader → not a leader
    // 2: isNewBelieverTeacher → does not hold the role
    // 3: main rows query (returns nothing — personaOr makes the where row-scoped)
    // 4: count
    // 5: stage tally
    setupSelectSequence([], [], [], [{ total: 0 }], []);
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.total).toBe(0);
    // 5 selects = persona ladder ran + row query + count + stage tally
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(5);
    // The tally is row-scoped for this caller too. A plain member's board
    // must not be given the branch's stage numbers beside their own one row.
    expect(boundValues(selectChain(4)['where']!.mock.calls[0]![0])).toContain(memberAuth.memberId);
  });

  it('NB-dept leader sees the full branch (no row-level persona OR)', async () => {
    // 1: isNewBelieversDeptLeader → leader hit
    // 2: isNewBelieverTeacher → don't care, runs anyway via Promise.all
    // 3: main rows query (full branch, 2 rows)
    // 4: count
    setupSelectSequence(
      [{ id: 'bd-1' }],
      [],
      [
        { id: enrollmentId, memberId, branchId, stage: 'enrolled', memberFirstName: 'A', memberLastName: 'B' },
        { id: enrollment2Id, memberId: 'other-member', branchId, stage: 'session-1', memberFirstName: 'C', memberLastName: 'D' },
      ],
      [{ total: 2 }],
    );
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.total).toBe(2);
    expect(result.data).toHaveLength(2);
  });

  it('NB-Teacher role holder sees the full branch', async () => {
    // 1: isNewBelieversDeptLeader → not a leader
    // 2: isNewBelieverTeacher → holds the role
    // 3: main rows + 4: count
    setupSelectSequence(
      [],
      [{ id: 'mr-1' }],
      [{ id: enrollmentId, memberId, branchId, stage: 'enrolled', memberFirstName: 'A', memberLastName: 'B' }],
      [{ total: 1 }],
    );
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.total).toBe(1);
  });

  it('non-admin member with no branch context returns empty without leaking', async () => {
    const memberNoBranch = { ...memberAuth, branchId: undefined as unknown as string };
    setupSelectSequence([], [], [], [{ total: 0 }]);
    const { listEnrollments } = await import('./service');
    const result = await listEnrollments(mockDb, memberNoBranch, { page: 1, limit: 20 });
    expect(result.total).toBe(0);
    expect(result.data).toEqual([]);
    // No DB calls — short-circuit before the persona ladder. Kept when branch
    // resolution changed: with no branch on either side there is nothing to
    // authorise against, and letting `undefined` through would have had
    // `enforceBranchScope` compare undefined to undefined and pass.
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(0);
  });
});

// ── getEnrollment persona scope ───────────────────────────

describe('getEnrollment persona scope', () => {
  const baseEnrollmentRow = {
    id: enrollmentId,
    memberId,
    branchId,
    teacherId: null,
    mentorId: null,
    stage: 'session-1',
    enrolledAt: new Date(),
    completedAt: null,
    sessionCompletedAt: null,
    sessionFeedback: null,
    joinedDepartmentId: null,
    notes: null,
    isActive: true,
    createdAt: new Date(),
    updatedAt: new Date(),
    memberFirstName: 'A',
    memberLastName: 'B',
    teacherFirstName: null,
    teacherLastName: null,
    mentorFirstName: null,
    mentorLastName: null,
  };

  it('admin can read any enrollment', async () => {
    setupSelectSequence([baseEnrollmentRow], []);
    const { getEnrollment } = await import('./service');
    const result = await getEnrollment(mockDb, adminAuth, enrollmentId);
    expect(result.id).toBe(enrollmentId);
  });

  it('student can read their own enrollment', async () => {
    setupSelectSequence([baseEnrollmentRow], []);
    const { getEnrollment } = await import('./service');
    const result = await getEnrollment(mockDb, memberAuth, enrollmentId);
    expect(result.id).toBe(enrollmentId);
  });

  it('teacher-on-row can read the enrollment they teach', async () => {
    const taughtRow = { ...baseEnrollmentRow, memberId: 'other-member', teacherId: memberAuth.memberId };
    setupSelectSequence([taughtRow], []);
    const { getEnrollment } = await import('./service');
    const result = await getEnrollment(mockDb, memberAuth, enrollmentId);
    expect(result.id).toBe(enrollmentId);
  });

  it('mentor-on-row can read the enrollment they mentor', async () => {
    const mentoredRow = { ...baseEnrollmentRow, memberId: 'other-member', mentorId: memberAuth.memberId };
    setupSelectSequence([mentoredRow], []);
    const { getEnrollment } = await import('./service');
    const result = await getEnrollment(mockDb, memberAuth, enrollmentId);
    expect(result.id).toBe(enrollmentId);
  });

  it('unrelated member without NB-leader / Teacher-role is denied', async () => {
    // 1: row lookup (unrelated member to the row)
    // 2: isNewBelieversDeptLeader → []
    // 3: isNewBelieverTeacher → []
    const otherRow = { ...baseEnrollmentRow, memberId: 'someone-else' };
    setupSelectSequence([otherRow], [], []);
    const { getEnrollment } = await import('./service');
    await expect(getEnrollment(mockDb, memberAuth, enrollmentId)).rejects.toThrow(
      /do not have access/i,
    );
  });

  it('NB-dept leader can read any enrollment in their branch', async () => {
    const otherRow = { ...baseEnrollmentRow, memberId: 'someone-else' };
    setupSelectSequence([otherRow], [{ id: 'bd-1' }], [], []);
    const { getEnrollment } = await import('./service');
    const result = await getEnrollment(mockDb, leaderAuth, enrollmentId);
    expect(result.id).toBe(enrollmentId);
  });
});

// ── Mentor follow-ups ─────────────────────────────────────

describe('createMentorFollowup', () => {
  function setupInsert(returnedRow: unknown) {
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain([returnedRow]));
  }

  it('the assigned mentor can create a follow-up on their mentee', async () => {
    // select: enrollment lookup (the one used to check mentorId) → success
    setupSelectSequence([{ id: enrollmentId, branchId, mentorId: memberId }]);
    setupInsert({ id: 'fu-1', enrollmentId, mentorMemberId: memberId, note: 'good chat' });
    const { createMentorFollowup } = await import('./service');
    const result = await createMentorFollowup(mockDb, memberAuth, enrollmentId, { note: 'good chat' });
    expect(result?.id).toBe('fu-1');
  });

  it('a non-mentor member without NB-leader / Teacher role is denied', async () => {
    setupSelectSequence(
      [{ id: enrollmentId, branchId, mentorId: 'other-mentor' }],
      [], // not NB-leader
      [], // no Teacher role
    );
    const { createMentorFollowup } = await import('./service');
    await expect(
      createMentorFollowup(mockDb, memberAuth, enrollmentId, { note: 'sneaky' }),
    ).rejects.toThrow(/assigned mentor|NB leader|pastor\/admin/i);
  });

  it('admin can write a follow-up even when not the assigned mentor', async () => {
    setupSelectSequence([{ id: enrollmentId, branchId, mentorId: 'other-mentor' }]);
    setupInsert({ id: 'fu-2', enrollmentId, mentorMemberId: 'other-mentor', note: 'admin note' });
    const { createMentorFollowup } = await import('./service');
    const result = await createMentorFollowup(mockDb, adminAuth, enrollmentId, { note: 'admin note' });
    expect(result?.id).toBe('fu-2');
  });

  it('NotFound when the enrollment does not exist', async () => {
    setupSelectSequence([]); // enrollment lookup returns nothing
    const { createMentorFollowup } = await import('./service');
    await expect(
      createMentorFollowup(mockDb, adminAuth, enrollmentId, { note: 'x' }),
    ).rejects.toThrow(/Enrollment/);
  });
});

describe('updateMentorFollowup', () => {
  // Replaces the deleteMentorFollowup suite. No follow-up in this system is
  // deletable, in any table, by anybody (12/12/2026); correction replaces it,
  // and carries the same permission the delete used to.
  it('the author can correct their own follow-up', async () => {
    setupSelectSequence(
      [{ id: 'fu-1', enrollmentId, createdBy: memberId }],
      [{ id: enrollmentId, branchId, mentorId: memberId }],
    );
    setupUpdate([{ id: 'fu-1', note: 'corrected' }]);
    const { updateMentorFollowup } = await import('./service');
    const result = await updateMentorFollowup(mockDb, memberAuth, 'fu-1', {
      note: 'corrected',
    });
    expect(result?.id).toBe('fu-1');
  });

  it('a different member without the NB-leader role is denied', async () => {
    setupSelectSequence(
      [{ id: 'fu-1', enrollmentId, createdBy: 'someone-else' }],
      [{ id: enrollmentId, branchId, mentorId: memberId }],
      [], // not NB-leader
    );
    const { updateMentorFollowup } = await import('./service');
    await expect(
      updateMentorFollowup(mockDb, memberAuth, 'fu-1', { note: 'x' }),
    ).rejects.toThrow(/author|NB leader|pastor\/admin/i);
  });

  it('an admin can correct any follow-up', async () => {
    setupSelectSequence(
      [{ id: 'fu-1', enrollmentId, createdBy: 'someone-else' }],
      [{ id: enrollmentId, branchId, mentorId: 'someone-else' }],
    );
    setupUpdate([{ id: 'fu-1', note: 'corrected' }]);
    const { updateMentorFollowup } = await import('./service');
    const result = await updateMentorFollowup(mockDb, adminAuth, 'fu-1', {
      note: 'corrected',
    });
    expect(result?.id).toBe('fu-1');
  });

  it('never deactivates the row', async () => {
    setupSelectSequence(
      [{ id: 'fu-1', enrollmentId, createdBy: memberId }],
      [{ id: enrollmentId, branchId, mentorId: memberId }],
    );
    setupUpdate([{ id: 'fu-1' }]);
    const { updateMentorFollowup } = await import('./service');
    await updateMentorFollowup(mockDb, memberAuth, 'fu-1', { note: 'corrected' });
    // What the removed function did was `isActive: false`, which hid the row
    // from every reader. A correction that soft-deletes is the delete again
    // under a different name.
    const chain = vi.mocked(mockDb.update).mock.results[0]!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    const patch = chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(patch).not.toHaveProperty('isActive');
  });

  it('is not accompanied by a delete', async () => {
    const mod = await import('./service');
    expect('deleteMentorFollowup' in mod).toBe(false);
  });
});

// ── advanceStage (updateEnrollment with stage change) ─────

describe('updateEnrollment stage advancement', () => {
  it('throws ForbiddenError when a leader tries to update an enrollment in another branch', async () => {
    // First select: load existing — returns enrollment in `branchId`
    // Second select: enforceTeacherOrAbove inside (only runs for non-admin/pastor) — but enforce branch scope fires first
    setupSelectSequence(
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // member-role lookup for isNewBelieverTeacher
      [],
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, leaderOtherBranch, enrollmentId, { stage: 'session-1' }),
    ).rejects.toThrow(/Only New Believers Teachers|only access new believers data/);
  });

  it('rejects a plain member (no leader / teacher role)', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      [], // no New Believers Teacher role
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, memberAuth, enrollmentId, { stage: 'session-1' }),
    ).rejects.toThrow('Only New Believers Teachers');
  });

  it('admin can advance stage with side effects', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
    );
    setupUpdate([{ id: enrollmentId, stage: 'session-1', branchId }]);
    const { updateEnrollment } = await import('./service');
    const result = await updateEnrollment(mockDb, adminAuth, enrollmentId, { stage: 'session-1' });
    expect(result.stage).toBe('session-1');
  });

  it('refuses to advance from a session stage that has not been marked complete', async () => {
    setupSelectSequence(
      // existing: in session-1, no completion mark
      [{ branchId, stage: 'session-1', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, adminAuth, enrollmentId, { stage: 'session-2' }),
    ).rejects.toThrow(/Cannot advance from session-1/);
  });

  it('refuses to advance from a completed session stage without feedback', async () => {
    setupSelectSequence(
      [{
        branchId,
        stage: 'session-1',
        sessionCompletedAt: { 'session-1': new Date('2026-05-01').toISOString() },
        sessionFeedback: {},
        mentorId: null,
        memberId,
      }],
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, adminAuth, enrollmentId, { stage: 'session-2' }),
    ).rejects.toThrow(/session feedback/);
  });

  it('allows advancing from a session stage when completion and feedback are supplied together', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'session-1', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // My new mark-session-complete gate: attendance check for session-1
      [{ sessionId: 'session-a' }],
      // Existing stage-advance gate: attendance check for session-1
      [{ sessionId: 'session-a' }],
    );
    setupUpdate([{ id: enrollmentId, stage: 'session-2', branchId }]);
    const { updateEnrollment } = await import('./service');
    const result = await updateEnrollment(mockDb, adminAuth, enrollmentId, {
      stage: 'session-2',
      sessionCompletedAt: { 'session-1': new Date('2026-05-01').toISOString() },
      sessionFeedback: { 'session-1': 'Ready for the next session.' },
    });
    expect(result.stage).toBe('session-2');
  });

  it('refuses to advance from a session stage without matching present attendance', async () => {
    // With the mark-session-complete gate in place, this now fails at the
    // earlier gate — same underlying rule, different message.
    setupSelectSequence(
      [{ branchId, stage: 'session-1', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      [],
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, adminAuth, enrollmentId, {
        stage: 'session-2',
        sessionCompletedAt: { 'session-1': new Date('2026-05-01').toISOString() },
        sessionFeedback: { 'session-1': 'Ready for the next session.' },
      }),
    ).rejects.toThrow(/attendance/);
  });

  it('refuses to mark a session stage complete without attendance (no stage change)', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'session-1', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // No attendance row for session-1
      [],
    );
    const { updateEnrollment } = await import('./service');
    await expect(
      updateEnrollment(mockDb, adminAuth, enrollmentId, {
        sessionCompletedAt: { 'session-1': new Date('2026-05-01').toISOString() },
        sessionFeedback: { 'session-1': 'Went well.' },
      }),
    ).rejects.toThrow(/Cannot mark session-1 complete/);
  });

  it('allows marking a session stage complete when attendance exists (no stage change)', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'session-1', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // Attendance row exists
      [{ sessionId: 'session-a' }],
    );
    setupUpdate([{ id: enrollmentId, stage: 'session-1', branchId }]);
    const { updateEnrollment } = await import('./service');
    const result = await updateEnrollment(mockDb, adminAuth, enrollmentId, {
      sessionCompletedAt: { 'session-1': new Date('2026-05-01').toISOString() },
      sessionFeedback: { 'session-1': 'Went well.' },
    });
    expect(result.stage).toBe('session-1');
  });

  it('allows reversing a session move without requiring feedback for the current stage', async () => {
    setupSelectSequence(
      [{ branchId, stage: 'session-2', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
    );
    setupUpdate([{ id: enrollmentId, stage: 'session-1', branchId }]);
    const { updateEnrollment } = await import('./service');
    const result = await updateEnrollment(mockDb, adminAuth, enrollmentId, { stage: 'session-1' });
    expect(result.stage).toBe('session-1');
  });
});

// ── bulkAdvance ───────────────────────────────────────────

describe('bulkAdvance', () => {
  it('returns { advanced: N, failed: 0 } when every id succeeds', async () => {
    // 3 enrollments, each needs: 1 select (existing) + 1 update.
    // setupSelectSequence cycles through results; we need 3 successful loads.
    setupSelectSequence(
      // enrollment 1
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // enrollment 2
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      // enrollment 3
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
    );
    setupUpdate([{ id: 'any', stage: 'session-1', branchId }]);

    const { bulkAdvance } = await import('./service');
    const result = await bulkAdvance(mockDb, adminAuth, {
      enrollmentIds: [enrollmentId, enrollment2Id, enrollment3Id],
      targetStage: 'session-1',
    });
    expect(result).toEqual({ advanced: 3, failed: 0 });
  });

  it('continues advancing after a single failure and reports { advanced: N-1, failed: 1 }', async () => {
    // Failure pattern: the 2nd lookup returns [] → NotFoundError → caught.
    // Each successful updateEnrollment fires 3 extra selects via the workflow
    // notification path (student, actor, branchAuthority). The dispatcher
    // early-exits on empty recipients so no further reads. Pad accordingly.
    setupSelectSequence(
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
      [], [], [], // enrollment 1 notification path
      [], // not found for enrollment 2 (next "existing" lookup)
      [{ branchId, stage: 'enrolled', sessionCompletedAt: {}, sessionFeedback: {}, mentorId: null, memberId }],
    );
    setupUpdate([{ id: 'any', stage: 'session-1', branchId }]);

    // Suppress the console.error this test deliberately triggers.
    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const { bulkAdvance } = await import('./service');
    const result = await bulkAdvance(mockDb, adminAuth, {
      enrollmentIds: [enrollmentId, enrollment2Id, enrollment3Id],
      targetStage: 'session-1',
    });
    expect(result).toEqual({ advanced: 2, failed: 1 });
    // The structured logger emits a single JSON string; just assert that
    // the failing enrollment id surfaced somewhere in the log payload.
    expect(errSpy).toHaveBeenCalledWith(
      expect.stringContaining(enrollment2Id),
    );
    errSpy.mockRestore();
  });

  it('reports failed for every id when none can be advanced', async () => {
    // Every existing lookup returns [] → NotFoundError each time.
    setupSelectSequence([], [], []);

    const errSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const { bulkAdvance } = await import('./service');
    const result = await bulkAdvance(mockDb, adminAuth, {
      enrollmentIds: [enrollmentId, enrollment2Id, enrollment3Id],
      targetStage: 'session-1',
    });
    expect(result).toEqual({ advanced: 0, failed: 3 });
    expect(errSpy).toHaveBeenCalledTimes(3);
    errSpy.mockRestore();
  });
});

// ── createEnrollment branch scope ─────────────────────────

describe('createEnrollment', () => {
  it('refuses non-admin / non-pastor callers', async () => {
    const { createEnrollment } = await import('./service');
    await expect(
      createEnrollment(mockDb, leaderAuth, { memberId, branchId }),
    ).rejects.toThrow('Only admins or pastors');
  });
  it('admin can create an enrollment in any branch', async () => {
    // isNewBelieverTeacher → []; activeTeaching → []; activeMentoring → []; duplicate-check → []
    setupSelectSequence([], [], [], []);
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain([{ id: enrollmentId, memberId, branchId, stage: 'session-1' }]));

    const { createEnrollment } = await import('./service');
    const result = await createEnrollment(mockDb, adminAuth, { memberId, branchId });
    expect(result.id).toBe(enrollmentId);
  });
});

// ── getHealthSummary ──────────────────────────────────────

describe('getHealthSummary', () => {
  it('returns the trend window, funnel buckets, and stale count for an admin', async () => {
    // Three select calls, in order: trend → funnel → stale+active counts
    setupSelectSequence(
      // 1) attendanceTrend rows (newest-first)
      [
        {
          sessionId: 's1',
          sessionDate: '2026-05-15T10:00:00.000Z',
          sessionStage: 'session-1',
          topic: 'Foundations of Faith',
          attended: 8,
          eligible: 10,
        },
        {
          sessionId: 's2',
          sessionDate: '2026-05-08T10:00:00.000Z',
          sessionStage: 'session-2',
          topic: 'Who is a Christian',
          attended: 5,
          eligible: 10,
        },
      ],
      // 2) stage funnel rows
      [
        { stage: 'session-1', count: 3 },
        { stage: 'session-2', count: 2 },
        { stage: 'integrated', count: 1 },
      ],
      // 3) [{ staleCount, activeCount }]
      [{ staleCount: 2, activeCount: 6 }],
    );

    const { getHealthSummary } = await import('./service');
    const result = await getHealthSummary(mockDb, adminAuth, { branchId });

    expect(result.attendanceTrend).toHaveLength(2);
    expect(result.attendanceTrend[0]).toMatchObject({
      sessionId: 's1',
      attended: 8,
      eligible: 10,
      attendanceRate: 0.8,
    });
    // Funnel fills all 7 stages with 0 defaults for missing keys
    expect(result.stageFunnel).toEqual({
      enrolled: 0,
      'session-1': 3,
      'session-2': 2,
      'session-3': 0,
      'session-4': 0,
      completed: 0,
      integrated: 1,
    });
    expect(result.stale).toEqual({ count: 2, thresholdDays: 7 });
    expect(result.summary.activeEnrollments).toBe(6);
    // (0.8 + 0.5) / 2 = 0.65
    expect(result.summary.avgAttendanceRate).toBeCloseTo(0.65, 5);
  });

  it('returns null avgAttendanceRate and empty funnel buckets for an empty branch', async () => {
    setupSelectSequence(
      [],                              // no sessions
      [],                              // no enrollments
      [{ staleCount: 0, activeCount: 0 }],
    );

    const { getHealthSummary } = await import('./service');
    const result = await getHealthSummary(mockDb, adminAuth, { branchId });

    expect(result.attendanceTrend).toEqual([]);
    expect(result.summary.avgAttendanceRate).toBeNull();
    expect(result.summary.activeEnrollments).toBe(0);
    expect(result.stale).toEqual({ count: 0, thresholdDays: 7 });
    // Funnel still includes all 7 stages with 0
    expect(Object.values(result.stageFunnel).every((v) => v === 0)).toBe(true);
    expect(Object.keys(result.stageFunnel)).toHaveLength(7);
  });

  it('treats a session with zero eligible attendees as 0 attendance rate (no NaN)', async () => {
    setupSelectSequence(
      [
        {
          sessionId: 's1',
          sessionDate: '2026-05-15T10:00:00.000Z',
          sessionStage: 'session-1',
          topic: 'Foundations of Faith',
          attended: 0,
          eligible: 0,
        },
      ],
      [],
      [{ staleCount: 0, activeCount: 0 }],
    );

    const { getHealthSummary } = await import('./service');
    const result = await getHealthSummary(mockDb, adminAuth, { branchId });

    expect(result.attendanceTrend[0]?.attendanceRate).toBe(0);
    // Average of a single 0-rate session is 0, not null
    expect(result.summary.avgAttendanceRate).toBe(0);
  });

  it('refuses a leader request that targets a branch they hold nothing over', async () => {
    // BEHAVIOUR CHANGE, deliberate. This used to silently coerce the query to
    // `auth.branchId` and return that branch's figures instead. Not a leak,
    // but a lie: you asked about Chatham and were handed Bristol's numbers
    // under Chatham's name, with nothing saying so.
    //
    // Every other branch-scoped read in the codebase refuses instead —
    // `forms/service.ts` `resolveScopedBranchId` and `attendance`'s
    // `resolveBranchId` both throw — and the sweep's own acceptance check is
    // that an explicit `?branchId=` the caller cannot reach returns 403. A
    // report that quietly answers a different question than the one asked is
    // worse than one that says no.
    setupSelectSequence([], [], [{ staleCount: 0, activeCount: 0 }]);

    const { getHealthSummary } = await import('./service');
    await expect(
      getHealthSummary(mockDb, leaderAuth, { branchId: otherBranchId }),
    ).rejects.toThrow('You can only access new believers data for your branch');
  });

  it('still answers a leader who names their own branch, and one who names none', async () => {
    // Non-vacuity for the above: the refusal is about the branch asked for,
    // not about the caller.
    setupSelectSequence([], [], [{ staleCount: 0, activeCount: 0 }]);
    const { getHealthSummary } = await import('./service');
    await expect(
      getHealthSummary(mockDb, leaderAuth, { branchId: branchId }),
    ).resolves.toBeDefined();

    setupSelectSequence([], [], [{ staleCount: 0, activeCount: 0 }]);
    await expect(getHealthSummary(mockDb, leaderAuth, {})).resolves.toBeDefined();
  });

  it('allows an admin to query any branch', async () => {
    setupSelectSequence(
      [],
      [{ stage: 'session-1', count: 4 }],
      [{ staleCount: 1, activeCount: 4 }],
    );

    const { getHealthSummary } = await import('./service');
    const result = await getHealthSummary(mockDb, adminAuth, { branchId: otherBranchId });
    expect(result.summary.activeEnrollments).toBe(4);
    expect(result.stageFunnel['session-1']).toBe(4);
  });
});

// ── removeFromPipeline ────────────────────────────────────

describe('removeFromPipeline', () => {
  it('flips isActive=false, stamps reason + notes, and returns the updated row (admin)', async () => {
    setupSelectSequence(
      // Initial enrollment lookup (id, branchId, memberId, mentorId, isActive)
      [{ id: enrollmentId, branchId, memberId, mentorId: 'mentor-1', isActive: true }],
      // Post-update fan-out selects (student, actor, branch authority, notification loads).
      // Returning nothing keeps dispatch's downstream a no-op — the try/catch guards it.
      [], [], [], [],
    );
    setupUpdate([{
      id: enrollmentId,
      isActive: false,
      removalReason: 'awol',
      removalNotes: null,
    }]);

    const { removeFromPipeline } = await import('./service');
    const result = await removeFromPipeline(mockDb, adminAuth, enrollmentId, {
      reason: 'awol',
    });
    expect(result?.isActive).toBe(false);
    expect(result?.removalReason).toBe('awol');
    expect(mockDb.update).toHaveBeenCalledTimes(1);
  });

  it('returns 404 when the enrollment does not exist', async () => {
    setupSelectSequence([]);
    const { removeFromPipeline } = await import('./service');
    await expect(
      removeFromPipeline(mockDb, adminAuth, enrollmentId, { reason: 'awol' }),
    ).rejects.toThrow('Enrollment');
  });

  it('is idempotent — already-inactive enrollment returns the row without re-updating', async () => {
    setupSelectSequence(
      // Initial lookup shows the enrollment is already removed.
      [{ id: enrollmentId, branchId, memberId, mentorId: null, isActive: false }],
      // Re-fetch of the full row.
      [{ id: enrollmentId, isActive: false, removalReason: 'moved_away', removalNotes: null }],
    );

    const { removeFromPipeline } = await import('./service');
    const result = await removeFromPipeline(mockDb, adminAuth, enrollmentId, {
      reason: 'awol', // reason is ignored on the idempotent branch
    });
    expect(result?.removalReason).toBe('moved_away');
    // No update call — the row was already inactive.
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('rejects a plain member who is not a teacher / pastor / admin', async () => {
    setupSelectSequence(
      [{ id: enrollmentId, branchId, memberId, mentorId: null, isActive: true }],
      // enforceTeacherOrAbove: isNewBelieverTeacher → returns []
      [],
    );
    const { removeFromPipeline } = await import('./service');
    await expect(
      removeFromPipeline(mockDb, memberAuth, enrollmentId, { reason: 'awol' }),
    ).rejects.toThrow(/New Believers Teachers|admins/i);
  });

  it('rejects a leader from another branch (scope enforcement)', async () => {
    setupSelectSequence(
      [{ id: enrollmentId, branchId, memberId, mentorId: null, isActive: true }],
      // enforceTeacherOrAbove: leaderOtherBranch has branch:read via… nope, plain member; teacher check returns []
      [],
    );
    const { removeFromPipeline } = await import('./service');
    await expect(
      removeFromPipeline(mockDb, leaderOtherBranch, enrollmentId, { reason: 'awol' }),
    ).rejects.toThrow();
  });
});

// passthrough to prevent unused var
void teacherId;

// ── Group D: the whole module was inverted ─────────────────────────────────
//
// New believers carried BOTH halves of the bug, which is why it was held back
// from the read-widening PR and done in one piece here:
//
//   `enforceBranchScope` admitted the caller's HOME branch and nothing else,
//   with no grant awareness at all. Fourteen call sites.
//
//   The capability checks beside it were scope-less, so holding `branch:read`
//   over any branch skipped every persona narrowing in the module.
//
// Composed, a Branch Data Admin granted over Chatham read every new believer
// in BRISTOL, their home branch, and could not reach Chatham's at all.
//
// A third branch held by nobody is required: with only HOME and GRANTED the
// old code reached HOME and the new code reaches GRANTED, and a test that
// looks at one branch is green either way.

const NB_FOREIGN = '440e8400-0000-0000-0000-00000000000f';

/** Home branch `branchId`; one grant, over `otherBranchId`. */
const nbGrantElsewhere = {
  memberId: '000-nb-admin',
  email: 'nba@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch' as const, id: otherBranchId },
      branchId: otherBranchId,
    },
  ],
};

const NB_BRANCH_REFUSAL = /only access new believers data for your branch/;

describe('new believers: a grant reaches the branch it names, and only that', () => {
  it('enforceBranchScope now admits the granted branch', async () => {
    // The half that was impossible before: the grant's own branch.
    setupSelectSequence([], [], [{ staleCount: 0, activeCount: 0 }]);
    const { getHealthSummary } = await import('./service');
    await expect(
      getHealthSummary(mockDb, nbGrantElsewhere, { branchId: otherBranchId }),
    ).resolves.toBeDefined();
  });

  it('enforceBranchScope still refuses a branch nobody granted', async () => {
    setupSelectSequence([], [], [{ staleCount: 0, activeCount: 0 }]);
    const { getHealthSummary } = await import('./service');
    await expect(
      getHealthSummary(mockDb, nbGrantElsewhere, { branchId: NB_FOREIGN }),
    ).rejects.toThrow(NB_BRANCH_REFUSAL);
  });

  it('createEnrollment refuses the home branch, where the grant does not reach', async () => {
    // `enforceAdminOrPastor` is now scoped. Creating an enrolment is a write,
    // so unlike a read it must NOT fall back to "my own branch is fine".
    const { createEnrollment } = await import('./service');
    setupSelectSequence([], [], []);
    await expect(
      createEnrollment(mockDb, nbGrantElsewhere, {
        memberId,
        branchId,
        enrolledDate: '2026-01-01',
      } as never),
    ).rejects.toThrow('Only admins or pastors can perform this action');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('getEnrollment narrows by persona in the caller home branch', async () => {
    // Scope-less, the capability check short-circuited the persona test for
    // every branch, so this enrolment — not theirs, not taught or mentored by
    // them, in a branch they hold nothing over — used to open.
    const { getEnrollment } = await import('./service');
    setupSelectSequence(
      [
        {
          id: enrollmentId,
          branchId,
          memberId: '000-somebody-else',
          teacherId: null,
          mentorId: null,
        },
      ],
      [],
      [],
    );
    await expect(getEnrollment(mockDb, nbGrantElsewhere, enrollmentId)).rejects.toThrow();
  });

  it('getEnrollment opens an enrolment in the granted branch', async () => {
    // Non-vacuity for the case above: same caller, same persona, different
    // branch. Without this the test above would pass against a module that
    // refused everyone.
    const { getEnrollment } = await import('./service');
    setupSelectSequence(
      [
        {
          id: enrollmentId,
          branchId: otherBranchId,
          memberId: '000-somebody-else',
          teacherId: null,
          mentorId: null,
        },
      ],
      [],
      [],
    );
    await getEnrollment(mockDb, nbGrantElsewhere, enrollmentId).catch((e: Error) => {
      expect(e.message, 'must not fail on the branch or persona gate').not.toMatch(
        /only access new believers|can only|Forbidden/i,
      );
    });
  });

  it('listEnrollments applies persona narrowing where the grant does not reach', async () => {
    // Asserted RELATIVELY, against the same caller reading the branch their
    // grant does cover. A magic select-count threshold is not discriminating
    // here: the short-circuited path also makes two calls.
    //
    // Granted branch  → operator, no persona narrowing, fewer lookups.
    // Home branch     → no grant there, persona narrowing, extra lookups for
    //                   NB-leader and the teacher role.
    //
    // Scope-less, both took the operator path and the counts were equal.
    const { listEnrollments } = await import('./service');

    setupSelectSequence([], [], [{ value: 0 }]);
    await listEnrollments(mockDb, nbGrantElsewhere, {
      page: 1,
      limit: 20,
      branchId: otherBranchId,
    } as never);
    const asOperator = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length;

    vi.clearAllMocks();
    setupSelectSequence([], [], [{ value: 0 }]);
    await listEnrollments(mockDb, nbGrantElsewhere, { page: 1, limit: 20 } as never);
    const atHome = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length;

    expect(
      atHome,
      'the home branch has no grant over it, so persona narrowing must run there and not in the granted branch',
    ).toBeGreaterThan(asOperator);
  });
});

// ── listSessions ──────────────────────────────────────────
//
// Had no tests at all, which is how it stayed unbounded: sessions accrue per
// week and are never trimmed, so the read grew for the life of the branch.

describe('listSessions', () => {
  const PAGE_1 = { page: 1, limit: 50 };

  /** The nth select's chain, so a test can read the argument a method got. */
  function chain(i: number): Record<string, ReturnType<typeof vi.fn>> {
    const c = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
    if (!c) throw new Error(`no select at index ${i}`);
    return c as Record<string, ReturnType<typeof vi.fn>>;
  }

  it('asks for one page rather than every session ever held', async () => {
    setupSelectSequence([{ id: 'sess-1' }], [{ value: 412 }]);
    const { listSessions } = await import('./service');
    const res = await listSessions(mockDb, adminAuth, { page: 3, limit: 25 });
    expect(chain(0)['limit']!.mock.calls[0]![0]).toBe(25);
    expect(chain(0)['offset']!.mock.calls[0]![0]).toBe(50);
    expect(res.meta).toEqual({ page: 3, limit: 25, total: 412, totalPages: 17 });
  });

  /**
   * The total has to count the same set the page reads. `upcoming` is a
   * filter on the page, so a count that ignored it would report the whole
   * history as the total of an upcoming-only list.
   */
  it('counts the same filtered set the page reads, upcoming included', async () => {
    setupSelectSequence([], [{ value: 4 }]);
    const { listSessions } = await import('./service');
    const res = await listSessions(mockDb, adminAuth, { ...PAGE_1, upcoming: true });
    expect(chain(1)['where']!.mock.calls[0]![0]).toBe(chain(0)['where']!.mock.calls[0]![0]);
    expect(res.meta.total).toBe(4);
  });

  it('returns a well-formed empty page for a branch with no sessions', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listSessions } = await import('./service');
    const res = await listSessions(mockDb, adminAuth, PAGE_1);
    expect(res).toEqual({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });

  /**
   * Pins CURRENT behaviour, which is not the behaviour it should have: a
   * non-admin's `branchId` is discarded rather than refused, so asking for
   * another branch silently answers about your own. That belongs to the RBAC
   * sweep (the group that gates scope-lessly and then narrows to
   * `auth.branchId`), not to pagination, and it is recorded here so that
   * change has to be made deliberately rather than landing unnoticed.
   */
  it('discards a non-admin branchId instead of refusing it (pre-existing)', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listSessions } = await import('./service');
    await expect(
      listSessions(mockDb, leaderOtherBranch, { ...PAGE_1, branchId }),
    ).resolves.toMatchObject({ meta: { total: 0 } });
    // The caller's OWN branch was bound, not the one they asked for.
    const { boundValues } = await import('../test-helpers');
    const bound = boundValues(chain(0)['where']!.mock.calls[0]![0]);
    expect(bound).toContain(otherBranchId);
    expect(bound).not.toContain(branchId);
  });
});

// ── getSession, and the duplicate guard ───────────────────
//
// Both exist because paginating `listSessions` took away what two screens
// were relying on. `sessions/[id]` listed every session and `.find()`-ed one
// by id, and `sessions/new` listed every session to decide whether the
// stage-and-date it was about to create already existed. Neither survives a
// 50-row page, and neither had an alternative: there was no read by id, and
// `createSession` had no uniqueness check of its own.

describe('getSession', () => {
  const sessionId = '770e8400-0000-0000-0000-00000000aa01';

  it('reads a session by id rather than making the caller scan a list', async () => {
    setupSelectSequence([{ id: sessionId, branchId, sessionStage: 'stage_1' }]);
    const { getSession } = await import('./service');
    const res = await getSession(mockDb, adminAuth, sessionId);
    expect(res.id).toBe(sessionId);
  });

  it('throws NotFound for an id that does not exist', async () => {
    setupSelectSequence([]);
    const { getSession } = await import('./service');
    const { NotFoundError } = await import('@kairos/utils');
    await expect(getSession(mockDb, adminAuth, sessionId)).rejects.toBeInstanceOf(NotFoundError);
  });

  /** A session is branch data, so reading one is a branch-scoped read. */
  it('refuses a caller with no standing in the session branch', async () => {
    setupSelectSequence([{ id: sessionId, branchId, sessionStage: 'stage_1' }]);
    const { getSession } = await import('./service');
    const { ForbiddenError } = await import('@kairos/utils');
    await expect(
      getSession(mockDb, leaderOtherBranch, sessionId),
    ).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('createSession: the duplicate guard', () => {
  function insertReturns(row: unknown) {
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain([row]));
  }

  const base = {
    branchId,
    sessionStage: 'stage_1',
    sessionDate: '2026-03-01T18:00:00Z',
    location: 'Hall',
    teacherId: '000-teacher',
  };

  /**
   * The client check used to be the only one, and it read the whole session
   * list to do it. A back-dated session past the first page slipped through
   * it silently, which is why this moved to the server.
   */
  it('refuses a second session for the same stage on the same day', async () => {
    // selects: teacher-or-above gate, branch scope, then the duplicate probe.
    setupSelectSequence([{ id: 'dup-1' }]);
    const { createSession } = await import('./service');
    const { ConflictError } = await import('@kairos/utils');
    await expect(createSession(mockDb, adminAuth, base)).rejects.toBeInstanceOf(ConflictError);
  });

  it('truncates the stored timestamp to a day in SQL', async () => {
    setupSelectSequence([{ id: 'dup-1' }]);
    const { createSession } = await import('./service');
    await createSession(mockDb, adminAuth, { ...base, sessionDate: '2026-03-01T06:30:00Z' })
      .catch(() => {});
    const { boundValues, sqlChunks } = await import('../test-helpers');
    // The probe is the last select before the insert: the authority gate
    // queries first, so index 0 is not it.
    const results = (mockDb.select as ReturnType<typeof vi.fn>).mock.results;
    const probe = results[results.length - 1]?.value as
      | { where: ReturnType<typeof vi.fn> }
      | undefined;
    const condition = probe?.where.mock.calls[0]?.[0];
    // The column is day-truncated in SQL. The other half of the claim, that
    // the value compared against it is the day rather than the timestamp, is
    // asserted on `sessionDay` directly below: a value interpolated into a
    // raw `sql` template is invisible to `boundValues`, so asserting it here
    // passes whatever the code does.
    expect(sqlChunks(condition)).toContain('DATE(');
    expect(boundValues(condition)).toContain('stage_1');
  });

  it('reduces a timestamp to its day', async () => {
    const { sessionDay } = await import('./service');
    expect(sessionDay('2026-03-01T06:30:00Z')).toBe('2026-03-01');
    expect(sessionDay('2026-03-01T23:59:59Z')).toBe('2026-03-01');
  });

  it('allows the same day at a different stage', async () => {
    setupSelectSequence([]);
    insertReturns({ id: 'sess-new', ...base });
    const { createSession } = await import('./service');
    const res = await createSession(mockDb, adminAuth, { ...base, sessionStage: 'stage_2' });
    expect(res.id).toBe('sess-new');
  });
});

// ── The page ceiling ──────────────────────────────────────
//
// There is no router suite for this module, so the cap is asserted on the
// schema that enforces it. Without a max, `?limit=100000` is just accepted
// and the page is the whole table again.

describe('listSessionsQuerySchema', () => {
  it('defaults to the first page at the house size', async () => {
    const { listSessionsQuerySchema } = await import('./schemas');
    expect(listSessionsQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
  });

  it('refuses a limit above the house cap', async () => {
    const { listSessionsQuerySchema } = await import('./schemas');
    expect(listSessionsQuerySchema.safeParse({ limit: 5000 }).success).toBe(false);
  });

  it('refuses page 0, rather than quietly serving page 1', async () => {
    const { listSessionsQuerySchema } = await import('./schemas');
    expect(listSessionsQuerySchema.safeParse({ page: 0 }).success).toBe(false);
  });

  it('coerces the strings a query string actually carries', async () => {
    const { listSessionsQuerySchema } = await import('./schemas');
    expect(listSessionsQuerySchema.parse({ page: '3', limit: '25' })).toMatchObject({
      page: 3,
      limit: 25,
    });
  });
});
