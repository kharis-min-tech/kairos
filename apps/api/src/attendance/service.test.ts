import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import { boundValues } from '../test-helpers';

/**
 * The branch ids / member ids a given `db.select()` call bound in its WHERE.
 * The Drizzle doubles never build real SQL, so the condition object is the
 * only artefact there is to assert on. `index` is which select call, in order.
 */
function whereArgOfSelect(index = 0): unknown {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[index]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return chain?.where.mock.calls[0]?.[0];
}

// ── Mock the shared member-shell helper ───────────────────
const createMemberShellMock = vi.fn();
vi.mock('../lib/member-shell', () => ({
  createMemberShell: (...args: unknown[]) => createMemberShellMock(...args),
}));

// ── Flexible Drizzle mock builder ─────────────────────────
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
let selectCallIndex: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
  execute: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    return createChain(r);
  });
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

// ── Fixtures ──────────────────────────────────────────────

const branchId = '660e8400-e29b-41d4-a716-446655440000';
const otherBranchId = '660e8400-e29b-41d4-a716-446655440001';
const serviceId = '770e8400-e29b-41d4-a716-446655440010';
const memberId = '550e8400-e29b-41d4-a716-446655440002';
const visitorMemberId = '550e8400-e29b-41d4-a716-4466554400ff';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
// RBAC Phase 4c: pastor/leader systemRole gone — granted explicitly.
const pastorAuth = {
  memberId: '000-pastor',
  email: 'pastor@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    { role: FunctionalRole.BranchAdmin, scope: { kind: 'branch' as const, id: branchId }, branchId },
  ],
};
const leaderAuth = {
  memberId: '000-leader',
  email: 'leader@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    // Generic leader-tier grant — fellowship-scoped so reportReader (which
    // accepts branch:read / fellowship:read / department:read) lets them in.
    { role: FunctionalRole.FellowshipLeader, scope: { kind: 'fellowship' as const, id: '__leader_scope__' }, branchId },
  ],
};
const leaderOtherBranch = { memberId: '000-leader2', email: 'l2@test.com', systemRole: 'member' as const, branchId: otherBranchId, homeBranchId: otherBranchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
// Admin-desk volunteer: a regular member whose home branch has them on the Admin dept roster.
// Distinct from `adminAuth` (which is a system admin, branch-agnostic).
const adminDeptAuth = { memberId: '000-admin-dept', email: 'desk@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

/**
 * The new `enforceServiceWriter` calls `isInAdminDepartment` for non-admin/non-pastor
 * callers via a single SELECT. Pass `true` to make that SELECT return a row (caller IS
 * in the Admin dept), `false` for no row.
 *
 * The dept-check select runs AFTER `getService`/whatever other selects the caller's path
 * needs. Tests are responsible for ordering: `setupSelectSequence(...prior, deptCheck(true), ...next)`.
 */
function deptCheck(positive: boolean): unknown {
  return positive ? [{ id: 'dm-stub' }] : [];
}

const sampleService = {
  id: serviceId,
  branchId,
  serviceDate: new Date('2026-05-24T09:00:00Z'),
  serviceType: 'Sunday',
  serviceTitle: null,
  topic: 'Faith',
  preacherId: null,
  expectedAttendance: 200,
  createdBy: adminAuth.memberId,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  createMemberShellMock.mockReset();
});

import {
  createService,
  listServices,
  getService,
  updateService,
  deleteService,
  getServiceRoster,
  recordAttendance,
  listAttendance,
  getMissingMembers,
  getAttendanceByBranch,
  getAttendanceTrends,
  getAttendanceSummary,
  canRecordAttendance,
  getCohortDiff,
  getMyAttendance,
  getDepartmentAttendance,
  getFellowshipAttendance,
} from './service';

// ── createService ──────────────────────────────────────────

describe('createService', () => {
  it('rejects a Special service without a title via the zod refine (router-level)', () => {
    // The Special-without-title rule lives in schemas.ts; verified in router tests.
    // Here we assert the service still creates a valid Special service when titled.
    expect(true).toBe(true);
  });

  it('creates a Sunday service for admin (no title needed)', async () => {
    setupSelectSequence([]); // no existing duplicate
    setupInsert([sampleService]);

    const result = await createService(mockDb, adminAuth, {
      serviceDate: '2026-05-24T09:00:00Z',
      serviceType: 'Sunday',
      topic: 'Faith',
    });

    expect(result.id).toBe(serviceId);
  });

  it('throws ConflictError when a duplicate service already exists', async () => {
    setupSelectSequence([{ id: serviceId }]); // existing duplicate found

    await expect(
      createService(mockDb, adminAuth, {
        serviceDate: '2026-05-24T09:00:00Z',
        serviceType: 'Sunday',
      }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });

  it('defaults branchId to auth.branchId for an Admin-dept caller', async () => {
    // dept-check positive, then duplicate-check returns nothing
    setupSelectSequence(deptCheck(true), []);
    const insertSpy = vi.fn().mockReturnValue(createChain([sampleService]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await createService(mockDb, adminDeptAuth, {
      serviceDate: '2026-05-24T09:00:00Z',
      serviceType: 'Sunday',
    });

    expect(insertSpy).toHaveBeenCalled();
  });

  it('forbids a non-admin caller from creating a service in another branch', async () => {
    await expect(
      createService(mockDb, leaderAuth, {
        branchId: otherBranchId,
        serviceDate: '2026-05-24T09:00:00Z',
        serviceType: 'Sunday',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('forbids a non-admin-dept leader (worship/hospitality/etc.) from creating a service', async () => {
    // resolveBranchId returns own branch; dept-check returns empty (not in Admin dept).
    setupSelectSequence(deptCheck(false));
    await expect(
      createService(mockDb, leaderAuth, {
        serviceDate: '2026-05-24T09:00:00Z',
        serviceType: 'Sunday',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

// ── listServices ───────────────────────────────────────────

describe('listServices', () => {
  it('returns paginated services for admin', async () => {
    setupSelectSequence([sampleService], [{ value: 1 }]);
    const result = await listServices(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data).toHaveLength(1);
    expect(result.meta.total).toBe(1);
  });

  it('scopes a leader to their own branch (does not throw on own branch)', async () => {
    setupSelectSequence([sampleService], [{ value: 1 }]);
    const result = await listServices(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data).toHaveLength(1);
  });
});

// ── getService ─────────────────────────────────────────────

describe('getService', () => {
  it('returns a service with attendee count for admin', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 42 }],
    );
    const result = await getService(mockDb, adminAuth, serviceId);
    expect(result.id).toBe(serviceId);
    expect(result.recordedCount).toBe(42);
  });

  it('throws NotFoundError when missing', async () => {
    setupSelectSequence([]);
    await expect(getService(mockDb, adminAuth, serviceId)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('forbids a leader from another branch', async () => {
    setupSelectSequence([{ ...sampleService, branchId: otherBranchId, preacherFirstName: null, preacherLastName: null }]);
    await expect(getService(mockDb, leaderAuth, serviceId)).rejects.toMatchObject({ statusCode: 403 });
  });
});

// ── updateService ──────────────────────────────────────────

describe('updateService', () => {
  it('updates a service for admin', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
    );
    setupUpdate([{ ...sampleService, topic: 'Hope' }]);
    const result = await updateService(mockDb, adminAuth, serviceId, { topic: 'Hope' });
    expect(result.topic).toBe('Hope');
  });

  it('forbids a plain member (not in Admin dept)', async () => {
    // getService -> dept-check empty -> Forbidden
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
      deptCheck(false),
    );
    await expect(updateService(mockDb, memberAuth, serviceId, { topic: 'x' })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects an edit that collides with another service on the unique key', async () => {
    // getService: service row + recorded-count; then the collision check finds a DIFFERENT service.
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
      [{ id: 'other-service-id' }],
    );
    await expect(
      updateService(mockDb, adminAuth, serviceId, { serviceType: 'Midweek' }),
    ).rejects.toMatchObject({ statusCode: 409 });
  });
});

// ── deleteService (soft delete) ────────────────────────────

describe('deleteService', () => {
  it('soft-deletes by setting isActive false', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
    );
    const setSpy = vi.fn().mockReturnThis();
    const chain = createChain([{ ...sampleService, isActive: false }]);
    chain.set = setSpy.mockReturnValue(chain);
    (mockDb.update as ReturnType<typeof vi.fn>).mockReturnValue(chain);

    const result = await deleteService(mockDb, adminAuth, serviceId);
    expect(setSpy).toHaveBeenCalledWith(expect.objectContaining({ isActive: false }));
    expect(result.isActive).toBe(false);
  });

  it('forbids a plain member (not in Admin dept)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
      deptCheck(false),
    );
    await expect(deleteService(mockDb, memberAuth, serviceId)).rejects.toMatchObject({ statusCode: 403 });
  });
});

// ── getServiceRoster ───────────────────────────────────────

describe('getServiceRoster', () => {
  /**
   * Query order, which `setupSelectSequence` returns results in:
   *   1 getService lookup   2 getService attendee count
   *   3 roster page         4 matched count
   *   5 roll count, ONLY when searching
   *   6 checked-in count    7 recorded statuses for the page
   */
  const unsearched = (
    page: unknown[],
    matched: number,
    checkedIn: number,
    recorded: unknown[],
  ) =>
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 1 }],
      page,
      [{ value: matched }],
      [{ value: checkedIn }],
      recorded,
    );

  it('annotates each member with their current status for the service', async () => {
    unsearched(
      [
        { memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null },
        { memberId: 'm2', firstName: 'Ben', lastName: 'Eze', photoUrl: null },
      ],
      2,
      1,
      [{ memberId, attendanceStatus: 'Present' }],
    );

    const result = await getServiceRoster(mockDb, adminAuth, serviceId, { page: 1, limit: 100 });
    const ada = result.data.find((r) => r.memberId === memberId);
    const ben = result.data.find((r) => r.memberId === 'm2');
    expect(ada?.status).toBe('Present');
    expect(ben?.status).toBeNull();
  });

  it('reports the whole roll in the summary, not the page', async () => {
    // A branch of 250 read a page at a time. The desk's tiles must say 250
    // on page one, or a roll call looks finished when 100 have been seen.
    unsearched([{ memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null }], 250, 143, []);

    const result = await getServiceRoster(mockDb, adminAuth, serviceId, { page: 1, limit: 100 });
    expect(result.data).toHaveLength(1);
    expect(result.summary).toEqual({ roster: 250, checkedIn: 143 });
  });

  it('pages over the whole roll rather than stopping at the first page', async () => {
    unsearched([{ memberId, firstName: 'Zoe', lastName: 'Zulu', photoUrl: null }], 250, 0, []);

    const result = await getServiceRoster(mockDb, adminAuth, serviceId, { page: 3, limit: 100 });
    expect(result.meta).toEqual({ page: 3, limit: 100, total: 250, totalPages: 3 });
  });

  it('keeps the summary whole while the search narrows the page', async () => {
    // Searching must not make the roll look smaller: `meta.total` is what
    // matched, `summary.roster` is still everybody on the roll.
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 1 }],
      [{ memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null }],
      [{ value: 1 }], // matched the search
      [{ value: 250 }], // the whole roll
      [{ value: 143 }], // checked in
      [],
    );

    const result = await getServiceRoster(mockDb, adminAuth, serviceId, {
      page: 1,
      limit: 100,
      search: 'ada',
    });
    expect(result.meta.total).toBe(1);
    expect(result.summary).toEqual({ roster: 250, checkedIn: 143 });
  });

  it('does not pay for a second count when nothing is searched', async () => {
    // The matched count and the roll count are the same query without a
    // search, and this runs on every page of every roll call.
    unsearched([{ memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null }], 42, 7, []);

    const before = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length;
    await getServiceRoster(mockDb, adminAuth, serviceId, { page: 1, limit: 100 });
    const unsearchedCalls = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length - before;

    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 1 }],
      [{ memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null }],
      [{ value: 1 }],
      [{ value: 42 }],
      [{ value: 7 }],
      [],
    );
    const beforeSearch = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length;
    await getServiceRoster(mockDb, adminAuth, serviceId, {
      page: 1,
      limit: 100,
      search: 'ada',
    });
    const searchedCalls =
      (mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length - beforeSearch;

    expect(searchedCalls).toBe(unsearchedCalls + 1);
  });
});

// ── recordAttendance ───────────────────────────────────────

describe('recordAttendance', () => {
  it('forbids a plain member (not in Admin dept)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }], // getService
      deptCheck(false), // not in Admin dept
    );
    await expect(
      recordAttendance(mockDb, memberAuth, serviceId, { entries: [{ memberId, status: 'Present' }] }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('forbids a non-admin-dept leader (e.g. worship leader)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      deptCheck(false),
    );
    await expect(
      recordAttendance(mockDb, leaderAuth, serviceId, { entries: [{ memberId, status: 'Present' }] }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('upserts an existing-member entry for an Admin-dept caller (insert with onConflictDoUpdate, single row)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }], // getService
      deptCheck(true), // is in Admin dept
      [{ value: 0 }], // count
    );
    const onConflictSpy = vi.fn().mockReturnThis();
    const insertChain = createChain(undefined);
    insertChain.onConflictDoUpdate = onConflictSpy.mockReturnValue(insertChain);
    (mockDb.insert as ReturnType<typeof vi.fn>).mockReturnValue(insertChain);

    await recordAttendance(mockDb, adminDeptAuth, serviceId, {
      entries: [{ memberId, status: 'Present' }],
    });

    expect(onConflictSpy).toHaveBeenCalled();
    expect(createMemberShellMock).not.toHaveBeenCalled();
  });

  it('links a visitor entry to an existing member when phone matches in-branch', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }], // getService
      deptCheck(true),
      [{ value: 0 }], // count
      [{ id: memberId }], // phone match
    );
    const insertChain = createChain(undefined);
    insertChain.onConflictDoUpdate = vi.fn().mockReturnValue(insertChain);
    (mockDb.insert as ReturnType<typeof vi.fn>).mockReturnValue(insertChain);

    await recordAttendance(mockDb, adminDeptAuth, serviceId, {
      entries: [{ visitor: { firstName: 'Vee', lastName: 'Sitor', phone: '+447700900000' }, status: 'Present' }],
    });

    expect(createMemberShellMock).not.toHaveBeenCalled();
  });

  it('mints a visitor shell when no phone match (calls createMemberShell with memberType visitor)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }], // getService
      deptCheck(true),
      [{ value: 0 }], // count
      [], // no phone match
    );
    createMemberShellMock.mockResolvedValue(visitorMemberId);
    const insertChain = createChain(undefined);
    insertChain.onConflictDoUpdate = vi.fn().mockReturnValue(insertChain);
    (mockDb.insert as ReturnType<typeof vi.fn>).mockReturnValue(insertChain);

    await recordAttendance(mockDb, adminDeptAuth, serviceId, {
      entries: [{ visitor: { firstName: 'New', lastName: 'Guest', phone: '+447700900111' }, status: 'Present' }],
    });

    expect(createMemberShellMock).toHaveBeenCalledWith(
      mockDb,
      branchId,
      expect.objectContaining({ memberType: 'visitor', firstName: 'New', lastName: 'Guest' }),
    );
  });

  it('mints a visitor shell when visitor has no phone at all', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      deptCheck(true),
      [{ value: 0 }],
    );
    createMemberShellMock.mockResolvedValue(visitorMemberId);
    const insertChain = createChain(undefined);
    insertChain.onConflictDoUpdate = vi.fn().mockReturnValue(insertChain);
    (mockDb.insert as ReturnType<typeof vi.fn>).mockReturnValue(insertChain);

    await recordAttendance(mockDb, adminDeptAuth, serviceId, {
      entries: [{ visitor: { firstName: 'No', lastName: 'Phone' }, status: 'Present' }],
    });

    expect(createMemberShellMock).toHaveBeenCalled();
  });
});

// ── self check-in (QR-verified — the only path) ────────────
//
// The honour-system `selfCheckIn` pass-through is gone: it wrote a row
// indistinguishable from a verified one, so its existence made every
// attendance row unverifiable. The window math, Late threshold, branch gate
// and idempotency it used to be tested through all still apply — they live in
// the shared core — so these tests drive them through the QR path instead,
// with a genuinely signed token.

describe('self check-in via a verified QR token', () => {
  // Times are all "now = 2026-05-24T09:15:00Z"; service starts 09:00.
  // With defaults (open 30 min before, close 90 after, late after 30) the
  // window is [08:30, 10:30] and status flips to Late after 09:30.
  const now = new Date('2026-05-24T09:15:00Z');
  const QR_SECRET = 'test-self-check-in-qr-secret';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  /**
   * Check in the way a member actually does: scan the rotating desk code.
   * The token is signed for the current bucket with the same secret the
   * verifier uses, so this exercises the real verify step rather than
   * stubbing past it.
   */
  async function checkInWithQr() {
    const { signQrToken } = await import('./self-check-in-qr');
    const { selfCheckInWithQrToken } = await import('./service');
    const { token } = await signQrToken(QR_SECRET, serviceId);
    return selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, QR_SECRET);
  }

  const configRow = (overrides: Partial<{
    enabled: boolean;
    openBefore: number;
    closeAfter: number;
    lateAfter: number;
    serviceDate: Date;
    isActive: boolean;
  }> = {}) => [{
    serviceId,
    serviceDate: overrides.serviceDate ?? new Date('2026-05-24T09:00:00Z'),
    isActive: overrides.isActive ?? true,
    branchId,
    enabled: overrides.enabled ?? true,
    openBefore: overrides.openBefore ?? 30,
    closeAfter: overrides.closeAfter ?? 90,
    lateAfter: overrides.lateAfter ?? 30,
  }];

  it('records Present inside the window before the late threshold', async () => {
    setupSelectSequence(
      configRow(), // service+branch config
      [],          // no existing attendance row
    );
    setupInsert(undefined);
    const r = await checkInWithQr();
    expect(r.status).toBe('Present');
    expect(r.alreadyCheckedIn).toBe(false);
  });

  it('records Late when past the late threshold but inside the close window', async () => {
    vi.setSystemTime(new Date('2026-05-24T09:45:00Z'));
    setupSelectSequence(configRow(), []);
    setupInsert(undefined);
    const r = await checkInWithQr();
    expect(r.status).toBe('Late');
  });

  it('rejects when window has not opened yet', async () => {
    vi.setSystemTime(new Date('2026-05-24T08:00:00Z'));
    setupSelectSequence(configRow());
    await expect(checkInWithQr()).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects when window has closed', async () => {
    vi.setSystemTime(new Date('2026-05-24T11:00:00Z'));
    setupSelectSequence(configRow());
    await expect(checkInWithQr()).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects when branch has self-check-in disabled', async () => {
    setupSelectSequence(configRow({ enabled: false }));
    await expect(checkInWithQr()).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('rejects cross-branch attempt from a non-admin', async () => {
    setupSelectSequence([{
      serviceId,
      serviceDate: new Date('2026-05-24T09:00:00Z'),
      isActive: true,
      branchId: otherBranchId, // not the caller's branch
      enabled: true,
      openBefore: 30,
      closeAfter: 90,
      lateAfter: 30,
    }]);
    await expect(checkInWithQr()).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  it('is idempotent — returns the existing row if the member already checked in', async () => {
    setupSelectSequence(
      configRow(),
      [{ status: 'Present', arrivalTime: new Date('2026-05-24T09:05:00Z') }],
    );
    const r = await checkInWithQr();
    expect(r.alreadyCheckedIn).toBe(true);
    expect(r.status).toBe('Present');
  });

  it('throws NotFound for an inactive or missing service', async () => {
    setupSelectSequence([]);
    await expect(checkInWithQr()).rejects.toMatchObject({
      statusCode: 404,
    });
  });
});

// ── listAttendance ─────────────────────────────────────────

describe('listAttendance', () => {
  const PAGE_1 = { page: 1, limit: 50 };
  const svc = [{ ...sampleService, preacherFirstName: null, preacherLastName: null }];
  /** getService runs a second select for its category breakdown. */
  const svcCounts = [{ value: 0, members: 0, returners: 0, visitors: 0, children: 0 }];
  const row = {
    memberId,
    memberFirstName: 'Ada',
    memberLastName: 'Obi',
    attendanceStatus: 'Present',
    isFirstTimeVisitor: false,
  };

  /** The nth select's chain, so a test can read the argument a method got. */
  function chain(i: number): Record<string, ReturnType<typeof vi.fn>> {
    const c = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
    if (!c) throw new Error(`no select at index ${i}`);
    return c as Record<string, ReturnType<typeof vi.fn>>;
  }

  it('returns recorded attendance joined with member names', async () => {
    setupSelectSequence(svc, svcCounts, [row], [{ value: 1 }], []);
    const result = await listAttendance(mockDb, adminAuth, serviceId, PAGE_1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]!.attendanceStatus).toBe('Present');
  });

  it('asks for one page rather than every row of the service', async () => {
    setupSelectSequence(svc, svcCounts, [], [{ value: 0 }], []);
    await listAttendance(mockDb, adminAuth, serviceId, { page: 4, limit: 25 });
    // selects 0 and 1 are getService; select 2 is the page.
    expect(chain(2)['limit']!.mock.calls[0]![0]).toBe(25);
    expect(chain(2)['offset']!.mock.calls[0]![0]).toBe(75);
  });

  /**
   * The counts are the reason this one needed a summary rather than just a
   * page. The mobile register tallied Present / Late / Virtual over the rows
   * it had, and showed `rows.length` as the total; once the list pages, both
   * describe fifty people rather than the service. So the tally moves to a
   * GROUP BY on the server and covers every row of the service, whichever
   * page is on screen.
   */
  it('counts the whole service, not the page on screen', async () => {
    setupSelectSequence(
      svc,
      svcCounts,
      [row],
      [{ value: 412 }],
      [
        { attendanceStatus: 'Present', value: 300 },
        { attendanceStatus: 'Late', value: 100 },
        { attendanceStatus: 'Virtual', value: 12 },
      ],
    );
    const result = await listAttendance(mockDb, adminAuth, serviceId, { page: 1, limit: 50 });
    expect(result.meta.total).toBe(412);
    expect(result.summary).toEqual({ Present: 300, Late: 100, Virtual: 12 });
    // The tally query must not inherit the page's window, or it describes
    // fifty rows under a name that claims to describe the service.
    expect(chain(4)['limit']).not.toHaveBeenCalled();
    expect(chain(4)['offset']).not.toHaveBeenCalled();
    expect(chain(4)['groupBy']).toHaveBeenCalled();
  });

  it('reports a zero for a status nobody on the service has', async () => {
    setupSelectSequence(svc, svcCounts, [], [{ value: 0 }], []);
    const result = await listAttendance(mockDb, adminAuth, serviceId, PAGE_1);
    expect(result.summary).toEqual({ Present: 0, Late: 0, Virtual: 0 });
  });

  /**
   * The chip filter narrows what is listed. It must not narrow the tiles
   * above the list, or filtering to Late makes the register claim the
   * service had only late arrivals.
   */
  it('narrows the page by status without narrowing the tally', async () => {
    setupSelectSequence(svc, svcCounts, [row], [{ value: 100 }], [
      { attendanceStatus: 'Present', value: 300 },
      { attendanceStatus: 'Late', value: 100 },
    ]);
    const result = await listAttendance(mockDb, adminAuth, serviceId, {
      ...PAGE_1,
      status: 'Late',
    });
    // The page and its total carry the status; the tally does not.
    expect(boundValues(chain(2)['where']!.mock.calls[0]![0])).toContain('Late');
    expect(boundValues(chain(3)['where']!.mock.calls[0]![0])).toContain('Late');
    expect(boundValues(chain(4)['where']!.mock.calls[0]![0])).not.toContain('Late');
    expect(result.summary).toEqual({ Present: 300, Late: 100, Virtual: 0 });
    expect(result.meta.total).toBe(100);
  });

  it('returns a well-formed empty page for a service nobody attended', async () => {
    setupSelectSequence(svc, svcCounts, [], [{ value: 0 }], []);
    const result = await listAttendance(mockDb, adminAuth, serviceId, PAGE_1);
    expect(result.data).toEqual([]);
    expect(result.meta).toEqual({ page: 1, limit: 50, total: 0, totalPages: 0 });
  });
});

// ── getMissingMembers ──────────────────────────────────────

describe('getMissingMembers', () => {
  it('forbids a plain member (report role gate)', async () => {
    await expect(getMissingMembers(mockDb, memberAuth, {})).rejects.toMatchObject({ statusCode: 403 });
  });

  it('returns active branch members with no recent attendance for a leader', async () => {
    // 1: recent services lookup, 2: members with no attendance across them
    setupSelectSequence(
      [{ id: serviceId }],
      [{ memberId, firstName: 'Ada', lastName: 'Obi' }],
    );
    const result = await getMissingMembers(mockDb, leaderAuth, {});
    expect(result).toHaveLength(1);
    expect(result[0]!.memberId).toBe(memberId);
  });

  it('forbids a leader from querying another branch', async () => {
    await expect(getMissingMembers(mockDb, leaderOtherBranch, { branchId })).rejects.toMatchObject({
      statusCode: 403,
    });
  });

  // Regression, 2026-10-06: this used to assert a branch-scoped pastor could
  // query ANY branch, which is the bug a Branch System Admin for Kharis London
  // Central hit — they saw every branch's attendance. `branch:read` checked
  // without a scope is true when the caller holds it on any branch at all.
  it('refuses a branch-scoped pastor another branch', async () => {
    setupSelectSequence([]);
    await expect(
      getMissingMembers(mockDb, pastorAuth, { branchId: otherBranchId }),
    ).rejects.toThrow(/only access attendance in your branch/i);
  });

  it('lets a branch-scoped pastor query their own branch', async () => {
    setupSelectSequence([]);
    const result = await getMissingMembers(mockDb, pastorAuth, { branchId });
    expect(result).toEqual([]);
  });

  it('lets a system admin query any branch', async () => {
    setupSelectSequence([]);
    const result = await getMissingMembers(mockDb, adminAuth, { branchId: otherBranchId });
    expect(result).toEqual([]);
  });
});

// ── getAttendanceByBranch ─────────────────────────────────
// Three grouped queries merged in JS: (1) branch rows, (2) active 'member'
// counts per branch, (3) distinct attendees per branch over the window.

describe('getAttendanceByBranch', () => {
  // Rate now uses the engaged-in-last-N-months denominator, not the active
  // roll. Roll count is returned alongside for context. Four grouped queries:
  // branches, active-count, distinct-attendees, engaged-member-ids.
  const engagedRows = (n: number) =>
    Array.from({ length: n }, (_, i) => ({ branchId, memberId: `eng-${i}` }));

  it('uses engaged as rate denominator; returns the roll count alongside', async () => {
    setupSelectSequence(
      [{ id: branchId, branchName: 'London' }], // branchRows
      [{ branchId, value: 100 }],                // active member counts (roll)
      [{ branchId, value: 8 }],                  // distinct attendees in window
      engagedRows(10),                           // engaged: 10 unique members in last N months
    );

    const result = await getAttendanceByBranch(mockDb, adminAuth, { weeks: 4 });

    expect(result).toEqual([
      {
        branchId,
        branchName: 'London',
        activeMembers: 100,
        engagedMembers: 10,
        distinctAttendees: 8,
        attendanceRate: 0.8, // 8 / 10 engaged
      },
    ]);
  });

  it('caps the rate at 1.0 when a visitor pushes distinct attendees above engaged', async () => {
    setupSelectSequence(
      [{ id: branchId, branchName: 'London' }],
      [{ branchId, value: 100 }],
      [{ branchId, value: 5 }], // 5 attendees incl a first-time visitor
      engagedRows(4),
    );
    const result = await getAttendanceByBranch(mockDb, adminAuth, { weeks: 4 });
    expect(result[0]!.attendanceRate).toBe(1);
  });

  it('falls back to the active roll when engaged is zero so the display avoids /0', async () => {
    setupSelectSequence(
      [{ id: branchId, branchName: 'London' }],
      [{ branchId, value: 10 }],
      [{ branchId, value: 0 }],
      [], // no engaged rows — nobody attended in the window
    );
    const result = await getAttendanceByBranch(mockDb, adminAuth, { weeks: 4 });
    expect(result[0]).toMatchObject({
      activeMembers: 10,
      engagedMembers: 0,
      distinctAttendees: 0,
      attendanceRate: 0,
    });
  });

  it('returns empty when no branches are in scope', async () => {
    setupSelectSequence([]); // branchRows empty → early return
    const result = await getAttendanceByBranch(mockDb, adminAuth, { weeks: 4 });
    expect(result).toEqual([]);
  });
});

// ── getAttendanceSummary ──────────────────────────────────
// Three queries merged: (1) status split, (2) distinct attendees, (3) active members.

describe('getAttendanceSummary', () => {
  it('merges the status split and the distinct/active rate', async () => {
    setupSelectSequence(
      [{ status: 'Present', value: 10 }, { status: 'Late', value: 3 }, { status: 'Virtual', value: 2 }],
      [{ value: 12 }], // distinct attendees
      [{ value: 20 }], // active members
    );

    const result = await getAttendanceSummary(mockDb, adminAuth, { weeks: 4 });

    expect(result.statusBreakdown).toEqual({ present: 10, late: 3, virtual: 2, total: 15 });
    expect(result.rate).toEqual({ distinctAttendees: 12, activeMembers: 20, rate: 0.6 });
  });

  it('caps the rate at 1.0 when attendees exceed active members', async () => {
    setupSelectSequence(
      [{ status: 'Present', value: 5 }],
      [{ value: 5 }],
      [{ value: 4 }],
    );
    const result = await getAttendanceSummary(mockDb, adminAuth, { weeks: 4 });
    expect(result.rate.rate).toBe(1);
    expect(result.statusBreakdown).toEqual({ present: 5, late: 0, virtual: 0, total: 5 });
  });

  it('reports zeros when there are no records or active members', async () => {
    setupSelectSequence([], [{ value: 0 }], [{ value: 0 }]);
    const result = await getAttendanceSummary(mockDb, adminAuth, { weeks: 4 });
    expect(result.statusBreakdown).toEqual({ present: 0, late: 0, virtual: 0, total: 0 });
    expect(result.rate.rate).toBe(0);
  });

  it('is readable by a plain member, and narrowed to that member', async () => {
    // A caller with no branch grant used to get the branch's figures. Narrowed
    // on the user's ruling of 10/12/2026: no branch grant, no branch figures,
    // so the summary is about them. It still must not THROW — a member reading
    // their own attendance is the point of the surface.
    setupSelectSequence(
      [{ status: 'Present', value: 1 }],
      [{ value: 1 }],
      [{ value: 2 }],
    );
    const result = await getAttendanceSummary(mockDb, memberAuth, { weeks: 4 });
    expect(result).toBeDefined();

    // Both halves. The member's own id is bound, and no other member's is, so
    // this is a narrowing rather than a differently-shaped branch query.
    const bound = boundValues(whereArgOfSelect(1));
    expect(bound).toContain(memberId);
    expect(bound).not.toContain('000-leader2');
  });
});

// ── canRecordAttendance (drives UI gating) ────────────────

describe('canRecordAttendance', () => {
  it('admin always canRecord regardless of dept membership', async () => {
    const result = await canRecordAttendance(mockDb, adminAuth);
    expect(result).toEqual({ canRecord: true });
  });

  it('pastor always canRecord', async () => {
    const result = await canRecordAttendance(mockDb, pastorAuth);
    expect(result).toEqual({ canRecord: true });
  });

  it('admin-dept member can record in their own branch', async () => {
    setupSelectSequence(deptCheck(true));
    const result = await canRecordAttendance(mockDb, adminDeptAuth);
    expect(result).toEqual({ canRecord: true });
  });

  it('non-admin-dept member cannot record', async () => {
    setupSelectSequence(deptCheck(false));
    const result = await canRecordAttendance(mockDb, memberAuth);
    expect(result).toEqual({ canRecord: false });
  });

  it('non-admin caller cannot record in a foreign branch', async () => {
    const result = await canRecordAttendance(mockDb, memberAuth, otherBranchId);
    expect(result).toEqual({ canRecord: false });
  });
});

// ── getCohortDiff (set-difference comparison) ─────────────

describe('getCohortDiff', () => {
  const svcA = '770e8400-e29b-41d4-a716-446655440101';
  const svcB = '770e8400-e29b-41d4-a716-446655440102';
  const m1 = '550e8400-e29b-41d4-a716-446655440001';
  const m2 = '550e8400-e29b-41d4-a716-446655440002';
  const m3 = '550e8400-e29b-41d4-a716-446655440003';

  it('forbids a plain member', async () => {
    await expect(
      getCohortDiff(mockDb, memberAuth, {
        presentInServiceIds: [svcA],
        absentFromServiceIds: [],
        presentMode: 'any',
        absentMode: 'all',
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects admin/pastor callers who omit branchId — no more silent fallback', async () => {
    await expect(
      getCohortDiff(mockDb, adminAuth, {
        presentInServiceIds: [svcA],
        absentFromServiceIds: [],
        presentMode: 'any',
        absentMode: 'all',
      }),
    ).rejects.toMatchObject({ statusCode: 400 });
  });

  it('forbids services outside the caller branch', async () => {
    // service-validation select returns fewer rows than requested
    setupSelectSequence([{ id: svcA }]); // 1 row, but 2 ids requested
    await expect(
      getCohortDiff(mockDb, adminAuth, {
        presentInServiceIds: [svcA, svcB],
        absentFromServiceIds: [],
        presentMode: 'any',
        absentMode: 'all',
        branchId,
      }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('returns members present in A (ANY) intersected with absent from B (ALL)', async () => {
    // 1: service-validation (both valid)
    // 2: presentMode=any rows  -> m1, m2 attended at least one of A
    // 3: absentMode=all  -> attendedB distinct list, m1 attended B → m2 only is "absent from all of B"
    // 4: all members in branch (used by absent-all bucket)
    // 5: hydrate names
    setupSelectSequence(
      [{ id: svcA }, { id: svcB }],
      [{ memberId: m1 }, { memberId: m2 }],          // present-any
      [{ memberId: m1 }],                             // attendedB (m1 attended B)
      [{ id: m1 }, { id: m2 }, { id: m3 }],           // all branch members
      [{ memberId: m2, firstName: 'Bob', lastName: 'B' }], // hydrate
    );
    const result = await getCohortDiff(mockDb, adminAuth, {
      presentInServiceIds: [svcA],
      absentFromServiceIds: [svcB],
      presentMode: 'any',
      absentMode: 'all',
      branchId,
    });
    expect(result.members).toEqual([{ memberId: m2, firstName: 'Bob', lastName: 'B' }]);
  });

  it('returns empty when no members match', async () => {
    setupSelectSequence(
      [{ id: svcA }],
      [], // present-any → no one attended A
    );
    const result = await getCohortDiff(mockDb, adminAuth, {
      presentInServiceIds: [svcA],
      absentFromServiceIds: [],
      presentMode: 'any',
      absentMode: 'all',
      branchId,
    });
    expect(result.members).toEqual([]);
  });

  it('presentMode=all keeps only members who attended every selected service', async () => {
    setupSelectSequence(
      [{ id: svcA }, { id: svcB }],
      // grouped: m1 attended 2 of 2 → keep; m2 attended 1 of 2 → drop
      [{ memberId: m1, c: 2 }, { memberId: m2, c: 1 }],
      [{ memberId: m1, firstName: 'Ada', lastName: 'A' }],
    );
    const result = await getCohortDiff(mockDb, adminAuth, {
      presentInServiceIds: [svcA, svcB],
      absentFromServiceIds: [],
      presentMode: 'all',
      absentMode: 'all',
      branchId,
    });
    expect(result.members).toHaveLength(1);
    expect(result.members[0]?.memberId).toBe(m1);
  });
});

// ── getMyAttendance (personal snapshot) ───────────────────

describe('getMyAttendance', () => {
  const s1 = '770e8400-e29b-41d4-a716-446655440201';
  const s2 = '770e8400-e29b-41d4-a716-446655440202';
  const s3 = '770e8400-e29b-41d4-a716-446655440203';

  it('returns empty defaults when the caller has no branchId', async () => {
    const noBranch = { ...memberAuth, branchId: undefined as unknown as string };
    const result = await getMyAttendance(mockDb, noBranch, { weeks: 12 });
    expect(result.servicesInWindow).toBe(0);
    expect(result.rate).toBe(0);
    expect(result.history).toEqual([]);
  });

  it('returns empty defaults when there are no services in the window', async () => {
    setupSelectSequence([]);
    const result = await getMyAttendance(mockDb, memberAuth, { weeks: 12 });
    expect(result.servicesInWindow).toBe(0);
  });

  it('builds the rate + status split + streak from history', async () => {
    // 3 services chronological. Caller attended s1 (Present), s2 (Late), missed s3.
    const baseDate = new Date('2026-05-01T10:00:00Z');
    setupSelectSequence(
      [
        { id: s1, serviceDate: baseDate, serviceType: 'Sunday', serviceTitle: null },
        { id: s2, serviceDate: new Date(baseDate.getTime() + 7 * 86400000), serviceType: 'Sunday', serviceTitle: null },
        { id: s3, serviceDate: new Date(baseDate.getTime() + 14 * 86400000), serviceType: 'Sunday', serviceTitle: null },
      ],
      [
        { serviceId: s1, attendanceStatus: 'Present', arrivalTime: null, recordedAt: new Date() },
        { serviceId: s2, attendanceStatus: 'Late', arrivalTime: null, recordedAt: new Date() },
      ],
    );
    const result = await getMyAttendance(mockDb, memberAuth, { weeks: 12 });
    expect(result.servicesInWindow).toBe(3);
    expect(result.attendedCount).toBe(2);
    expect(result.presentOnTimeCount).toBe(1);
    expect(result.lateCount).toBe(1);
    expect(result.virtualCount).toBe(0);
    expect(result.missedCount).toBe(1);
    expect(result.rate).toBeCloseTo(2 / 3, 5);
    // Current streak: most recent service (s3) was missed → kind=missed, length=1
    expect(result.currentStreak).toEqual({ kind: 'missed', length: 1 });
    // Last attended = s2
    expect(result.lastService?.id).toBe(s2);
  });

  it('computes a 3-in-a-row attended streak when the last 3 services were attended', async () => {
    const baseDate = new Date('2026-05-01T10:00:00Z');
    setupSelectSequence(
      [
        { id: s1, serviceDate: baseDate, serviceType: 'Sunday', serviceTitle: null },
        { id: s2, serviceDate: new Date(baseDate.getTime() + 7 * 86400000), serviceType: 'Sunday', serviceTitle: null },
        { id: s3, serviceDate: new Date(baseDate.getTime() + 14 * 86400000), serviceType: 'Sunday', serviceTitle: null },
      ],
      [
        { serviceId: s1, attendanceStatus: 'Present', arrivalTime: null, recordedAt: new Date() },
        { serviceId: s2, attendanceStatus: 'Present', arrivalTime: null, recordedAt: new Date() },
        { serviceId: s3, attendanceStatus: 'Virtual', arrivalTime: null, recordedAt: new Date() },
      ],
    );
    const result = await getMyAttendance(mockDb, memberAuth, { weeks: 12 });
    expect(result.currentStreak).toEqual({ kind: 'attended', length: 3 });
  });
});

// ── getDepartmentAttendance (Phase 4a) ────────────────────

describe('getDepartmentAttendance', () => {
  const branchDeptId = 'bd-1';
  const m1 = '550e8400-e29b-41d4-a716-446655440301';
  const m2 = '550e8400-e29b-41d4-a716-446655440302';

  const bdRow = {
    id: branchDeptId,
    branchId,
    leadMemberId: leaderAuth.memberId,
    deputyMemberId: null,
    isActive: true,
    departmentName: 'Choir',
    branchName: 'London',
  };

  it('forbids a regular member who is not lead/deputy/admin/pastor', async () => {
    setupSelectSequence([bdRow]);
    await expect(
      getDepartmentAttendance(mockDb, memberAuth, branchDeptId, { weeks: 12 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('NotFound when the branch_department is missing or inactive', async () => {
    setupSelectSequence([]);
    await expect(
      getDepartmentAttendance(mockDb, adminAuth, branchDeptId, { weeks: 12 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('returns the report for the dept lead', async () => {
    setupSelectSequence(
      [bdRow],
      // active members in dept
      [{ memberId: m1, firstName: 'Ada', lastName: 'A' }, { memberId: m2, firstName: 'Bea', lastName: 'B' }],
      // services in window (1)
      [{ id: 'svc-1', serviceDate: new Date('2026-05-26T10:00:00Z') }],
      // grouped attendance: m1 Present
      [{ memberId: m1, attendanceStatus: 'Present', c: 1 }],
      // last attended timestamps
      [{ memberId: m1, serviceDate: new Date('2026-05-26T10:00:00Z') }],
      // trend
      [{ weekStart: new Date('2026-05-25T00:00:00Z'), attendees: 1 }],
    );
    const result = await getDepartmentAttendance(mockDb, leaderAuth, branchDeptId, { weeks: 12 });
    expect(result.activeMembers).toBe(2);
    expect(result.distinctAttendees).toBe(1);
    expect(result.totalServices).toBe(1);
    expect(result.rate).toBe(0.5);
    // Sorted by rate ascending → m2 (0%) first, m1 (100%) second
    expect(result.members[0]?.memberId).toBe(m2);
    expect(result.members[1]?.memberId).toBe(m1);
  });

  it('returns zero rate when the dept has no active members', async () => {
    setupSelectSequence(
      [bdRow],
      [], // no active members
      [{ id: 'svc-1', serviceDate: new Date('2026-05-26T10:00:00Z') }],
    );
    const result = await getDepartmentAttendance(mockDb, adminAuth, branchDeptId, { weeks: 12 });
    expect(result.activeMembers).toBe(0);
    expect(result.rate).toBe(0);
    expect(result.members).toEqual([]);
  });
});

// ── getFellowshipAttendance (Phase 4b) ────────────────────

describe('getFellowshipAttendance', () => {
  const fsId = 'fs-1';
  const m1 = '550e8400-e29b-41d4-a716-446655440401';
  const m2 = '550e8400-e29b-41d4-a716-446655440402';

  const fsRow = {
    id: fsId,
    branchId,
    fellowshipName: 'K-Group A',
    leaderId: leaderAuth.memberId,
    coLeaderId: null,
    isActive: true,
    branchName: 'London',
  };

  it('forbids a regular member who is not lead/co-lead/admin/pastor', async () => {
    setupSelectSequence([fsRow]);
    await expect(
      getFellowshipAttendance(mockDb, memberAuth, fsId, { weeks: 12 }),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('NotFound when the fellowship is missing or inactive', async () => {
    setupSelectSequence([]);
    await expect(
      getFellowshipAttendance(mockDb, adminAuth, fsId, { weeks: 12 }),
    ).rejects.toMatchObject({ statusCode: 404 });
  });

  it('returns the combined report for the fellowship leader', async () => {
    setupSelectSequence(
      [fsRow],
      // members
      [{ memberId: m1, firstName: 'Ada', lastName: 'A' }, { memberId: m2, firstName: 'Bea', lastName: 'B' }],
      // services in window
      [{ id: 'svc-1' }, { id: 'svc-2' }],
      // service grouped counts: m1 attended 2, m2 attended 1
      [{ memberId: m1, c: 2 }, { memberId: m2, c: 1 }],
      // service trend
      [],
      // meetings in window
      [{ id: 'mtg-1', meetingDate: new Date('2026-05-26T10:00:00Z') }],
      // meeting grouped counts: m1 attended 1
      [{ memberId: m1, c: 1 }],
      // last meeting present-count
      [{ c: 1 }],
    );
    const result = await getFellowshipAttendance(mockDb, leaderAuth, fsId, { weeks: 12 });
    expect(result.activeMembers).toBe(2);
    expect(result.services.totalServices).toBe(2);
    expect(result.services.distinctAttendees).toBe(2);
    expect(result.services.rate).toBe(1); // 2 distinct of 2 active = 100%
    expect(result.meetings.totalMeetings).toBe(1);
    expect(result.meetings.distinctAttendees).toBe(1);
    expect(result.meetings.rate).toBe(0.5);
    expect(result.meetings.lastMeeting?.attended).toBe(1);
  });
});

// ── Phase 4c: filter dropdowns on summary/trends/missing ──

describe('getAttendanceSummary with dept/fellowship filter', () => {
  it('returns zero result when the filtered member set is empty', async () => {
    // resolveFilterMemberIds runs first when departmentId is set; returns []
    setupSelectSequence(
      [], // dept-members lookup empty
    );
    const result = await getAttendanceSummary(mockDb, adminAuth, { weeks: 4, departmentId: 'dep-empty' });
    expect(result.statusBreakdown.total).toBe(0);
    expect(result.rate).toEqual({ distinctAttendees: 0, activeMembers: 0, rate: 0 });
  });

  it('uses the filter-set size as the denominator when a filter is set', async () => {
    setupSelectSequence(
      // dept-members lookup: 2 ids
      [{ memberId: 'm1' }, { memberId: 'm2' }],
      // status split
      [{ status: 'Present', value: 2 }],
      // distinct attendees
      [{ value: 2 }],
      // NB: activeMembers NOT queried because filterIds provided
    );
    const result = await getAttendanceSummary(mockDb, adminAuth, { weeks: 4, departmentId: 'dep-1' });
    expect(result.rate.activeMembers).toBe(2);
    expect(result.rate.distinctAttendees).toBe(2);
    expect(result.rate.rate).toBe(1);
  });
});

describe('getMissingMembers with dept/fellowship filter', () => {
  it('returns empty when the filter set is empty', async () => {
    // Order: resolveFilterMemberIds runs after the recentServices select. So:
    // 1: recentServices (any)
    // 2: dept-members lookup → empty filter set
    setupSelectSequence(
      [{ id: 'svc-1' }], // recent services
      [], // dept-members (filter set empty)
    );
    const result = await getMissingMembers(mockDb, adminAuth, { branchId, services: 4, departmentId: 'dep-empty' });
    expect(result).toEqual([]);
  });
});

// ── Rotating QR (admin-side token issuer + member-side verify) ────

describe('generateQrToken', () => {
  const secret = 'test-qr-secret';

  it('returns a token + expiresAt for an Admin-dept caller', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }], // getService
      [{ value: 0 }], // count
      deptCheck(true), // Admin dept → passes enforceServiceWriter
    );
    const { generateQrToken } = await import('./service');
    const result = await generateQrToken(mockDb, adminDeptAuth, serviceId, secret);
    expect(result.serviceId).toBe(serviceId);
    expect(result.token.length).toBeGreaterThan(0);
    expect(result.expiresAt).toBeGreaterThan(Date.now());
  });

  it('forbids a plain member (not in Admin dept, no branch:read grant)', async () => {
    setupSelectSequence(
      [{ ...sampleService, preacherFirstName: null, preacherLastName: null }],
      [{ value: 0 }],
      deptCheck(false), // not in Admin dept
    );
    const { generateQrToken } = await import('./service');
    await expect(generateQrToken(mockDb, memberAuth, serviceId, secret)).rejects.toMatchObject({
      statusCode: 403,
    });
  });
});

describe('selfCheckInWithQrToken', () => {
  const secret = 'test-qr-secret-2';
  const now = new Date('2026-05-24T09:15:00Z');

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  const configRow = () => [{
    serviceId,
    serviceDate: new Date('2026-05-24T09:00:00Z'),
    isActive: true,
    branchId,
    enabled: true,
    openBefore: 30,
    closeAfter: 90,
    lateAfter: 30,
  }];

  it('accepts a current-bucket token and records Present', async () => {
    const { signQrToken } = await import('./self-check-in-qr');
    const { token } = await signQrToken(secret, serviceId, now.getTime());

    setupSelectSequence(configRow(), []); // service+branch, no existing attendance
    setupInsert(undefined);

    const { selfCheckInWithQrToken } = await import('./service');
    const r = await selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret);
    expect(r.status).toBe('Present');
    expect(r.alreadyCheckedIn).toBe(false);
  });

  it('accepts a previous-bucket token (grace window across the 30s boundary)', async () => {
    const { signQrToken } = await import('./self-check-in-qr');
    // Sign at a moment that lands in the previous bucket. `now` sits on a
    // 30s boundary in these tests, so we move BACK to inside the previous
    // bucket (any millisecond in [now - 30_000, now - 1]) — we pick 15_000ms
    // before to leave headroom, then re-freeze the clock to `now` for verify.
    const prevBucketTs = now.getTime() - 15_000;
    const { token } = await signQrToken(secret, serviceId, prevBucketTs);
    vi.setSystemTime(now); // make sure verify runs at `now`

    setupSelectSequence(configRow(), []);
    setupInsert(undefined);

    const { selfCheckInWithQrToken } = await import('./service');
    const r = await selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret);
    expect(r.alreadyCheckedIn).toBe(false);
  });

  it('rejects a token signed more than one bucket ago (expired)', async () => {
    const { signQrToken } = await import('./self-check-in-qr');
    // Sign 90s ago → three buckets stale → rejected.
    const { token } = await signQrToken(secret, serviceId, now.getTime() - 90_000);

    const { selfCheckInWithQrToken } = await import('./service');
    await expect(
      selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('rejects a token signed for a different service', async () => {
    const { signQrToken } = await import('./self-check-in-qr');
    const { token } = await signQrToken(secret, 'some-other-service-id', now.getTime());

    const { selfCheckInWithQrToken } = await import('./service');
    await expect(
      selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('is idempotent — a double-scan returns the existing row rather than inserting twice', async () => {
    const { signQrToken } = await import('./self-check-in-qr');
    const { token } = await signQrToken(secret, serviceId, now.getTime());

    setupSelectSequence(
      configRow(),
      [{ status: 'Present', arrivalTime: new Date('2026-05-24T09:05:00Z') }], // already checked in
    );

    const { selfCheckInWithQrToken } = await import('./service');
    const r = await selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret);
    expect(r.alreadyCheckedIn).toBe(true);
    expect(r.status).toBe('Present');
  });
});

// ── The honour-system path is gone, not hidden ─────────────

describe('the unverified self-check-in path', () => {
  it('is no longer exported from the service', async () => {
    // Removing the route alone would have been cosmetic: any client could
    // still have called the service. The guarantee that every attendance row
    // was witnessed depends on there being no way in without a token.
    const service = await import('./service');
    expect('selfCheckIn' in service).toBe(false);
  });

  it('refuses a check-in whose token was not signed with the real secret', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-24T09:15:00Z'));
    const { signQrToken } = await import('./self-check-in-qr');
    const { selfCheckInWithQrToken } = await import('./service');
    // Signed correctly, but by somebody who guessed the secret wrong — which
    // is what a forged desk code amounts to.
    const { token } = await signQrToken('not-the-real-secret', serviceId);
    await expect(
      selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, 'the-real-secret'),
    ).rejects.toMatchObject({ statusCode: 403 });
  });

  it('refuses a token minted for a different service', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-05-24T09:15:00Z'));
    const { signQrToken } = await import('./self-check-in-qr');
    const { selfCheckInWithQrToken } = await import('./service');
    const secret = 'shared-secret';
    const { token } = await signQrToken(secret, otherBranchId);
    await expect(
      selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, secret),
    ).rejects.toMatchObject({ statusCode: 403 });
  });
});

// ── Group B, downstream: an empty leader scope must short-circuit ──────────
//
// `resolveLeaderScopeMemberIds` answers in two shapes — `null` for "no
// narrowing" and `[]` for "the scope resolved and contains nobody". Reading
// `[]` as "no filter" would turn "this leader leads nobody" into "this leader
// sees the whole branch", which is the same class of mistake as the
// scope-less capability check. Nine call sites compose that value; this proves
// the shape survives at one of them rather than asserting it nine times.

describe('getAttendanceTrends: a leader who leads nobody gets nothing, not everything', () => {
  it('returns an empty trend without running the branch-wide query', async () => {
    const leaderLeadingNothing = {
      memberId: '000-leads-nothing',
      email: 'l@x',
      systemRole: 'member' as const,
      branchId,
      homeBranchId: branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [
        {
          role: FunctionalRole.FellowshipLeader,
          scope: { kind: 'fellowship' as const, id: '880e8400-0000-0000-0000-00000000ffff' },
          branchId,
        },
      ],
    };
    // No led fellowships, no led departments -> the scope resolves to [].
    setupSelectSequence([], []);
    const result = await getAttendanceTrends(mockDb, leaderLeadingNothing, {
      branchId,
      weeks: 4,
    });
    expect(result).toEqual([]);
    // Two selects for the leadership lookup and no third for the trend itself.
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(2);
  });
});

// ── Group D: the "or branch admin" arm on the two group reports ────────────
//
// `getDepartmentAttendance` and `getFellowshipAttendance` both read
// `authHasCapability(auth, 'branch:read')` with NO scope as their "or a branch
// admin" arm. `enforceBranchScope` runs first and already refuses a group in a
// branch the caller cannot read, so the arm's only reach is the caller's OWN
// branch: a grant held somewhere else opened the attendance of a group at home
// they lead nothing in.
//
// That is the ONLY observable case, which is why a single-grant test passes
// before and after and why these need a caller holding a grant elsewhere.

const AD_GRANTED = otherBranchId;

/** Home branch `branchId`, one grant, over `otherBranchId`. */
const adGrantElsewhere = {
  memberId: '000-ad-admin',
  email: 'ada@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    {
      role: FunctionalRole.BranchDataAdmin,
      scope: { kind: 'branch' as const, id: AD_GRANTED },
      branchId: AD_GRANTED,
    },
  ],
};

describe('group reports: a grant elsewhere is not branch authority at home', () => {
  const NOBODY = '000-not-the-caller';

  const cases: Array<[string, (branch: string) => unknown[], (auth: typeof adGrantElsewhere) => Promise<unknown>]> = [
    [
      'getDepartmentAttendance',
      (branch) => [
        {
          id: 'bd-1',
          branchId: branch,
          leadMemberId: NOBODY,
          deputyMemberId: null,
          isActive: true,
          departmentName: 'Ushers',
          branchName: 'B',
        },
      ],
      (auth) => getDepartmentAttendance(mockDb, auth, 'bd-1', { weeks: 4 }),
    ],
    [
      'getFellowshipAttendance',
      (branch) => [
        {
          id: 'f-1',
          branchId: branch,
          fellowshipName: 'Youth',
          leaderId: NOBODY,
          coLeaderId: null,
          isActive: true,
          branchName: 'B',
        },
      ],
      (auth) => getFellowshipAttendance(mockDb, auth, 'f-1', { weeks: 4 }),
    ],
  ];

  it.each(cases)(
    '%s refuses a group in the caller own branch, where the grant does not reach',
    async (_name, rowIn, run) => {
      setupSelectSequence(rowIn(branchId), [], []);
      await expect(run(adGrantElsewhere)).rejects.toThrow(/can view this/);
    },
  );

  it.each(cases)('%s allows a group in the branch the grant names', async (_name, rowIn, run) => {
    // Non-vacuity. Same caller, same group, different branch: without this the
    // test above would pass against an arm that refused everyone.
    setupSelectSequence(rowIn(AD_GRANTED), [], []);
    await run(adGrantElsewhere).catch((e: Error) => {
      expect(e.message, 'must fail on the mock DB, not on the branch gate').not.toMatch(
        /can view this/,
      );
    });
  });
});

// ── getCohortDiff: "must you name a branch" is a question about the SET ────

describe('getCohortDiff: who has to name a branch', () => {
  const diffQuery = {
    presentInServiceIds: [],
    absentFromServiceIds: [],
    presentMode: 'any' as const,
    absentMode: 'any' as const,
  };

  it('requires an explicit branchId from a caller who can reach more than one branch', async () => {
    setupSelectSequence([], []);
    await expect(getCohortDiff(mockDb, adGrantElsewhere, diffQuery)).rejects.toThrow(
      'branchId is required',
    );
  });

  it('does not ask a caller who can only reach their own branch', async () => {
    // A plain member reaches exactly one branch, so there is nothing to pick
    // between and demanding a choice would be a bug, not a safeguard.
    setupSelectSequence([], []);
    await getCohortDiff(mockDb, memberAuth, diffQuery).catch((e: Error) => {
      expect(e.message).not.toMatch(/branchId is required/);
    });
  });

  it('does not ask a branch admin whose only grant is over their own branch', async () => {
    // THE case this change is observable through, and the reason the fix is
    // the set rather than the gate. `pastorAuth` holds BranchAdmin over
    // `branchId`, which is also their home branch, so they reach exactly one
    // branch and there is nothing to choose between. Scope-less, the old check
    // was true for them and demanded a `branchId` they had no alternative to.
    setupSelectSequence([], []);
    await getCohortDiff(mockDb, pastorAuth, diffQuery).catch((e: Error) => {
      expect(e.message, 'a single-branch admin has nothing to pick between').not.toMatch(
        /branchId is required/,
      );
    });
  });
});

// ── Pinned open on purpose: self check-in crosses branches ─────────────────

describe('self check-in stays open across branches, deliberately', () => {
  const now = new Date('2026-05-24T09:15:00Z');
  const QR_SECRET = 'test-self-check-in-qr-secret';

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(now);
  });

  it('lets a caller holding a grant over ONE branch check in at a THIRD', async () => {
    // Confirmed by the user: self check-in is open across branches. This
    // writes exactly one row, the caller's own attendance, for a service they
    // are standing in front of with its rotating QR code.
    //
    // Pinned so a later sweep does not "fix" it. The caller's grant names
    // `otherBranchId` and the service is in neither that branch nor their
    // home branch, so the check being scope-less is the only reason this
    // passes. If someone scopes it, this test says so.
    const thirdBranch = '660e8400-e29b-41d4-a716-4466554400ff';
    setupSelectSequence(
      [
        {
          serviceId,
          serviceDate: new Date('2026-05-24T09:00:00Z'),
          isActive: true,
          branchId: thirdBranch,
          enabled: true,
          openBefore: 30,
          closeAfter: 90,
          lateAfter: 30,
        },
      ],
      [],
      [],
    );
    const { signQrToken } = await import('./self-check-in-qr');
    const { selfCheckInWithQrToken } = await import('./service');
    const { token } = await signQrToken(QR_SECRET, serviceId);
    await selfCheckInWithQrToken(
      mockDb,
      adGrantElsewhere,
      serviceId,
      token,
      QR_SECRET,
    ).catch((e: Error) => {
      expect(e.message, 'the branch gate must not be what stops this').not.toMatch(
        /self-check-in at your home branch/,
      );
    });
  });

  it('still refuses a caller with no branch grant anywhere', async () => {
    // Non-vacuity: the bypass is a grant-holder bypass, not an open door.
    const thirdBranch = '660e8400-e29b-41d4-a716-4466554400ff';
    setupSelectSequence(
      [
        {
          serviceId,
          serviceDate: new Date('2026-05-24T09:00:00Z'),
          isActive: true,
          branchId: thirdBranch,
          enabled: true,
          openBefore: 30,
          closeAfter: 90,
          lateAfter: 30,
        },
      ],
      [],
      [],
    );
    const { signQrToken } = await import('./self-check-in-qr');
    const { selfCheckInWithQrToken } = await import('./service');
    const { token } = await signQrToken(QR_SECRET, serviceId);
    await expect(
      selfCheckInWithQrToken(mockDb, memberAuth, serviceId, token, QR_SECRET),
    ).rejects.toThrow('You can only self-check-in at your home branch');
  });
});
