import { describe, it, expect, vi, beforeEach } from 'vitest';
import { CHURCH_SCOPE, FunctionalRole } from '@kairos/types';
import { boundValues } from '../test-helpers';

// ── Flexible Drizzle mock builder ─────────────────────────
function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoUpdate', 'onConflictDoNothing',
    'update', 'set', 'delete', 'groupBy',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  // Cleared so a chain accessor indexes this test's selects rather than the
  // accumulated results of every test before it.
  (mockDb.select as ReturnType<typeof vi.fn>).mockClear();
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    return createChain(r);
  });
}

function setupInsert(result: unknown = []) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}
function setupUpdate(result: unknown = []) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

// The single certification path is shared with the manual admin override in
// members/service.ts. Mock it so these tests assert the membership module
// delegates rather than re-implementing the stamp.
const setMembershipClassCompleted = vi.fn((..._args: unknown[]) => Promise.resolve({}));
vi.mock('../members/service', () => ({
  setMembershipClassCompleted: (...args: unknown[]) => setMembershipClassCompleted(...args),
}));

import {
  createCohort,
  updateCohort,
  upsertSession,
  expressInterest,
  withdrawInterest,
  listInterest,
  admitMembers,
  saveSessionRecords,
  recordFinalTest,
  graduateMembers,
  withdrawEnrollment,
  getMyMembership,
} from './service';

// ── Fixtures ──────────────────────────────────────────────

const cohortId = '110e8400-0000-0000-0000-000000000001';
const branchId = '220e8400-0000-0000-0000-000000000002';
const memberId = '440e8400-0000-0000-0000-000000000004';
const teacherId = '550e8400-0000-0000-0000-000000000005';
const enrollmentId = '660e8400-0000-0000-0000-000000000006';
const sessionId = '770e8400-0000-0000-0000-000000000007';

const base = {
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [],
};
const adminAuth = { memberId: '000-admin', email: 'a@t.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, ...base };
const memberAuth = { memberId, email: 'm@t.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, ...base };

/**
 * A Membership Admin who is NOT a platform admin. This is the case the module
 * exists to serve: the church has people who run the membership class and
 * should not hold platform-wide authority to do it.
 */
const membershipAdminAuth = {
  memberId: '000-mem-admin',
  email: 'ma@t.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.MembershipAdmin,
      scope: CHURCH_SCOPE,
      branchId,
    },
  ],
};

/**
 * Someone named on `membershipSessions.teacherId`. Teaching a session confers
 * NO permissions — different people teach different sessions of the same
 * cohort, and admins do the marking. This auth exists to prove that.
 */
const sessionTeacherAuth = { memberId: teacherId, email: 't@t.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, ...base };

/** A branch leader with real authority, but none of it over a church-wide cohort. */
const branchLeaderAuth = {
  memberId: '000-leader',
  email: 'l@t.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.BranchAdmin,
      scope: { kind: 'branch' as const, id: branchId },
      branchId,
    },
  ],
};

const cohort = {
  id: cohortId,
  name: 'Autumn 2026',
  startDate: '2026-09-01',
  graduationDate: '2026-10-01',
  finalTestDeadline: '2026-09-28',
  status: 'active',
  enrolmentOpen: true,
  homeworkPassMark: 50,
  quizPassMark: 50,
  finalTestPassMark: 60,
  isActive: true,
  notes: null,
};

const enrollment = {
  id: enrollmentId,
  cohortId,
  memberId,
  branchId,
  status: 'enrolled',
  finalTestPassed: true,
  finalTestTakenAt: new Date('2026-09-20T10:00:00Z'),
  inductionAttended: true,
  notes: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  setupInsert([]);
  setupUpdate([]);
});

// ── Authority: cohorts are church-wide, so church-scoped ──
//
// The point of the `church` scope is that a Membership Admin who is NOT a
// platform admin can run the class, and that no amount of branch authority
// substitutes for it.

describe('membership authority', () => {
  it('refuses cohort creation to a plain member', async () => {
    await expect(
      createCohort(mockDb, memberAuth, { name: 'X', startDate: '2026-01-01' }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('refuses cohort creation to a branch admin — a branch cannot contain a church', async () => {
    await expect(
      createCohort(mockDb, branchLeaderAuth, { name: 'X', startDate: '2026-01-01' }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('refuses cohort updates to a plain member', async () => {
    await expect(updateCohort(mockDb, memberAuth, cohortId, { name: 'Y' })).rejects.toThrow(
      /membership admins/i,
    );
  });

  it('refuses session scheduling to a plain member', async () => {
    await expect(
      upsertSession(mockDb, memberAuth, cohortId, { sessionNumber: 1, title: 'Week 1' }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('lets a Membership Admin who is not a platform admin create a cohort', async () => {
    setupSelectSequence([]); // assertNameFree finds no clash
    setupInsert([{ id: cohortId, name: 'Autumn 2026' }]);
    const created = await createCohort(mockDb, membershipAdminAuth, {
      name: 'Autumn 2026',
      startDate: '2026-09-01',
    });
    expect(created).toMatchObject({ id: cohortId });
  });

  it('still lets a platform admin through, as the break-glass path', async () => {
    setupSelectSequence([]);
    setupInsert([{ id: cohortId, name: 'Autumn 2026' }]);
    const created = await createCohort(mockDb, adminAuth, {
      name: 'Autumn 2026',
      startDate: '2026-09-01',
    });
    expect(created).toMatchObject({ id: cohortId });
  });

  it('rejects a duplicate cohort name', async () => {
    setupSelectSequence([{ id: 'other' }]);
    await expect(
      createCohort(mockDb, membershipAdminAuth, { name: 'Autumn 2026', startDate: '2026-09-01' }),
    ).rejects.toThrow(/already exists/i);
  });
});

// ── Marking is an admin action, not a teacher's ───────────
//
// It used to be delegated to a `membership_cohort_teachers` row. It is not
// any more: teaching is per session, varies within a cohort, and confers
// nothing.

describe('marking authority', () => {
  it('lets a membership admin save the register', async () => {
    setupSelectSequence(
      [{ id: sessionId, cohortId }],        // requireSession
      [cohort],                             // requireCohort
      [{ id: enrollmentId }],               // enrolments belong to cohort
      [],                                   // existing records
    );
    setupInsert([{ sessionId, enrollmentId, attended: true }]);

    const res = await saveSessionRecords(mockDb, membershipAdminAuth, sessionId, {
      records: [{ enrollmentId, attended: true, homeworkScore: 70, quizScore: 80 }],
    });
    expect(res.saved).toBe(1);
  });

  it('refuses the register to the session teacher — teaching is not marking', async () => {
    setupSelectSequence([{ id: sessionId, cohortId }]);
    await expect(
      saveSessionRecords(mockDb, sessionTeacherAuth, sessionId, {
        records: [{ enrollmentId, attended: true }],
      }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('refuses the register to a plain member', async () => {
    setupSelectSequence([{ id: sessionId, cohortId }]);
    await expect(
      saveSessionRecords(mockDb, memberAuth, sessionId, {
        records: [{ enrollmentId, attended: true }],
      }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('rejects enrolments that belong to a different cohort', async () => {
    setupSelectSequence(
      [{ id: sessionId, cohortId }],
      [cohort],
      [], // no matching enrolments in this cohort
    );
    await expect(
      saveSessionRecords(mockDb, membershipAdminAuth, sessionId, {
        records: [{ enrollmentId, attended: true }],
      }),
    ).rejects.toThrow(/do not belong to this cohort/i);
  });
});

// ── Marks are graded against the cohort's pass marks ──────

describe('grading', () => {
  it("derives pass flags from the cohort's own pass marks", async () => {
    setupSelectSequence(
      [{ id: sessionId, cohortId }],
      [{ ...cohort, homeworkPassMark: 75, quizPassMark: 40 }],
      [{ id: enrollmentId }],
      [],
    );
    const insertSpy = vi.fn(() => createChain([{ sessionId, enrollmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await saveSessionRecords(mockDb, membershipAdminAuth, sessionId, {
      records: [{ enrollmentId, homeworkScore: 70, quizScore: 45 }],
    });

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['values']!.mock.calls[0]![0] as Record<string, unknown>;
    // 70 < 75 fails homework; 45 >= 40 passes the quiz.
    expect(written['homeworkPassed']).toBe(false);
    expect(written['quizPassed']).toBe(true);
  });

  it('marks the final test against the cohort pass mark', async () => {
    setupSelectSequence([enrollment], [cohort]);
    const updateSpy = vi.fn(() => createChain([{ id: enrollmentId }]));
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(updateSpy);

    await recordFinalTest(mockDb, membershipAdminAuth, { enrollmentId, score: 59 });

    const chain = updateSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
    // Cohort pass mark is 60, so 59 fails.
    expect(written['finalTestPassed']).toBe(false);
    expect(written['finalTestScore']).toBe(59);
  });
});

// ── The interest pool ─────────────────────────────────────
//
// Enrolment is not self-service. Expressing interest is the caller's own
// action and needs no capability; getting into a cohort is the admin's.

describe('expressing interest', () => {
  it('needs no capability — a plain member may join the pool', async () => {
    setupSelectSequence(
      [{ homeBranchId: branchId, completed: false }], // the caller
      [],                                             // no open enrolment
      [],                                             // not already waiting
    );
    setupInsert([{ id: 'interest-1', status: 'waiting' }]);

    const created = await expressInterest(mockDb, memberAuth);
    expect(created).toMatchObject({ status: 'waiting' });
  });

  it('stores the class-day preference, start date and other-church answer', async () => {
    setupSelectSequence(
      [{ homeBranchId: branchId, completed: false }],
      [],
      [],
    );
    setupInsert([{ id: 'interest-1', status: 'waiting' }]);

    await expressInterest(mockDb, memberAuth, {
      preferredClassDay: 'saturday',
      startedAttendingOn: '2026-03-01',
      attendsAnotherChurch: false,
    });

    const chain = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    expect(chain.values.mock.calls[0]![0]).toMatchObject({
      preferredClassDay: 'saturday',
      startedAttendingOn: '2026-03-01',
      attendsAnotherChurch: false,
    });
  });

  it('still joins the pool when the caller answers nothing', async () => {
    // The mobile build already in TestFlight sends no body at all. Losing a
    // place on the waiting list over unanswered optional questions would be
    // the wrong trade, so this has to keep working.
    setupSelectSequence(
      [{ homeBranchId: branchId, completed: false }],
      [],
      [],
    );
    setupInsert([{ id: 'interest-1', status: 'waiting' }]);

    const created = await expressInterest(mockDb, memberAuth);
    expect(created).toMatchObject({ status: 'waiting' });

    const chain = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    const values = chain.values.mock.calls[0]![0];
    expect(values.preferredClassDay).toBeUndefined();
    expect(values.startedAttendingOn).toBeUndefined();
    expect(values.attendsAnotherChurch).toBeUndefined();
  });

  it('refuses when the caller has already completed the class', async () => {
    setupSelectSequence([{ homeBranchId: branchId, completed: true }]);
    await expect(expressInterest(mockDb, memberAuth)).rejects.toThrow(/already completed/i);
  });

  it('refuses a Member the backfill recorded without a date', async () => {
    // The regression the flag exists to prevent: before migration 0073 this
    // caller's only signal was a null timestamp, so the pool would have
    // invited them to sit a class they had already sat.
    setupSelectSequence([{ homeBranchId: branchId, completed: true, completedAt: null }]);
    await expect(expressInterest(mockDb, memberAuth)).rejects.toThrow(/already completed/i);
  });

  it('refuses when the caller is already enrolled in a cohort', async () => {
    setupSelectSequence(
      [{ homeBranchId: branchId, completed: false }],
      [{ id: enrollmentId }],
    );
    await expect(expressInterest(mockDb, memberAuth)).rejects.toThrow(/already enrolled/i);
  });

  it('refuses a second live entry for the same member', async () => {
    setupSelectSequence(
      [{ homeBranchId: branchId, completed: false }],
      [],
      [{ id: 'interest-1' }], // already waiting
    );
    await expect(expressInterest(mockDb, memberAuth)).rejects.toThrow(/already on the/i);
  });

  it('stamps the home branch and an expiry so the entry can lapse', async () => {
    setupSelectSequence([{ homeBranchId: branchId, completed: false }], [], []);
    const insertSpy = vi.fn(() => createChain([{ id: 'interest-1' }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await expressInterest(mockDb, memberAuth);

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['values']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written).toMatchObject({ memberId, branchId, status: 'waiting' });
    // An entry with no expiry would sit in the pool for ever, which is exactly
    // what the two-stage model exists to prevent.
    expect(written['expiresAt']).toBeDefined();
  });

  it('settles expired entries before reading whether one is live', async () => {
    setupSelectSequence([{ homeBranchId: branchId, completed: false }], [], []);
    setupInsert([{ id: 'interest-1' }]);

    await expressInterest(mockDb, memberAuth);

    // Without the sweep, a long-expired 'waiting' row would trip the
    // one-live-entry check and lock the member out of re-joining for ever.
    expect(mockDb.update).toHaveBeenCalled();
  });

  it('lets a member take themselves back out', async () => {
    setupUpdate([{ id: 'interest-1', status: 'withdrawn' }]);
    const res = await withdrawInterest(mockDb, memberAuth);
    expect(res).toMatchObject({ status: 'withdrawn' });
  });

  it('404s when withdrawing without a live entry', async () => {
    setupUpdate([]);
    await expect(withdrawInterest(mockDb, memberAuth)).rejects.toThrow(/not on the/i);
  });
});

describe('reading the pool', () => {
  it('is membership-admin only', async () => {
    await expect(listInterest(mockDb, memberAuth, {})).rejects.toThrow(/membership admins/i);
  });

  it('is closed to a branch admin', async () => {
    await expect(listInterest(mockDb, branchLeaderAuth, {})).rejects.toThrow(
      /membership admins/i,
    );
  });

  it('carries the wait length and recent attendance so admission is an informed call', async () => {
    setupSelectSequence(
      [
        {
          interest: { id: 'interest-1', memberId, status: 'waiting' },
          memberFirstName: 'Ada',
          memberLastName: 'Bell',
          memberEmail: null,
          memberPhone: null,
          branchName: 'Main',
          waitingDays: 42,
          recentAttendanceCount: 0,
        },
      ],
      [{ value: 1 }],
    );

    const res = await listInterest(mockDb, membershipAdminAuth, {});
    expect(res.interest[0]).toMatchObject({
      memberFirstName: 'Ada',
      waitingDays: 42,
      recentAttendanceCount: 0,
    });
  });
});

// ── Admission ─────────────────────────────────────────────

describe('admission', () => {
  it('is membership-admin only', async () => {
    await expect(
      admitMembers(mockDb, memberAuth, cohortId, { memberIds: [memberId] }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('refuses when the cohort is closed to admissions', async () => {
    setupSelectSequence([{ ...cohort, enrolmentOpen: false }]);
    await expect(
      admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] }),
    ).rejects.toThrow(/not accepting admissions/i);
  });

  it('refuses when a selected member is enrolled in another cohort', async () => {
    setupSelectSequence(
      [cohort],
      [{ id: memberId, homeBranchId: branchId, completed: false }],
      [{ memberId }], // open elsewhere
    );
    await expect(
      admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] }),
    ).rejects.toThrow(/already enrolled in another/i);
  });

  it('flags an enrolment that came through the pool', async () => {
    setupSelectSequence(
      [cohort],
      [{ id: memberId, homeBranchId: branchId, completed: false }],
      [],           // none enrolled elsewhere
      [{ memberId }], // waiting in the pool
    );
    const insertSpy = vi.fn(() => createChain([{ id: enrollmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] });

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const rows = chain['values']!.mock.calls[0]![0] as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({ branchId, memberId, fromPool: true });
  });

  it('admits someone with no pool entry — the paper-signup case — and says so', async () => {
    setupSelectSequence(
      [cohort],
      [{ id: memberId, homeBranchId: branchId, completed: false }],
      [],
      [], // nobody waiting
    );
    const insertSpy = vi.fn(() => createChain([{ id: enrollmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] });

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const rows = chain['values']!.mock.calls[0]![0] as Record<string, unknown>[];
    expect(rows[0]).toMatchObject({ fromPool: false });
  });

  it('closes the pool entry so nobody sits in the pool and a cohort at once', async () => {
    setupSelectSequence(
      [cohort],
      [{ id: memberId, homeBranchId: branchId, completed: false }],
      [],
      [{ memberId }],
    );
    setupInsert([{ id: enrollmentId }]);
    const updateSpy = vi.fn(() => createChain([]));
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(updateSpy);

    await admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] });

    // Two updates: the lapse sweep, then the admission close.
    const closing = updateSpy.mock.results.at(-1)!.value as Record<
      string,
      ReturnType<typeof vi.fn>
    >;
    const written = closing['set']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written).toMatchObject({ status: 'admitted', admittedCohortId: cohortId });
  });

  it('refuses someone who has already completed the class', async () => {
    setupSelectSequence(
      [cohort],
      [{ id: memberId, homeBranchId: branchId, completed: true }],
    );
    await expect(
      admitMembers(mockDb, membershipAdminAuth, cohortId, { memberIds: [memberId] }),
    ).rejects.toThrow(/already completed/i);
  });
});

// ── Graduation gate ───────────────────────────────────────

describe('graduation', () => {
  const fullRecords = [1, 2, 3, 4].map((n) => ({
    sessionNumber: n,
    attended: true,
    homeworkPassed: true,
    quizPassed: true,
  }));

  it('is membership-admin only', async () => {
    await expect(
      graduateMembers(mockDb, sessionTeacherAuth, cohortId, { enrollmentIds: [enrollmentId] }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('graduates an eligible member and delegates the stamp to members/service', async () => {
    setupSelectSequence(
      [cohort],            // requireCohort
      [enrollment],        // requireEnrollment (loop)
      [enrollment],        // readinessFor -> requireEnrollment
      [cohort],            // readinessFor -> requireCohort
      [{ value: 4 }],      // session count
      fullRecords,         // records
    );
    const res = await graduateMembers(mockDb, adminAuth, cohortId, {
      enrollmentIds: [enrollmentId],
    });

    expect(res.graduated).toBe(1);
    expect(res.blocked).toEqual([]);
    // Certification goes through the one shared path, not a second stamp here.
    expect(setMembershipClassCompleted).toHaveBeenCalledTimes(1);
  });

  it('blocks a member who has not attended the induction, and does not stamp them', async () => {
    setupSelectSequence(
      [cohort],
      [{ ...enrollment, inductionAttended: false }],
      [{ ...enrollment, inductionAttended: false }],
      [cohort],
      [{ value: 4 }],
      fullRecords,
    );
    const res = await graduateMembers(mockDb, adminAuth, cohortId, {
      enrollmentIds: [enrollmentId],
    });

    expect(res.graduated).toBe(0);
    expect(res.blocked[0]?.outstanding).toContain('Has not attended the induction ceremony');
    expect(setMembershipClassCompleted).not.toHaveBeenCalled();
  });

  it('override bypasses the gate and still certifies', async () => {
    setupSelectSequence([cohort], [{ ...enrollment, inductionAttended: false }]);
    const res = await graduateMembers(mockDb, adminAuth, cohortId, {
      enrollmentIds: [enrollmentId],
      override: true,
      overrideReason: 'Attended the ceremony at another branch',
    });

    expect(res.graduated).toBe(1);
    expect(setMembershipClassCompleted).toHaveBeenCalledTimes(1);
  });

  it('records the override reason on the enrolment for the audit trail', async () => {
    setupSelectSequence([cohort], [{ ...enrollment, inductionAttended: false }]);
    const updateSpy = vi.fn(() => createChain([]));
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(updateSpy);

    await graduateMembers(mockDb, adminAuth, cohortId, {
      enrollmentIds: [enrollmentId],
      override: true,
      overrideReason: 'Ceremony attended elsewhere',
    });

    const chain = updateSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(String(written['notes'])).toMatch(/Ceremony attended elsewhere/);
  });

  it('rejects an enrolment belonging to a different cohort', async () => {
    setupSelectSequence([cohort], [{ ...enrollment, cohortId: 'someone-else' }]);
    await expect(
      graduateMembers(mockDb, adminAuth, cohortId, { enrollmentIds: [enrollmentId] }),
    ).rejects.toThrow(/does not belong to this cohort/i);
  });
});

// ── Withdrawal ────────────────────────────────────────────

describe('withdrawal', () => {
  it('lets a member withdraw themselves', async () => {
    setupSelectSequence([enrollment]);
    setupUpdate([{ id: enrollmentId, status: 'withdrawn' }]);
    const res = await withdrawEnrollment(mockDb, memberAuth, enrollmentId, {
      reason: 'withdrew',
    });
    expect(res).toMatchObject({ status: 'withdrawn' });
  });

  it('refuses a third party who is not a membership admin', async () => {
    setupSelectSequence([enrollment]);
    await expect(
      withdrawEnrollment(mockDb, sessionTeacherAuth, enrollmentId, { reason: 'withdrew' }),
    ).rejects.toThrow(/membership admins/i);
  });

  it('maps deferred_to_next onto the deferred status rather than withdrawn', async () => {
    setupSelectSequence([enrollment]);
    const updateSpy = vi.fn(() => createChain([{ id: enrollmentId }]));
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(updateSpy);

    await withdrawEnrollment(mockDb, memberAuth, enrollmentId, {
      reason: 'deferred_to_next',
    });

    const chain = updateSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['set']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written['status']).toBe('deferred');
  });

  it('refuses to withdraw someone already graduated', async () => {
    setupSelectSequence([{ ...enrollment, status: 'graduated' }]);
    await expect(
      withdrawEnrollment(mockDb, memberAuth, enrollmentId, { reason: 'withdrew' }),
    ).rejects.toThrow(/cannot be withdrawn/i);
  });
});

// ── What the member themselves is shown ───────────────────
//
// These exist because of a bug that ran from September to December 2026.
// `getMyMembership` selected the caller's most recent enrolment of ANY
// status and returned it in `enrollment`; both clients render that field as
// the class you are in. A member an admin had removed from a cohort went on
// seeing "Your progress in Flames of Revival — In progress", with the five
// unmet requirements listed underneath, on every visit to the page. The
// admin's own screens were correct throughout, so nothing looked wrong from
// the inside and only the member could see it.
//
// `withdrawEnrollment` had four tests at the time. All four asserted on the
// row it wrote, which was always correct. None asked what the member saw
// next, because that question spans two functions and belonged to neither
// test. It belongs here.

describe("the caller's own view", () => {
  /** enrolment, interest, member — the three reads before the branch. */
  const meSequence = (enrol: unknown, interest: unknown[] = []) =>
    setupSelectSequence([enrol], interest, [{ completedAt: null }], [{ name: 'Autumn 2026' }]);

  it('does NOT report a withdrawn enrolment as the class the member is in', async () => {
    meSequence({
      ...enrollment,
      status: 'withdrawn',
      withdrawnReason: 'stopped_attending',
      updatedAt: new Date('2026-12-01T09:00:00Z'),
    });

    const res = await getMyMembership(mockDb, memberAuth);

    // The regression, stated the way the member experiences it.
    expect(res.enrollment).toBeNull();
    expect(res.readiness).toBeNull();
  });

  it('reports the withdrawn enrolment separately, so the ending can be said out loud', async () => {
    meSequence({
      ...enrollment,
      status: 'withdrawn',
      withdrawnReason: 'stopped_attending',
      updatedAt: new Date('2026-12-01T09:00:00Z'),
    });

    const res = await getMyMembership(mockDb, memberAuth);

    expect(res.endedEnrollment).toMatchObject({
      cohortId,
      cohortName: 'Autumn 2026',
      status: 'withdrawn',
      withdrawnReason: 'stopped_attending',
    });
    // No readiness on an ended enrolment: outstanding requirements rendered
    // under a class you are no longer in read as homework you still owe.
    expect(res).not.toHaveProperty('endedEnrollment.readiness');
  });

  it('treats a deferred enrolment the same way — it is not a class you are in either', async () => {
    meSequence({
      ...enrollment,
      status: 'deferred',
      withdrawnReason: 'deferred_to_next',
      updatedAt: new Date('2026-12-01T09:00:00Z'),
    });

    const res = await getMyMembership(mockDb, memberAuth);

    expect(res.enrollment).toBeNull();
    expect(res.endedEnrollment).toMatchObject({ status: 'deferred' });
  });

  it('still reports a live enrolment as live', async () => {
    setupSelectSequence(
      [enrollment],                                   // the enrolment
      [],                                             // no pool entry
      [{ completedAt: null }],                        // not yet confirmed
      [enrollment],                                   // requireEnrollment
      [{ cohortName: 'Autumn 2026' }],                // the joined row
      [enrollment],                                   // requireEnrollment again
      [cohort],                                       // requireCohort
      [{ value: 4 }],                                 // session count
      [],                                             // session records
    );

    const res = await getMyMembership(mockDb, memberAuth);

    expect(res.endedEnrollment).toBeNull();
    expect(res.enrollment).toMatchObject({ id: enrollmentId, status: 'enrolled' });
  });

  it('reports neither when the member has never enrolled', async () => {
    setupSelectSequence([], [], [{ completedAt: null }]);

    const res = await getMyMembership(mockDb, memberAuth);

    expect(res.enrollment).toBeNull();
    expect(res.endedEnrollment).toBeNull();
  });
});

// ── The cohort list is admin-only, at the API ──────────────
//
// Both clients already gated this query on membership:admin, but the endpoint
// did not: the signature took `_auth` and never looked at it, so the cohort
// list with its enrolment and graduation counts was readable by any signed-in
// member straight from the API. That is not something the UI could fix.

describe('listCohorts access', () => {
  it('refuses a plain member', async () => {
    const { listCohorts } = await import('./service');
    await expect(
      listCohorts(mockDb, memberAuth, {}),
    ).rejects.toThrow(/membership admin/i);
  });

  it('refuses a branch leader, who is not a membership admin', async () => {
    // Membership cohorts are church-wide, so branch authority does not reach
    // them. This is the reach-vs-domain rule, not an oversight.
    const { listCohorts } = await import('./service');
    await expect(
      listCohorts(mockDb, branchLeaderAuth, {}),
    ).rejects.toThrow(/membership admin/i);
  });

  it('allows a membership admin', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listCohorts } = await import('./service');
    const result = await listCohorts(mockDb, membershipAdminAuth, {});
    expect(result).toBeDefined();
  });

  it('allows a system admin', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const { listCohorts } = await import('./service');
    const result = await listCohorts(mockDb, adminAuth, {});
    expect(result).toBeDefined();
  });
});

// ── getBranchMembershipView: who may open it at all ────────────────────────
//
// This surface had no tests, which is how it nearly widened by accident. It
// decides who may read it from `resolveLeaderScopeMemberIds`: a non-empty
// answer is taken as "this caller leads people". When that function was
// narrowed so a caller with no grants gets `[themselves]` rather than
// branch-wide, "non-empty" stopped meaning "leads people" and the 403 below
// would have stopped firing for every member in the church.
//
// The fix is a group-capability check at the call site. These tests are what
// hold it in place, so they assert the GATE, not the rows.

describe('getBranchMembershipView: a plain member cannot open the champion view', () => {
  it('refuses a member with no grants at all', async () => {
    setupSelectSequence([]);
    const { getBranchMembershipView } = await import('./service');
    await expect(getBranchMembershipView(mockDb, memberAuth)).rejects.toThrow(
      /not a Membership Champion of any branch, and you lead no group/i,
    );
  });

  it('refuses a church-scoped grant that is not membership authority', async () => {
    // Church-wide reach over one subject is not reach over another. A
    // Safeguarding Head carries no branch read and no group capability, so on
    // this surface they stand where any other member stands.
    setupSelectSequence([]);
    const safeguardingHeadAuth = {
      memberId: '000-sg-head',
      email: 'sg@t.com',
      systemRole: 'member' as const,
      branchId,
      homeBranchId: branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [
        { role: FunctionalRole.SafeguardingHead, scope: CHURCH_SCOPE, branchId },
      ],
    };
    const { getBranchMembershipView } = await import('./service');
    await expect(getBranchMembershipView(mockDb, safeguardingHeadAuth)).rejects.toThrow(
      /not a Membership Champion of any branch, and you lead no group/i,
    );
  });

  it('still lets a membership admin through', async () => {
    // Non-vacuity: the gate above refuses two callers, so this proves it is a
    // gate and not a blanket throw.
    setupSelectSequence([], [{ value: 0 }], [], [{ value: 0 }]);
    const { getBranchMembershipView } = await import('./service');
    await expect(getBranchMembershipView(mockDb, membershipAdminAuth)).resolves.toBeDefined();
  });
});

describe('getBranchMembershipView: both lists page', () => {
  const PAGE_1 = { waitlistPage: 1, enrolledPage: 1, limit: 50 };
  const waiting = {
    id: 'mi-1',
    memberId: 'm-1',
    memberFirstName: 'Ada',
    memberLastName: 'Obi',
    branchId,
    branchName: 'Peckham',
    expressedAt: new Date(),
    expiresAt: new Date(),
    waitingDays: 12,
  };

  /** The nth select's chain, so a test can read the argument a method got. */
  function chain(i: number): Record<string, ReturnType<typeof vi.fn>> {
    const c = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
    if (!c) throw new Error(`no select at index ${i}`);
    return c as Record<string, ReturnType<typeof vi.fn>>;
  }

  /**
   * Two unbounded cumulative lists on one screen, and both clients render
   * `({waitlist.length})` as the heading. Paged, that heading would count
   * the rows loaded rather than the people waiting, so each list carries its
   * own total.
   */
  it('pages each list independently and reports each real total', async () => {
    setupSelectSequence(
      [waiting], // the waitlist page
      [{ value: 214 }], // people waiting
      [], // the enrolled page
      [{ value: 97 }], // people enrolled
    );
    const { getBranchMembershipView } = await import('./service');
    const result = await getBranchMembershipView(mockDb, membershipAdminAuth, PAGE_1);
    expect(result.waitlist.data).toHaveLength(1);
    expect(result.waitlist.meta).toEqual({ page: 1, limit: 50, total: 214, totalPages: 5 });
    expect(result.enrolled.data).toEqual([]);
    expect(result.enrolled.meta).toEqual({ page: 1, limit: 50, total: 97, totalPages: 2 });
  });

  it('moves one list without moving the other', async () => {
    setupSelectSequence([], [{ value: 214 }], [], [{ value: 97 }]);
    const { getBranchMembershipView } = await import('./service');
    await getBranchMembershipView(mockDb, membershipAdminAuth, {
      waitlistPage: 3,
      enrolledPage: 1,
      limit: 20,
    });
    expect(chain(0)['limit']!.mock.calls[0]![0]).toBe(20);
    expect(chain(0)['offset']!.mock.calls[0]![0]).toBe(40);
    expect(chain(2)['offset']!.mock.calls[0]![0]).toBe(0);
  });

  it('counts the whole list, not the page, so neither count takes a window', async () => {
    setupSelectSequence([], [{ value: 214 }], [], [{ value: 97 }]);
    const { getBranchMembershipView } = await import('./service');
    await getBranchMembershipView(mockDb, membershipAdminAuth, PAGE_1);
    expect(chain(1)['limit']).not.toHaveBeenCalled();
    expect(chain(3)['limit']).not.toHaveBeenCalled();
  });
});

// ── Group D: a membership grant reaches the branches it names ──────────────
//
// Both sites shared the inverted pair. `listEnrollments` gated on a
// scope-less `branch:write` and then narrowed the roster to `auth.branchId`,
// so a leader granted over Chatham was shown BRISTOL's enrolments and never
// Chatham's. `getEnrollmentDetail` went further and hard-coded the home-branch
// coupling into the condition itself.

const MD_HOME = '220e8400-0000-0000-0000-0000000000e1';
const MD_GRANTED = '220e8400-0000-0000-0000-0000000000e2';

const mdLeaderElsewhere = {
  memberId: '000-md-leader',
  email: 'mdl@t.com',
  systemRole: 'member' as const,
  branchId: MD_HOME,
  homeBranchId: MD_HOME,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch' as const, id: MD_GRANTED },
      branchId: MD_GRANTED,
    },
  ],
};

function mdBoundValues(selectIndex = 0): unknown[] {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[selectIndex]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return boundValues(chain?.where.mock.calls[0]?.[0]);
}

/**
 * Did this call get past the branch gate? Both functions do more work after
 * the gate than a partial-mock DB can satisfy, and that work is not what is
 * under test: `getEnrollmentDetail` calls `requireEnrollment` a second time
 * through `readinessFor`. So assert on the GATE's own message, which is the
 * only thing these sites changed.
 */
async function refusedByBranchGate(run: () => Promise<unknown>, message: RegExp): Promise<boolean> {
  try {
    await run();
    return false;
  } catch (e) {
    return message.test((e as Error).message);
  }
}

describe('listEnrollments: the roster narrows to the granted branch', () => {
  const cohortId = '660e8400-0000-0000-0000-0000000000e9';

  it('binds the granted branch, not the home branch', async () => {
    // select 1 is requireCohort, select 2 is the roster.
    setupSelectSequence([{ id: cohortId, name: 'Autumn' }], [], [{ value: 0 }]);
    const { listEnrollments } = await import('./service');
    await listEnrollments(mockDb, mdLeaderElsewhere, cohortId, {}).catch(
      () => {},
    );
    const bound = mdBoundValues(1);
    expect(bound).toContain(MD_GRANTED);
    expect(bound, 'the home branch has no grant over it').not.toContain(MD_HOME);
  });

  it('refuses a caller with no grants at all', async () => {
    setupSelectSequence([{ id: cohortId, name: 'Autumn' }], [], [{ value: 0 }]);
    const { listEnrollments } = await import('./service');
    expect(
      await refusedByBranchGate(
        () => listEnrollments(mockDb, memberAuth, cohortId, {}),
        /You do not have access to this cohort roster/,
      ),
    ).toBe(true);
  });
});

describe('getEnrollmentDetail: checked against the enrolment, not the caller home', () => {
  const enrollmentId = '550e8400-0000-0000-0000-0000000000ea';
  const DENIED = /You do not have access to this enrolment/;

  function enrolmentIn(branch: string, memberId = '000-somebody-else') {
    return {
      id: enrollmentId,
      memberId,
      branchId: branch,
      cohortId: '660e8400-0000-0000-0000-0000000000e9',
      inductionAttended: false,
    };
  }

  it('opens an enrolment in the branch the grant names', async () => {
    setupSelectSequence([enrolmentIn(MD_GRANTED)]);
    const { getEnrollmentDetail } = await import('./service');
    expect(
      await refusedByBranchGate(
        () => getEnrollmentDetail(mockDb, mdLeaderElsewhere, enrollmentId),
        DENIED,
      ),
    ).toBe(false);
  });

  it('refuses an enrolment in the caller home branch, where they hold nothing', async () => {
    // The case the old code ALLOWED. With the one above, the pair is the
    // inversion being corrected rather than a stricter rule: the previous
    // version allowed this and refused that.
    setupSelectSequence([enrolmentIn(MD_HOME)]);
    const { getEnrollmentDetail } = await import('./service');
    expect(
      await refusedByBranchGate(
        () => getEnrollmentDetail(mockDb, mdLeaderElsewhere, enrollmentId),
        DENIED,
      ),
    ).toBe(true);
  });

  it('still lets the subject read their own enrolment, grant or no grant', async () => {
    // The one path that must never narrow: reading your own progress needs no
    // branch authority anywhere.
    setupSelectSequence([enrolmentIn(MD_HOME, memberAuth.memberId)]);
    const { getEnrollmentDetail } = await import('./service');
    expect(
      await refusedByBranchGate(() => getEnrollmentDetail(mockDb, memberAuth, enrollmentId), DENIED),
    ).toBe(false);
  });
});
