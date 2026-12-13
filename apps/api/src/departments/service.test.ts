import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { bdaOver, boundValues, grantedElsewhere, groupGrant, testAuth } from '../test-helpers';
import { FunctionalRole } from '@kairos/types';

// RBAC Phase 3d: stub the lead/deputy-grant sync. Sync behavior covered in
// role-sync.test.ts.
vi.mock('../lib/role-sync', () => ({
  syncDepartmentLeadGrants: vi.fn(async () => undefined),
  syncDepartmentDeputyGrants: vi.fn(async () => undefined),
}));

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

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelect(result: unknown) {
  selectResults = [result];
  selectCallIndex = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    return createChain(r);
  });
}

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

// ── Mock email sender (fire-and-forget) ───────────────────
vi.mock('@kairos/utils', async () => {
  const actual = await vi.importActual<typeof import('@kairos/utils')>('@kairos/utils');
  return {
    ...actual,
    sendJoinRequestReceivedEmail: vi.fn(() => Promise.resolve()),
    sendJoinRequestApprovedEmail: vi.fn(() => Promise.resolve()),
    sendJoinRequestRejectedEmail: vi.fn(() => Promise.resolve()),
    sendInterviewScheduledEmail: vi.fn(() => Promise.resolve()),
    sendOfferExtendedEmail: vi.fn(() => Promise.resolve()),
    sendProbationStartedEmail: vi.fn(() => Promise.resolve()),
    sendProbationPassedEmail: vi.fn(() => Promise.resolve()),
  };
});

// ── Fixtures ──────────────────────────────────────────────

const branchId = '220e8400-0000-0000-0000-000000000002';
const branchDeptId = '440e8400-0000-0000-0000-000000000004';
const memberId = '330e8400-0000-0000-0000-000000000003';
const departmentId = '550e8400-0000-0000-0000-000000000005';
const requestId = '660e8400-0000-0000-0000-000000000006';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
// RBAC Phase 4c: 'pastor' systemRole gone. Tests of the old branch-tier admin
// path now exercise a member with an explicit BranchAdmin grant.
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
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherAuth = { memberId: '000-other', email: 'other@test.com', systemRole: 'member' as const, branchId: 'other-branch', homeBranchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
// leaderAuth = a department leader scoped to branchDeptId.
const leaderAuth = {
  memberId: '000-leader',
  email: 'leader@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    { role: FunctionalRole.DepartmentLeader, scope: { kind: 'department' as const, id: branchDeptId }, branchId },
  ],
};

const sampleBranchDept = {
  id: branchDeptId,
  branchId,
  branchName: 'London Central',
  departmentId,
  departmentName: 'Choir',
  iconKey: 'music',
  leadMemberId: leaderAuth.memberId,
  leadFirstName: 'Lara',
  leadLastName: 'Lead',
  leadPhotoUrl: null,
  deputyMemberId: null,
  description: 'The choir',
  startDate: '2024-01-01',
  endDate: null,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sampleJoinRequest = {
  id: requestId,
  branchDepartmentId: branchDeptId,
  memberId: memberAuth.memberId,
  status: 'applied' as const,
  notes: 'I would like to join',
  reviewedBy: null,
  reviewedAt: null,
  reviewNotes: null,
  interviewScheduledAt: null as Date | null,
  interviewFormat: null as string | null,
  interviewLocation: null as string | null,
  interviewerOneId: null as string | null,
  interviewerTwoId: null as string | null,
  interviewOutcome: 'pending' as string,
  interviewNotes: null as string | null,
  offeredAt: null as Date | null,
  offerExpiresAt: null as Date | null,
  offerMessage: null as string | null,
  offerRespondedAt: null as Date | null,
  offerResponse: null as string | null,
  probationDays: null as number | null,
  probationStartDate: null as string | null,
  probationEndDate: null as string | null,
  probationOutcome: 'pending' as string,
  probationNotes: null as string | null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

import {
  listGlobalDepartments,
  createGlobalDepartment,
  updateGlobalDepartment,
  listBranchDepartments,
  getBranchDepartment,
  createBranchDepartment,
  updateBranchDepartment,
  deactivateBranchDepartment,
  listDepartmentMembers,
  resolveDepartmentRosterAccess,
  addDepartmentMember,
  removeDepartmentMember,
  createJoinRequest,
  listJoinRequests,
  scheduleJoinRequestInterview,
  recordJoinRequestInterview,
  extendJoinRequestOffer,
  respondToJoinRequestOffer,
  withdrawJoinRequest,
  rejectJoinRequest,
  evaluateJoinRequestProbation,
  listMyDepartments,
} from './service';

// ── Global catalogue ──────────────────────────────────────

describe('listGlobalDepartments', () => {
  it('returns active global departments', async () => {
    setupSelect([{ id: departmentId, departmentName: 'Choir' }]);
    const result = await listGlobalDepartments(mockDb);
    expect(result).toHaveLength(1);
  });
});

describe('createGlobalDepartment', () => {
  it('creates a new global department for admin', async () => {
    setupSelect([]); // name uniqueness check — empty
    setupInsert([{ id: departmentId, departmentName: 'Drama' }]);
    const result = await createGlobalDepartment(mockDb, adminAuth, { departmentName: 'Drama' });
    expect(result.id).toBe(departmentId);
  });

  it('throws ForbiddenError for non-admin', async () => {
    await expect(
      createGlobalDepartment(mockDb, pastorAuth, { departmentName: 'Drama' }),
    ).rejects.toThrow('Only admins can create global departments');
  });

  it('throws ConflictError if name exists', async () => {
    setupSelect([{ id: departmentId }]);
    await expect(
      createGlobalDepartment(mockDb, adminAuth, { departmentName: 'Choir' }),
    ).rejects.toThrow('Department with this name already exists');
  });
});

describe('updateGlobalDepartment', () => {
  it('updates for admin', async () => {
    setupUpdate([{ id: departmentId, departmentName: 'Updated' }]);
    const result = await updateGlobalDepartment(mockDb, adminAuth, departmentId, {
      departmentName: 'Updated',
    });
    expect(result.departmentName).toBe('Updated');
  });

  it('throws ForbiddenError for non-admin', async () => {
    await expect(
      updateGlobalDepartment(mockDb, pastorAuth, departmentId, {}),
    ).rejects.toThrow('Only admins can update global departments');
  });

  it('throws NotFoundError if not found', async () => {
    setupUpdate([]);
    await expect(
      updateGlobalDepartment(mockDb, adminAuth, departmentId, {}),
    ).rejects.toThrow('Department not found');
  });
});

// ── listBranchDepartments ─────────────────────────────────

describe('listBranchDepartments', () => {
  it('returns paginated list for admin', async () => {
    setupSelectSequence([sampleBranchDept], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([sampleBranchDept]);
    expect(result.meta.total).toBe(1);
  });

  // ── Recruitment volume is leader information ──────────────
  //
  // Every signed-in member can list the departments in their branch, so a
  // count left in the response body is readable from the network tab whether
  // or not a screen draws it. Hiding it in the UI would not have fixed it.

  it('strips the pending-applicant count for a plain member', async () => {
    const row = { ...sampleBranchDept, pendingJoinRequestCount: 7 };
    setupSelectSequence([row], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.data[0]).not.toHaveProperty('pendingJoinRequestCount');
    // The rest of the row still comes through; only the queue is withheld.
    expect(result.data[0]).toMatchObject({ departmentName: 'Choir' });
  });

  it('keeps the count for the leader of that department', async () => {
    // Per row, not per request: a lead needs their own queue on the list.
    const row = { ...sampleBranchDept, pendingJoinRequestCount: 7 };
    setupSelectSequence([row], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data[0]).toHaveProperty('pendingJoinRequestCount', 7);
  });

  it('withholds the count from a leader of a DIFFERENT department', async () => {
    const otherDept = {
      ...sampleBranchDept,
      id: 'another-branch-dept',
      pendingJoinRequestCount: 7,
    };
    setupSelectSequence([otherDept], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data[0]).not.toHaveProperty('pendingJoinRequestCount');
  });

  it('keeps the count for an admin', async () => {
    const row = { ...sampleBranchDept, pendingJoinRequestCount: 7 };
    setupSelectSequence([row], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data[0]).toHaveProperty('pendingJoinRequestCount', 7);
  });

  it('scopes to branch for regular members', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const result = await listBranchDepartments(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([]);
  });

  it('scopes leaders to departments they lead or co-lead', async () => {
    setupSelectSequence([sampleBranchDept], [{ value: 1 }]);
    const result = await listBranchDepartments(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([sampleBranchDept]);
  });

  it('returns empty list for a leader who leads no department (e.g. fellowship-only leader)', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const otherLeader = { memberId: 'other-leader', email: 'x@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
    const result = await listBranchDepartments(mockDb, otherLeader, { page: 1, limit: 20 });
    expect(result.data).toEqual([]);
  });
});

// ── getBranchDepartment ───────────────────────────────────

describe('getBranchDepartment', () => {
  it('returns dept for admin', async () => {
    setupSelect([sampleBranchDept]);
    const result = await getBranchDepartment(mockDb, adminAuth, branchDeptId);
    expect(result.departmentName).toBe('Choir');
  });

  it('throws NotFoundError if not found', async () => {
    setupSelect([]);
    await expect(getBranchDepartment(mockDb, adminAuth, 'bad-id')).rejects.toThrow('Department not found');
  });

  it('throws ForbiddenError for member in different branch', async () => {
    setupSelect([sampleBranchDept]);
    await expect(getBranchDepartment(mockDb, otherAuth, branchDeptId)).rejects.toThrow(
      'This department belongs to a different branch',
    );
  });
});

// ── createBranchDepartment ────────────────────────────────

describe('createBranchDepartment', () => {
  const createData = {
    branchId,
    departmentId,
    leadMemberId: leaderAuth.memberId,
  };

  it('creates dept and auto-adds lead as member', async () => {
    // 1) branch, 2) global dept, 3) lead member, 4) one-active check
    setupSelectSequence(
      [{ id: branchId }],
      [{ id: departmentId }],
      [{ id: leaderAuth.memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [],
    );
    let insertCount = 0;
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
      insertCount++;
      return createChain(insertCount === 1 ? [{ id: branchDeptId, ...createData }] : [{ id: 'dm-1' }]);
    });

    const result = await createBranchDepartment(mockDb, adminAuth, createData);
    expect(result.id).toBe(branchDeptId);
    expect(mockDb.insert).toHaveBeenCalledTimes(2); // branch_departments + lead auto-add
  });

  it('also adds deputy when provided', async () => {
    const withDeputy = { ...createData, deputyMemberId: '000-deputy' };
    // 1) branch, 2) global dept, 3) lead, 4) deputy, 5) one-active
    setupSelectSequence(
      [{ id: branchId }],
      [{ id: departmentId }],
      [{ id: leaderAuth.memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [{ id: '000-deputy', homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [],
    );
    let insertCount = 0;
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
      insertCount++;
      return createChain(insertCount === 1 ? [{ id: branchDeptId, ...withDeputy }] : [{ id: 'dm' }]);
    });
    const result = await createBranchDepartment(mockDb, adminAuth, withDeputy);
    expect(result.id).toBe(branchDeptId);
    expect(mockDb.insert).toHaveBeenCalledTimes(3); // dept + lead + deputy
  });

  it('throws ForbiddenError for member', async () => {
    await expect(
      createBranchDepartment(mockDb, memberAuth, createData),
    ).rejects.toThrow('You can only create departments in a branch you administer');
  });

  it('throws ValidationError if branch not found', async () => {
    setupSelect([]);
    await expect(
      createBranchDepartment(mockDb, adminAuth, createData),
    ).rejects.toThrow('Branch not found');
  });

  it('throws ValidationError if global dept not found', async () => {
    setupSelectSequence([{ id: branchId }], []);
    await expect(
      createBranchDepartment(mockDb, adminAuth, createData),
    ).rejects.toThrow('Department not found');
  });

  it('throws ValidationError if lead member not in same branch', async () => {
    setupSelectSequence(
      [{ id: branchId }],
      [{ id: departmentId }],
      [{ id: leaderAuth.memberId, homeBranchId: 'other-branch', secondaryBranchId: null, isAtSecondaryBranch: false }],
    );
    await expect(
      createBranchDepartment(mockDb, adminAuth, createData),
    ).rejects.toThrow('Lead member must belong to the same branch');
  });

  it('throws ValidationError when deputy equals lead', async () => {
    setupSelectSequence(
      [{ id: branchId }],
      [{ id: departmentId }],
      [{ id: leaderAuth.memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
    );
    await expect(
      createBranchDepartment(mockDb, adminAuth, { ...createData, deputyMemberId: leaderAuth.memberId }),
    ).rejects.toThrow('Deputy must be different from lead');
  });

  it('throws ConflictError if dept already active in branch', async () => {
    setupSelectSequence(
      [{ id: branchId }],
      [{ id: departmentId }],
      [{ id: leaderAuth.memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [{ id: 'existing' }],
    );
    await expect(
      createBranchDepartment(mockDb, adminAuth, createData),
    ).rejects.toThrow('already has an active instance');
  });
});

// ── updateBranchDepartment ────────────────────────────────

describe('updateBranchDepartment', () => {
  it('updates for admin', async () => {
    setupSelect([sampleBranchDept]);
    setupUpdate([{ ...sampleBranchDept, description: 'Updated' }]);
    const result = await updateBranchDepartment(mockDb, adminAuth, branchDeptId, {
      description: 'Updated',
    });
    expect(result.description).toBe('Updated');
  });

  it('allows lead to update non-leadership fields', async () => {
    setupSelect([sampleBranchDept]);
    setupUpdate([{ ...sampleBranchDept, description: 'Lead-edited' }]);
    const result = await updateBranchDepartment(mockDb, leaderAuth, branchDeptId, {
      description: 'Lead-edited',
    });
    expect(result.description).toBe('Lead-edited');
  });

  it('throws ForbiddenError when lead tries to change leadership', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      updateBranchDepartment(mockDb, leaderAuth, branchDeptId, { leadMemberId: '000-other' }),
    ).rejects.toThrow('Only branch admins can change department leadership');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      updateBranchDepartment(mockDb, memberAuth, branchDeptId, { description: 'x' }),
    ).rejects.toThrow('Only department leads or above');
  });
});

// ── deactivateBranchDepartment ────────────────────────────

describe('deactivateBranchDepartment', () => {
  it('soft-deletes dept and cascades members', async () => {
    setupSelect([sampleBranchDept]);
    let updateCount = 0;
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      updateCount++;
      return createChain(updateCount === 2 ? [{ ...sampleBranchDept, isActive: false }] : undefined);
    });
    const result = await deactivateBranchDepartment(mockDb, adminAuth, branchDeptId);
    expect(result.isActive).toBe(false);
    expect(mockDb.update).toHaveBeenCalledTimes(2);
  });

  it('throws ForbiddenError for regular member', async () => {
    // The department is in the member's own branch, so the load and the
    // branch-read guard both pass; the branch-WRITE check is what refuses.
    setupSelect([sampleBranchDept]);
    await expect(
      deactivateBranchDepartment(mockDb, memberAuth, branchDeptId),
    ).rejects.toThrow('You can only manage departments in a branch you administer');
  });
});

// ── listDepartmentMembers ─────────────────────────────────

describe('listDepartmentMembers', () => {
  it('returns full PII (email + phone) for admin', async () => {
    const memberRows = [{ id: 'dm-1', memberFirstName: 'Jane', memberLastName: 'Doe', memberEmail: 'jane@test.com', memberPhone: '555-0100' }];
    setupSelectSequence([sampleBranchDept], memberRows);
    const result = await listDepartmentMembers(mockDb, adminAuth, branchDeptId);
    expect(result).toEqual(memberRows);
  });

  it('returns full PII for the department lead', async () => {
    const memberRows = [{ id: 'dm-1', memberFirstName: 'Jane', memberLastName: 'Doe', memberEmail: 'jane@test.com', memberPhone: '555-0100' }];
    setupSelectSequence([sampleBranchDept], memberRows);
    const result = await listDepartmentMembers(mockDb, leaderAuth, branchDeptId);
    expect(result).toEqual(memberRows);
  });

  /**
   * A peer sees who is on the team and nothing about them.
   *
   * The previous projection nulled three named fields — email, phone, nbStage
   * — and shipped everything else the query selected. `notes` was in that
   * remainder, and on a department membership it is written only by a holder
   * of `department:write`, which makes it leadership commentary about a
   * member that every teammate could read. `joinDate` and `membershipStatus`
   * went out too, so a peer could see who was on probation.
   *
   * So the projection is an allowlist now, and this test asserts the shape
   * rather than a list of nulls: a field added to the roster query later is
   * withheld by default instead of leaking until somebody notices.
   */
  it('narrows a peer to name and avatar, withholding notes and probation', async () => {
    const memberRows = [
      {
        id: 'dm-1',
        branchDepartmentId: branchDeptId,
        memberId: 'other-member',
        memberFirstName: 'Jane',
        memberLastName: 'Doe',
        memberPhotoUrl: null,
        isActive: true,
        memberEmail: 'jane@test.com',
        memberPhone: '555-0100',
        joinDate: '2026-01-05',
        notes: 'Struggling with punctuality — review in March',
        membershipStatus: 'probation',
        nbStage: 'Stage 2',
      },
    ];
    // 1) getBranchDepartment, 2) check active membership, 3) roster query
    setupSelectSequence([sampleBranchDept], [{ id: 'dm-1' }], memberRows);
    const result = await listDepartmentMembers(mockDb, memberAuth, branchDeptId);

    expect(result).toEqual([
      {
        id: 'dm-1',
        branchDepartmentId: branchDeptId,
        memberId: 'other-member',
        memberFirstName: 'Jane',
        memberLastName: 'Doe',
        memberPhotoUrl: null,
        isActive: true,
      },
    ]);
    // Absent, not null: a reader must not be able to confuse "not sent to you"
    // with "not recorded".
    expect(result[0]).not.toHaveProperty('notes');
    expect(result[0]).not.toHaveProperty('memberPhone');
    expect(result[0]).not.toHaveProperty('membershipStatus');
    expect(result[0]).not.toHaveProperty('nbStage');
  });

  /**
   * You are a peer to everyone else and entitled to your own record. "My
   * department" reads the caller's own row off this list to show their join
   * date and probation status, so narrowing it would hide a member's own
   * membership from them.
   */
  it("returns the caller's own row whole, even to a peer", async () => {
    const memberRows = [
      {
        id: 'dm-self',
        branchDepartmentId: branchDeptId,
        memberId,
        memberFirstName: 'Me',
        memberLastName: 'Myself',
        memberPhotoUrl: null,
        isActive: true,
        joinDate: '2026-02-01',
        membershipStatus: 'probation',
        notes: null,
      },
    ];
    setupSelectSequence([sampleBranchDept], [{ id: 'dm-self' }], memberRows);
    const result = await listDepartmentMembers(mockDb, memberAuth, branchDeptId);

    expect(result[0]).toMatchObject({ joinDate: '2026-02-01', membershipStatus: 'probation' });
  });

  it('returns empty for non-member', async () => {
    setupSelectSequence([sampleBranchDept], []);
    const result = await listDepartmentMembers(mockDb, memberAuth, branchDeptId);
    expect(result).toEqual([]);
  });
});

// ── addDepartmentMember ───────────────────────────────────

describe('addDepartmentMember', () => {
  it('adds member to dept', async () => {
    // 1) getBranchDepartment, 2) member lookup, 3) duplicate check, 4) cap count, 5) prior membership check
    setupSelectSequence(
      [sampleBranchDept],
      [{ id: memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [],
      [{ value: 0 }],
      [],
    );
    setupInsert([{ id: 'dm-new', branchDepartmentId: branchDeptId, memberId }]);
    const result = await addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId });
    expect(result.memberId).toBe(memberId);
  });

  it('reactivates prior membership instead of inserting new', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [{ id: memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [],
      [{ value: 0 }],
      [{ id: 'prior-dm' }],
    );
    setupUpdate([{ id: 'prior-dm', isActive: true }]);
    const result = await addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId });
    expect(result.id).toBe('prior-dm');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      addDepartmentMember(mockDb, memberAuth, branchDeptId, { memberId }),
    ).rejects.toThrow('Only department leads or above');
  });

  it('throws NotFoundError if member not found', async () => {
    setupSelectSequence([sampleBranchDept], []);
    await expect(
      addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId: 'bad' }),
    ).rejects.toThrow('Member not found');
  });

  it('throws ValidationError if different branch', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [{ id: memberId, homeBranchId: 'other-branch', secondaryBranchId: null, isAtSecondaryBranch: false }],
    );
    await expect(
      addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId }),
    ).rejects.toThrow('same branch');
  });

  it('throws ConflictError if already active member', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [{ id: memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [{ id: 'existing-dm' }],
    );
    await expect(
      addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId }),
    ).rejects.toThrow('already in this department');
  });

  it('throws ConflictError when at max-departments cap', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [{ id: memberId, homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false }],
      [],
      [{ value: 2 }],
    );
    await expect(
      addDepartmentMember(mockDb, adminAuth, branchDeptId, { memberId }),
    ).rejects.toThrow('already in 2 departments');
  });
});

// ── removeDepartmentMember ────────────────────────────────

describe('removeDepartmentMember', () => {
  it('soft-removes member', async () => {
    setupSelect([sampleBranchDept]);
    setupUpdate([{ id: 'dm-1', isActive: false }]);
    const result = await removeDepartmentMember(mockDb, adminAuth, branchDeptId, memberId);
    expect(result.isActive).toBe(false);
  });

  it('refuses to remove the lead', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      removeDepartmentMember(mockDb, adminAuth, branchDeptId, leaderAuth.memberId),
    ).rejects.toThrow('Cannot remove the department lead');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      removeDepartmentMember(mockDb, memberAuth, branchDeptId, memberId),
    ).rejects.toThrow('Only department leads or above');
  });

  it('throws NotFoundError when no active membership', async () => {
    setupSelect([sampleBranchDept]);
    setupUpdate([]);
    await expect(
      removeDepartmentMember(mockDb, adminAuth, branchDeptId, memberId),
    ).rejects.toThrow('Department member not found');
  });
});

// ── createJoinRequest ─────────────────────────────────────

/**
 * The smallest application the schema accepts. The declaration and the
 * printed signature are mandatory, so the error-path tests still have to
 * supply them to reach the check they are actually exercising.
 */
const VALID_APPLICATION = {
  declarationAccepted: true,
  signatureName: 'M Applicant',
} as const;

describe('createJoinRequest', () => {
  const sampleApplicant = {
    homeBranchId: branchId,
    secondaryBranchId: null,
    isAtSecondaryBranch: false,
  };

  it('creates a request for a member', async () => {
    // 1) getBranchDept, 2) applicant branch, 3) active check, 4) pending check, 5) cap count, 6) requester email
    setupSelectSequence(
      [sampleBranchDept],
      [sampleApplicant],
      [],
      [],
      [{ value: 0 }],
      [{ email: memberAuth.email, firstName: 'M' }],
    );
    setupInsert([sampleJoinRequest]);
    const result = await createJoinRequest(mockDb, memberAuth, branchDeptId, {
      notes: 'x',
      declarationAccepted: true,
      signatureName: 'M Applicant',
    });
    expect(result).toEqual(sampleJoinRequest);
  });

  it('stamps the declaration and signature server-side, from one instant', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [sampleApplicant],
      [],
      [],
      [{ value: 0 }],
      [{ email: memberAuth.email, firstName: 'M' }],
    );
    setupInsert([sampleJoinRequest]);
    setupUpdate();

    await createJoinRequest(mockDb, memberAuth, branchDeptId, {
      experience: 'Two years on the media desk',
      declarationAccepted: true,
      signatureName: 'M Applicant',
    });

    const insertChain = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    const values = insertChain.values.mock.calls[0]![0];

    expect(values.experience).toBe('Two years on the media desk');
    expect(values.signatureName).toBe('M Applicant');
    expect(values.declarationAcceptedAt).toBeInstanceOf(Date);
    expect(values.signatureDate).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    // The whole point of stamping both from one `new Date()`: the day the
    // declaration was accepted and the day it was signed cannot disagree.
    expect(values.signatureDate).toBe(
      (values.declarationAcceptedAt as Date).toISOString().slice(0, 10),
    );
  });

  it('writes a supplied profession onto the member, not into the request', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [sampleApplicant],
      [],
      [],
      [{ value: 0 }],
      [{ email: memberAuth.email, firstName: 'M' }],
    );
    setupInsert([sampleJoinRequest]);
    setupUpdate();

    await createJoinRequest(mockDb, memberAuth, branchDeptId, {
      profession: 'Radiographer',
      declarationAccepted: true,
      signatureName: 'M Applicant',
    });

    const insertChain = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    expect(insertChain.values.mock.calls[0]![0]).not.toHaveProperty('profession');

    const updateChain = (mockDb.update as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    expect(updateChain.set.mock.calls[0]![0]).toMatchObject({ profession: 'Radiographer' });
  });

  it('leaves the member row alone when no profession is supplied', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [sampleApplicant],
      [],
      [],
      [{ value: 0 }],
      [{ email: memberAuth.email, firstName: 'M' }],
    );
    setupInsert([sampleJoinRequest]);
    setupUpdate();

    await createJoinRequest(mockDb, memberAuth, branchDeptId, VALID_APPLICATION);

    expect(mockDb.update as ReturnType<typeof vi.fn>).not.toHaveBeenCalled();
  });

  it('throws ForbiddenError when applicant is in a different branch', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [{ ...sampleApplicant, homeBranchId: 'other-branch' }],
    );
    await expect(
      createJoinRequest(mockDb, memberAuth, branchDeptId, VALID_APPLICATION),
    ).rejects.toThrow('You can only join departments in your own branch');
  });

  it('throws ConflictError when already a member', async () => {
    setupSelectSequence([sampleBranchDept], [sampleApplicant], [{ id: 'existing-dm' }]);
    await expect(
      createJoinRequest(mockDb, memberAuth, branchDeptId, VALID_APPLICATION),
    ).rejects.toThrow('You are already a member of this department');
  });

  it('throws ConflictError when pending request exists', async () => {
    setupSelectSequence([sampleBranchDept], [sampleApplicant], [], [sampleJoinRequest]);
    await expect(
      createJoinRequest(mockDb, memberAuth, branchDeptId, VALID_APPLICATION),
    ).rejects.toThrow('open application');
  });

  it('throws ConflictError when at max-departments cap', async () => {
    setupSelectSequence([sampleBranchDept], [sampleApplicant], [], [], [{ value: 2 }]);
    await expect(
      createJoinRequest(mockDb, memberAuth, branchDeptId, VALID_APPLICATION),
    ).rejects.toThrow('already in 2 departments');
  });
});

// ── listJoinRequests ──────────────────────────────────────

describe('listJoinRequests', () => {
  it('returns pending requests for lead', async () => {
    const requests = [{ ...sampleJoinRequest, memberFirstName: 'Jane' }];
    setupSelectSequence([sampleBranchDept], requests);
    const result = await listJoinRequests(mockDb, leaderAuth, branchDeptId);
    expect(result).toEqual(requests);
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      listJoinRequests(mockDb, memberAuth, branchDeptId),
    ).rejects.toThrow('Only department leads or above');
  });
});

// ── Recruitment state machine ─────────────────────────────

const interviewerOne = { id: 'int-1', isActive: true, isAtSecondaryBranch: false, homeBranchId: branchId, secondaryBranchId: null };

describe('scheduleJoinRequestInterview', () => {
  it('transitions applied → interview_scheduled and persists interviewer + format', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [sampleJoinRequest],          // loadJoinRequest expects 'applied' — sample is 'applied'
      [interviewerOne],             // interviewer 1 lookup
      [{ email: 'm@x', firstName: 'M' }], // requester email
    );
    setupUpdate([{ ...sampleJoinRequest, status: 'interview_scheduled' }]);
    const result = await scheduleJoinRequestInterview(mockDb, adminAuth, branchDeptId, requestId, {
      interviewScheduledAt: new Date().toISOString(),
      interviewFormat: 'in_person',
      interviewerOneId: 'int-1',
    });
    expect(result.status).toBe('interview_scheduled');
  });

  it('rejects when interviewers are not distinct', async () => {
    setupSelectSequence([sampleBranchDept], [sampleJoinRequest]);
    await expect(
      scheduleJoinRequestInterview(mockDb, adminAuth, branchDeptId, requestId, {
        interviewScheduledAt: new Date().toISOString(),
        interviewFormat: 'in_person',
        interviewerOneId: 'int-1',
        interviewerTwoId: 'int-1',
      }),
    ).rejects.toThrow('Interviewers must be distinct');
  });

  it('forbids non-leader', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      scheduleJoinRequestInterview(mockDb, memberAuth, branchDeptId, requestId, {
        interviewScheduledAt: new Date().toISOString(),
        interviewFormat: 'in_person',
        interviewerOneId: 'int-1',
      }),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('recordJoinRequestInterview', () => {
  it('transitions interview_scheduled → interviewed with outcome', async () => {
    const scheduled = { ...sampleJoinRequest, status: 'interview_scheduled' as const };
    setupSelectSequence([sampleBranchDept], [scheduled]);
    setupUpdate([{ ...scheduled, status: 'interviewed', interviewOutcome: 'pass' }]);
    const result = await recordJoinRequestInterview(mockDb, adminAuth, branchDeptId, requestId, {
      interviewOutcome: 'pass',
    });
    expect(result.status).toBe('interviewed');
    expect(result.interviewOutcome).toBe('pass');
  });

  it('rejects when source state is wrong', async () => {
    setupSelectSequence([sampleBranchDept], [sampleJoinRequest]); // sample is 'applied'
    await expect(
      recordJoinRequestInterview(mockDb, adminAuth, branchDeptId, requestId, {
        interviewOutcome: 'pass',
      }),
    ).rejects.toThrow();
  });
});

describe('extendJoinRequestOffer', () => {
  it('transitions interviewed (pass) → offered with branch default probation', async () => {
    const interviewed = { ...sampleJoinRequest, status: 'interviewed' as const, interviewOutcome: 'pass' };
    setupSelectSequence(
      [{ ...sampleBranchDept, probationDays: 30 }],
      [interviewed],
      [{ email: 'm@x', firstName: 'M' }],
    );
    setupUpdate([{ ...interviewed, status: 'offered', probationDays: 30 }]);
    const result = await extendJoinRequestOffer(mockDb, adminAuth, branchDeptId, requestId, {});
    expect(result.status).toBe('offered');
    expect(result.probationDays).toBe(30);
  });

  it('refuses to offer when interview outcome is not pass', async () => {
    const interviewed = { ...sampleJoinRequest, status: 'interviewed' as const, interviewOutcome: 'fail' };
    setupSelectSequence([sampleBranchDept], [interviewed]);
    await expect(
      extendJoinRequestOffer(mockDb, adminAuth, branchDeptId, requestId, {}),
    ).rejects.toThrow();
  });
});

describe('respondToJoinRequestOffer', () => {
  it('member accepts → probation status + dept_member insert', async () => {
    const offered = {
      ...sampleJoinRequest,
      status: 'offered' as const,
      offeredAt: new Date(),
      offerExpiresAt: null,
      probationDays: 28,
    };
    setupSelectSequence(
      [sampleBranchDept],
      [offered],
      [{ value: 0 }],            // cap re-check
      [],                        // existing dept_member lookup — none
      [{ email: 'm@x', firstName: 'M' }], // probation started email
    );
    setupUpdate([{ ...offered, status: 'probation' }]);
    setupInsert([{ id: 'dm-new' }]);
    const result = await respondToJoinRequestOffer(mockDb, memberAuth, branchDeptId, requestId, {
      offerResponse: 'accepted',
    });
    expect(result.status).toBe('probation');
    expect(mockDb.insert).toHaveBeenCalled();
  });

  it('member declines → status rejected with offerResponse declined', async () => {
    const offered = { ...sampleJoinRequest, status: 'offered' as const, offerExpiresAt: null };
    setupSelectSequence([sampleBranchDept], [offered]);
    setupUpdate([{ ...offered, status: 'rejected', offerResponse: 'declined' }]);
    const result = await respondToJoinRequestOffer(mockDb, memberAuth, branchDeptId, requestId, {
      offerResponse: 'declined',
    });
    expect(result.status).toBe('rejected');
    expect(result.offerResponse).toBe('declined');
  });

  it('rejects when caller is not the requesting member', async () => {
    setupSelectSequence([sampleBranchDept], [{ ...sampleJoinRequest, status: 'offered' }]);
    await expect(
      respondToJoinRequestOffer(mockDb, otherAuth, branchDeptId, requestId, { offerResponse: 'accepted' }),
    ).rejects.toThrow();
  });
});

describe('withdrawJoinRequest', () => {
  it('member withdraws from applied state', async () => {
    setupSelectSequence([sampleBranchDept], [sampleJoinRequest]);
    setupUpdate([{ ...sampleJoinRequest, status: 'withdrawn' }]);
    const result = await withdrawJoinRequest(mockDb, memberAuth, branchDeptId, requestId);
    expect(result.status).toBe('withdrawn');
  });

  it('forbids other members from withdrawing on their behalf', async () => {
    setupSelectSequence([sampleBranchDept], [sampleJoinRequest]);
    await expect(
      withdrawJoinRequest(mockDb, otherAuth, branchDeptId, requestId),
    ).rejects.toThrow();
  });
});

describe('rejectJoinRequest', () => {
  it('lead rejects an applied request and emails requester', async () => {
    setupSelectSequence(
      [sampleBranchDept],
      [sampleJoinRequest],
      [{ email: 'm@x', firstName: 'M' }],
    );
    setupUpdate([{ ...sampleJoinRequest, status: 'rejected' }]);
    const result = await rejectJoinRequest(mockDb, adminAuth, branchDeptId, requestId, { reviewNotes: 'no fit' });
    expect(result.status).toBe('rejected');
  });

  it('forbids regular member from rejecting', async () => {
    setupSelect([sampleBranchDept]);
    await expect(
      rejectJoinRequest(mockDb, memberAuth, branchDeptId, requestId, {}),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('evaluateJoinRequestProbation', () => {
  it('passes probation → status active, dept_member promoted', async () => {
    const probation = { ...sampleJoinRequest, status: 'probation' as const };
    setupSelectSequence(
      [sampleBranchDept],
      [probation],
      [{ email: 'm@x', firstName: 'M' }],
    );
    let updCount = 0;
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      updCount++;
      return createChain(updCount === 1 ? [{ ...probation, status: 'active' }] : undefined);
    });
    const result = await evaluateJoinRequestProbation(mockDb, adminAuth, branchDeptId, requestId, {
      probationOutcome: 'passed',
    });
    expect(result.status).toBe('active');
    expect(updCount).toBe(2); // request status + dept_member promote
  });

  it('fails probation → status probation_failed, dept_member deactivated', async () => {
    const probation = { ...sampleJoinRequest, status: 'probation' as const };
    setupSelectSequence(
      [sampleBranchDept],
      [probation],
      [{ email: 'm@x', firstName: 'M' }],
    );
    let updCount = 0;
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      updCount++;
      return createChain(updCount === 1 ? [{ ...probation, status: 'probation_failed' }] : undefined);
    });
    const result = await evaluateJoinRequestProbation(mockDb, adminAuth, branchDeptId, requestId, {
      probationOutcome: 'failed',
    });
    expect(result.status).toBe('probation_failed');
    expect(updCount).toBe(2);
  });
});

// ── listMyDepartments ─────────────────────────────────────

describe('listMyDepartments', () => {
  it('returns active departments for the current member', async () => {
    const rows = [{ id: branchDeptId, departmentName: 'Choir' }];
    setupSelect(rows);
    const result = await listMyDepartments(mockDb, memberAuth);
    expect(result).toEqual(rows);
  });
});

// ── Phase 4: scope-aware leader writes ────────────────────
//
// A `leader` who technically leads multiple departments but logs in with
// scope=department:D1 should ONLY act on D1. Same pattern as fellowships.

describe('scope-aware leader writes', () => {
  const otherBranchDeptId = '110e8400-0000-0000-0000-000000000099';

  it('allows a department-scoped lead to add a member to their scoped department', async () => {
    const scopedLeadAuth = {
      ...leaderAuth,
      scope: { kind: 'department' as const, id: branchDeptId },
    };
    // getBranchDepartment, then member lookup, then duplicate check, then
    // active-count check, then prior-membership check, then insert.
    setupSelectSequence(
      [sampleBranchDept],
      [{
        id: memberAuth.memberId,
        homeBranchId: branchId,
        secondaryBranchId: null,
        isAtSecondaryBranch: false,
      }],
      [], // no duplicate active
      [{ value: 0 }], // active dept count
      [], // no prior membership
    );
    setupInsert([{ id: 'dm-1' }]);
    const result = await addDepartmentMember(mockDb, scopedLeadAuth, branchDeptId, {
      memberId: memberAuth.memberId,
    });
    expect(result).toBeDefined();
  });

  it('rejects a department-scoped lead writing to a DIFFERENT department they lead', async () => {
    const scopedLeadAuth = {
      ...leaderAuth,
      scope: { kind: 'department' as const, id: branchDeptId },
    };
    // The other dept lists the same person as lead — without scope they'd
    // pass; with scope they must be rejected.
    const otherBranchDept = { ...sampleBranchDept, id: otherBranchDeptId };
    setupSelect([otherBranchDept]);
    await expect(
      addDepartmentMember(mockDb, scopedLeadAuth, otherBranchDeptId, {
        memberId: memberAuth.memberId,
      }),
    ).rejects.toThrow(/outside your current department scope/);
  });

  it('admins ignore scope (system role overrides per-entity narrowing)', async () => {
    const scopedAdminAuth = {
      ...adminAuth,
      scope: { kind: 'department' as const, id: otherBranchDeptId },
    };
    setupSelectSequence(
      [sampleBranchDept],
      [{
        id: memberAuth.memberId,
        homeBranchId: branchId,
        secondaryBranchId: null,
        isAtSecondaryBranch: false,
      }],
      [],
      [{ value: 0 }],
      [],
    );
    setupInsert([{ id: 'dm-1' }]);
    const result = await addDepartmentMember(mockDb, scopedAdminAuth, branchDeptId, {
      memberId: memberAuth.memberId,
    });
    expect(result).toBeDefined();
  });
});

// ── Branch scoping: a grant is effective only where it was granted ─────────
//
// `getBranchDepartment` is this module's load-and-authorize helper: a dozen
// service functions call it before a write, so scoping its `enforceBranchScope`
// closes all of them at once. `enforceLeaderOrAbove` is the second gate and
// changes on a different target — it used to pass for a caller holding
// `branch:read` over ANY branch, including over a department in the caller's
// own home branch that they hold no grant for.
//
// HOME is the caller's home branch, GRANTED the one branch they hold a grant
// over, FOREIGN a third branch held by nobody.

const HOME_BRANCH = '220e8400-0000-0000-0000-0000000000a1';
const GRANTED_BRANCH = '220e8400-0000-0000-0000-0000000000a2';
const FOREIGN_BRANCH = '220e8400-0000-0000-0000-0000000000a3';
const NOT_THE_CALLER = '000-somebody-else';

const grantElsewhereAuth = grantedElsewhere({
  home: HOME_BRANCH,
  granted: GRANTED_BRANCH,
});

function deptIn(branch: string, overrides: Record<string, unknown> = {}) {
  return {
    ...sampleBranchDept,
    branchId: branch,
    leadMemberId: NOT_THE_CALLER,
    deputyMemberId: null,
    ...overrides,
  };
}

describe('departments: a grant is effective only where it was granted', () => {
  it('getBranchDepartment refuses a department in a branch the caller holds no grant over', async () => {
    setupSelect([deptIn(FOREIGN_BRANCH)]);
    await expect(
      getBranchDepartment(mockDb, grantElsewhereAuth, branchDeptId),
    ).rejects.toThrow('This department belongs to a different branch');
  });

  it('getBranchDepartment allows the branch the grant names', async () => {
    setupSelect([deptIn(GRANTED_BRANCH)]);
    await expect(
      getBranchDepartment(mockDb, grantElsewhereAuth, branchDeptId),
    ).resolves.toMatchObject({ branchId: GRANTED_BRANCH });
  });

  it("updateBranchDepartment refuses a department in the caller's OWN branch when the grant is elsewhere", async () => {
    setupSelect([deptIn(HOME_BRANCH)]);
    setupUpdate([deptIn(HOME_BRANCH)]);
    await expect(
      updateBranchDepartment(mockDb, grantElsewhereAuth, branchDeptId, { description: 'x' }),
    ).rejects.toThrow('Only department leads or above');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it("updateBranchDepartment still allows the department's own lead", async () => {
    const leadInHome = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('department', branchDeptId, HOME_BRANCH)],
    });
    setupSelect([deptIn(HOME_BRANCH, { leadMemberId: leadInHome.memberId })]);
    setupUpdate([deptIn(HOME_BRANCH, { leadMemberId: leadInHome.memberId })]);
    await expect(
      updateBranchDepartment(mockDb, leadInHome, branchDeptId, { description: 'x' }),
    ).resolves.toBeDefined();
  });
});

// ── Group C: cross-branch writes ───────────────────────────────────────────
//
// `createBranchDepartment` validated only that the target branch row EXISTS,
// never that the caller held anything over it, so a Branch Data Admin for one
// branch could stand up a department in any branch in the church.
// `deactivateBranchDepartment` gated on a scope-less `branch:read`.

const groupCCreateData = {
  branchId: HOME_BRANCH,
  departmentId,
  leadMemberId: leaderAuth.memberId,
};

const DEPT_CREATE_REFUSAL = 'You can only create departments in a branch you administer';
const DEPT_MANAGE_REFUSAL = 'You can only manage departments in a branch you administer';
const DEPT_READ_REFUSAL = 'This department belongs to a different branch';

type DeptWriteCase = [string, 'HOME' | 'FOREIGN', string, (auth: AuthContext) => Promise<unknown>];

const GROUP_C_DEPT_CASES: DeptWriteCase[] = [
  ['createBranchDepartment', 'HOME', DEPT_CREATE_REFUSAL, (a) =>
    createBranchDepartment(mockDb, a, { ...groupCCreateData, branchId: HOME_BRANCH })],
  ['createBranchDepartment', 'FOREIGN', DEPT_CREATE_REFUSAL, (a) =>
    createBranchDepartment(mockDb, a, { ...groupCCreateData, branchId: FOREIGN_BRANCH })],
  ['deactivateBranchDepartment', 'HOME', DEPT_MANAGE_REFUSAL, (a) =>
    deactivateBranchDepartment(mockDb, a, branchDeptId)],
  ['deactivateBranchDepartment', 'FOREIGN', DEPT_READ_REFUSAL, (a) =>
    deactivateBranchDepartment(mockDb, a, branchDeptId)],
];

describe('departments: a branch-tier write is checked against the branch it targets', () => {
  it.each(GROUP_C_DEPT_CASES)(
    '%s refuses a target in %s for a caller whose grant is over another branch',
    async (_name, target, message, call) => {
      const branch = target === 'HOME' ? HOME_BRANCH : FOREIGN_BRANCH;
      setupSelect([deptIn(branch)]);
      setupUpdate([deptIn(branch)]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(message);
      expect(mockDb.update).not.toHaveBeenCalled();
      expect(mockDb.insert).not.toHaveBeenCalled();
    },
  );

  it('createBranchDepartment refuses before it looks the branch up', async () => {
    // So the error cannot be used to learn which branches exist.
    await expect(
      createBranchDepartment(mockDb, grantElsewhereAuth, {
        ...groupCCreateData,
        branchId: FOREIGN_BRANCH,
      }),
    ).rejects.toThrow(DEPT_CREATE_REFUSAL);
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('a department lead cannot change leadership using a branch grant held elsewhere', async () => {
    // The dual-grant case, and the only way the leadership gate's scope is
    // observable. This caller leads a department in their HOME branch, so
    // `enforceLeaderOrAbove` lets them through, and separately holds
    // Branch Data Admin over GRANTED. The leadership gate asked "do you hold
    // `branch:write` anywhere", which they do, so they could reassign the
    // lead of a department in a branch they administer nothing in.
    const leadHereAdminThere = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [
        groupGrant('department', branchDeptId, HOME_BRANCH),
        bdaOver(GRANTED_BRANCH),
      ],
    });
    setupSelect([deptIn(HOME_BRANCH, { leadMemberId: leadHereAdminThere.memberId })]);
    setupUpdate([deptIn(HOME_BRANCH)]);
    await expect(
      updateBranchDepartment(mockDb, leadHereAdminThere, branchDeptId, {
        leadMemberId: memberId,
      }),
    ).rejects.toThrow('Only branch admins can change department leadership');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('the same lead can still edit everything that is not leadership', async () => {
    const leadHereAdminThere = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('department', branchDeptId, HOME_BRANCH)],
    });
    setupSelect([deptIn(HOME_BRANCH, { leadMemberId: leadHereAdminThere.memberId })]);
    setupUpdate([deptIn(HOME_BRANCH, { description: 'new' })]);
    await expect(
      updateBranchDepartment(mockDb, leadHereAdminThere, branchDeptId, { description: 'new' }),
    ).resolves.toBeDefined();
  });
});

// ── Group B: read widening ─────────────────────────────────────────────────
//
// Same shape as listFellowships — see the note there for why the set is
// `branchIdsVisibleFor` and not `branchIdsWithCapability`.

/** The condition the Nth `db.select(...)` of a call was handed. */
function whereArgOfSelect(index = 0): unknown {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[index]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return chain?.where.mock.calls[0]?.[0];
}

/**
 * The twin of the fellowships block, and wrong in the same two directions
 * before this: first pooling a grant-holder's branches into one list, then
 * taking the granted branch away from them altogether.
 */
describe('listBranchDepartments: one branch at a time, chosen by the caller', () => {
  it('gives a grant-holder their own branch when they name none', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listBranchDepartments(mockDb, grantElsewhereAuth, { page: 1, limit: 20 });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    expect(bound).not.toContain(GRANTED_BRANCH);
  });

  it('gives a grant-holder the granted branch when they name it', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listBranchDepartments(mockDb, grantElsewhereAuth, {
      page: 1,
      limit: 20,
      branchId: GRANTED_BRANCH,
    });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(GRANTED_BRANCH);
    expect(bound).not.toContain(HOME_BRANCH);
  });

  it('refuses a branch the caller holds nothing over', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await expect(
      listBranchDepartments(mockDb, grantElsewhereAuth, {
        page: 1,
        limit: 20,
        branchId: FOREIGN_BRANCH,
      }),
    ).rejects.toThrow('You can only browse departments in your own branch or one you administer');
  });

  it('lets a visiting member read their own branch while they are away', async () => {
    // Ruled 13/12/2026, and the twin of the fellowships case. Both ids are
    // spelled out because that is what makes the fixture a visitor: setting
    // only `branchId` describes a member who LIVES there, which exercises
    // none of this.
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await listBranchDepartments(mockDb, visiting, {
      page: 1,
      limit: 20,
      branchId: HOME_BRANCH,
    });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    expect(bound).not.toContain(GRANTED_BRANCH);
  });

  it('still binds where a visiting member is standing when they name none', async () => {
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await listBranchDepartments(mockDb, visiting, { page: 1, limit: 20 });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(GRANTED_BRANCH);
    expect(bound).not.toContain(HOME_BRANCH);
  });

  it('still refuses a visiting member a third branch they hold nothing over', async () => {
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await expect(
      listBranchDepartments(mockDb, visiting, { page: 1, limit: 20, branchId: FOREIGN_BRANCH }),
    ).rejects.toThrow('You can only browse departments in your own branch or one you administer');
  });

  it('still binds no branch at all for a platform admin', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listBranchDepartments(mockDb, adminAuth, { page: 1, limit: 20 });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).not.toContain(HOME_BRANCH);
    expect(bound).not.toContain(GRANTED_BRANCH);
  });
});

describe('resolveDepartmentRosterAccess scoped to the department\'s own branch', () => {
  it('gives a grant held elsewhere no roster', async () => {
    setupSelect([]);
    await expect(
      resolveDepartmentRosterAccess(mockDb, grantElsewhereAuth, {
        id: branchDeptId,
        branchId: FOREIGN_BRANCH,
        leadMemberId: null,
        deputyMemberId: null,
      }),
    ).resolves.toBe('none');
  });

  it('gives the granted branch the full roster', async () => {
    await expect(
      resolveDepartmentRosterAccess(mockDb, grantElsewhereAuth, {
        id: branchDeptId,
        branchId: GRANTED_BRANCH,
        leadMemberId: null,
        deputyMemberId: null,
      }),
    ).resolves.toBe('full');
  });
});
