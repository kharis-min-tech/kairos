import { describe, it, expect, vi, beforeEach } from 'vitest';
import { boundValues, referencedColumns, grantedElsewhere } from '../test-helpers';
import type { AuthSecrets } from '../lib/auth-secrets';
import { updateMemberSchema } from './schemas';

const TEST_SECRETS: AuthSecrets = {
  accessSecret: 'dev-secret-change-me',
  refreshSecret: 'dev-refresh-secret-change-me',
  accessTokenExpiry: '15m',
  refreshTokenExpiry: '7d',
};

// ── Flexible Drizzle mock builder ─────────────────────────
function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'orderBy', 'limit', 'offset',
    'insert', 'values', 'returning', 'onConflictDoNothing',
    'update', 'set',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResults: unknown[];
let selectCallIndex: number;
/**
 * The chains handed out, in order, so a test can say which query carried the
 * window and which carried the count. `mock.results` on the spy itself
 * accumulates across tests, so the list is reset per setup rather than read
 * off the spy.
 */
let selectChains: Array<Record<string, ReturnType<typeof vi.fn>>> = [];
const selectChain = (i: number) => selectChains[i]!;

/** The default page, for the many tests that do not care which one. */
const PAGE_1 = { page: 1, limit: 50 } as const;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelect(result: unknown) {
  setupSelectSequence(result);
}

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  selectChains = [];
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    const chain = createChain(r);
    selectChains.push(chain as Record<string, ReturnType<typeof vi.fn>>);
    return chain;
  });
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

// ── Tracked insert / update ────────────────────────────────
// The guardian-link tests assert on what was WRITTEN, not just what came back:
// whether a row was marked primary, whether an unlink deactivated rather than
// deleted, and whether an audit row carried the actor and the subject. These
// capture the arguments; `setupInsert` / `setupUpdate` above are left alone so
// the existing tests keep their behaviour.
let insertValuesArgs: unknown[];
let updateSetArgs: unknown[];

function setupInsertTracked(...results: unknown[]) {
  insertValuesArgs = [];
  let idx = 0;
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = results[idx] ?? results[results.length - 1] ?? [];
    idx++;
    const chain = createChain(r);
    chain.values = vi.fn((arg: unknown) => {
      insertValuesArgs.push(arg);
      return chain;
    });
    return chain;
  });
}

function setupUpdateTracked(...results: unknown[]) {
  updateSetArgs = [];
  let idx = 0;
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = results[idx] ?? results[results.length - 1] ?? [];
    idx++;
    const chain = createChain(r);
    chain.set = vi.fn((arg: unknown) => {
      updateSetArgs.push(arg);
      return chain;
    });
    return chain;
  });
}

/** The audit row is whichever tracked insert carried an `action`. */
function auditRow(): Record<string, unknown> | undefined {
  return insertValuesArgs.find(
    (a): a is Record<string, unknown> =>
      typeof a === 'object' && a !== null && !Array.isArray(a) && 'action' in a,
  );
}

/** The guardian-link rows — `linkGuardians` inserts an ARRAY. */
function guardianLinkRows(): Array<Record<string, unknown>> {
  return insertValuesArgs
    .filter((a): a is Array<Record<string, unknown>> => Array.isArray(a))
    .flat();
}

// ── Fixtures ──────────────────────────────────────────────

const branchId = '220e8400-0000-0000-0000-000000000002';
const secondaryBranchId = '220e8400-0000-0000-0000-000000000099';
const memberId = '330e8400-0000-0000-0000-000000000003';
const roleId = '550e8400-0000-0000-0000-000000000005';
const roleAssignmentId = '660e8400-0000-0000-0000-000000000006';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherAuth = { memberId: '000-other', email: 'other@test.com', systemRole: 'member' as const, branchId: 'other-branch', homeBranchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleMember = {
  id: memberId, firstName: 'John', lastName: 'Doe', email: 'john@test.com',
  phone: '123456', homeBranchId: branchId, branchName: 'Lagos Branch',
  gender: 'Male', membershipDate: '2024-01-01', approvalStatus: 'approved',
  systemRole: 'member', isActive: true, createdAt: new Date(),
};

const sampleMemberFull = {
  ...sampleMember, middleName: null, dateOfBirth: null,
  address: null, city: null, postalCode: null,
  secondaryBranchId: null, secondaryAddress: null, secondaryCity: null, secondaryPostalCode: null,
  isAtSecondaryBranch: false, photoUrl: null, emergencyContactName: null, emergencyContactPhone: null,
  emailVerified: true, updatedAt: new Date(),
};

const sampleRoleAssignment = {
  id: roleAssignmentId, roleId, roleName: 'Usher', branchId,
  branchName: 'Lagos Branch', assignedDate: '2024-01-01', endDate: null,
  isActive: true, notes: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

// ── Import ────────────────────────────────────────────────

import {
  listMembers,
  getMember,
  getMyProfile,
  updateMember,
  approveMember,
  assignRole,
  removeRole,
  getMemberRoles,
  deactivateMember,
  createMember,
  reactivateMember,
  importMembers,
  exportMembersCsv,
  listRoles,
  switchActiveBranch,
  getHealthRecord,
  upsertHealthRecord,
  listUnguardedMinors,
  listGuardians,
  setMembershipClassCompleted,
} from './service';

// ── listMembers ───────────────────────────────────────────

describe('listMembers', () => {
  it('returns paginated members for admin', async () => {
    // listMembers uses Promise.all with two selects
    setupSelectSequence(
      [sampleMember, sampleMember], // rows
      [{ count: 2 }],               // total count
    );
    const result = await listMembers(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data).toHaveLength(2);
    expect(result.meta.total).toBe(2);
  });

  it('filters by branch for non-admin', async () => {
    setupSelectSequence([sampleMember], [{ count: 1 }]);
    const result = await listMembers(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.data).toHaveLength(1);
  });
});

// ── getMember ─────────────────────────────────────────────

describe('getMember', () => {
  it('returns member for admin', async () => {
    setupSelect([sampleMemberFull]);
    const result = await getMember(mockDb, memberId, adminAuth);
    expect(result.firstName).toBe('John');
  });

  it('returns own profile for member', async () => {
    setupSelect([sampleMemberFull]);
    const result = await getMember(mockDb, memberId, memberAuth);
    expect(result.email).toBe('john@test.com');
  });

  it('rejects access to a member in another branch', async () => {
    // otherAuth is a plain member in 'other-branch'; the target lives in branchId.
    setupSelect([sampleMemberFull]);
    await expect(getMember(mockDb, memberId, otherAuth)).rejects.toThrow('You can only access your own profile');
  });

  it('throws NotFoundError for missing member', async () => {
    setupSelect([]);
    await expect(getMember(mockDb, memberId, adminAuth)).rejects.toThrow('Member not found');
  });

  // Every field a member can edit must come back on the read, or the edit
  // looks like it did not save: the row is updated and the form repopulates
  // from a response that never carried the value. `profession` was exactly
  // this, accepted by the update schema and absent from the projection.
  it('returns every field the update schema accepts', async () => {
    setupSelect([sampleMemberFull]);
    await getMember(mockDb, memberId, adminAuth);
    const projection = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls[0]?.[0] as Record<string, unknown>;
    const returned = new Set(Object.keys(projection ?? {}));
    const missing = Object.keys(updateMemberSchema.shape).filter((f) => !returned.has(f));
    expect(missing).toEqual([]);
  });
});

// ── getMyProfile ──────────────────────────────────────────

describe('getMyProfile', () => {
  it('returns own profile', async () => {
    setupSelect([sampleMemberFull]);
    const result = await getMyProfile(mockDb, memberAuth);
    expect(result.firstName).toBe('John');
  });
});

// ── updateMember ──────────────────────────────────────────

describe('updateMember', () => {
  it('updates member for admin', async () => {
    setupSelect([{ id: memberId }]);
    setupUpdate([{ ...sampleMemberFull, firstName: 'Jane' }]);
    const result = await updateMember(mockDb, memberId, { firstName: 'Jane' }, adminAuth);
    expect(result).toBeDefined();
  });

  it('allows self-update', async () => {
    setupSelect([{ id: memberId }]);
    setupUpdate([{ ...sampleMemberFull, phone: '999' }]);
    const result = await updateMember(mockDb, memberId, { phone: '999' }, memberAuth);
    expect(result).toBeDefined();
  });

  it('rejects update from other member', async () => {
    await expect(updateMember(mockDb, memberId, { phone: '999' }, otherAuth))
      .rejects.toThrow('You can only access your own profile');
  });

  it('throws NotFoundError for missing member', async () => {
    setupSelect([]);
    await expect(updateMember(mockDb, memberId, { phone: '999' }, adminAuth))
      .rejects.toThrow('Member not found');
  });

  it('forces isAtSecondaryBranch to false when secondaryBranchId is cleared', async () => {
    setupSelect([{ id: memberId }]);
    setupUpdate([{ ...sampleMemberFull, secondaryBranchId: null, isAtSecondaryBranch: false }]);
    const result = await updateMember(mockDb, memberId, { secondaryBranchId: null }, adminAuth);
    expect(result).toBeDefined();
    expect(mockDb.update).toHaveBeenCalled();
  });

  it('converts pg 22001 (value too long) to ValidationError', async () => {
    setupSelect([{ id: memberId }]);
    const pgErr = Object.assign(new Error('value too long'), { code: '22001' });
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      const methods = ['set', 'where', 'returning'];
      for (const m of methods) chain[m] = vi.fn().mockReturnValue(chain);
      chain['then'] = (_: unknown, reject: (e: unknown) => void) => reject(pgErr);
      return chain;
    });
    await expect(updateMember(mockDb, memberId, { photoUrl: 'x'.repeat(300) }, adminAuth))
      .rejects.toThrow('One or more values are too long');
  });

  it('converts pg 23505 (unique violation) to ValidationError', async () => {
    setupSelect([{ id: memberId }]);
    const pgErr = Object.assign(new Error('duplicate key value'), { code: '23505' });
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      const methods = ['set', 'where', 'returning'];
      for (const m of methods) chain[m] = vi.fn().mockReturnValue(chain);
      chain['then'] = (_: unknown, reject: (e: unknown) => void) => reject(pgErr);
      return chain;
    });
    await expect(updateMember(mockDb, memberId, { phone: '123' }, adminAuth))
      .rejects.toThrow('A member with this phone number or email already exists');
  });

  it('dispatches profile-updated-by-admin when an admin edits a watched field', async () => {
    setupSelect([{ id: memberId, phone: '000-original' }]);
    setupUpdate([{ ...sampleMemberFull, phone: '999-new' }]);
    await updateMember(mockDb, memberId, { phone: '999-new' }, adminAuth);
    // Initial lookup + actor select + dispatch fan-out (recipients + preferences).
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
  });

  it('does not dispatch when the member edits their own profile (self-edit stays silent)', async () => {
    setupSelect([{ id: memberId, phone: '000-original' }]);
    setupUpdate([{ ...sampleMemberFull, phone: '999-new' }]);
    await updateMember(mockDb, memberId, { phone: '999-new' }, memberAuth);
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('does not dispatch when the admin only touches non-watched fields (photo, notes)', async () => {
    setupSelect([{ id: memberId, phone: '000-original' }]);
    setupUpdate([{ ...sampleMemberFull, photoUrl: 'https://example.com/a.jpg' }]);
    await updateMember(
      mockDb,
      memberId,
      { photoUrl: 'https://example.com/a.jpg' },
      adminAuth,
    );
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('does not dispatch when the payload value equals the existing value (no real change)', async () => {
    setupSelect([{ id: memberId, phone: '000-original' }]);
    setupUpdate([{ ...sampleMemberFull, phone: '000-original' }]);
    await updateMember(mockDb, memberId, { phone: '000-original' }, adminAuth);
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });
});

// ── approveMember ─────────────────────────────────────────

describe('approveMember', () => {
  it('approves pending member', async () => {
    setupSelect([
      { id: memberId, approvalStatus: 'pending', homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false },
    ]);
    setupUpdate([{ ...sampleMemberFull, approvalStatus: 'approved' }]);
    const result = await approveMember(mockDb, memberId, true, adminAuth);
    expect(result).toBeDefined();
  });
  it('rejects a caller with no approval authority over the signup\'s branch', async () => {
    setupSelect([
      { id: memberId, approvalStatus: 'pending', homeBranchId: branchId, secondaryBranchId: null, isAtSecondaryBranch: false },
    ]);
    await expect(approveMember(mockDb, memberId, true, memberAuth))
      .rejects.toThrow('You can only approve members in a branch you administer');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('rejects already approved member', async () => {
    setupSelect([{ id: memberId, approvalStatus: 'approved' }]);
    await expect(approveMember(mockDb, memberId, true, adminAuth))
      .rejects.toThrow('Member is not pending approval');
  });

  it('throws NotFoundError for missing member', async () => {
    setupSelect([]);
    await expect(approveMember(mockDb, memberId, true, adminAuth))
      .rejects.toThrow('Member not found');
  });
});

// ── assignRole ────────────────────────────────────────────

describe('assignRole', () => {
  it('assigns role successfully', async () => {
    // member check, role check, branch check, duplicate check
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId }],
      [{ id: branchId }],
      [],
    );
    setupInsert([{ id: roleAssignmentId, memberId, roleId, branchId, isActive: true }]);
    const result = await assignRole(mockDb, memberId, { roleId, branchId }, adminAuth);
    expect(result).toBeDefined();
  });

  // Role assignment widened from platform-admin-only to "a Branch System
  // Admin may assign in their own branch", so the refusal a grantless member
  // gets is now about administering a branch rather than about being an admin.
  // The authority cases live in role-scope.test.ts.
  it('rejects a member who administers no branch', async () => {
    await expect(assignRole(mockDb, memberId, { roleId, branchId }, memberAuth))
      .rejects.toThrow('Only branch administrators can manage roles');
  });

  it('rejects missing member', async () => {
    setupSelectSequence([]);
    await expect(assignRole(mockDb, memberId, { roleId, branchId }, adminAuth))
      .rejects.toThrow('Member not found');
  });

  it('rejects missing role', async () => {
    setupSelectSequence([{ id: memberId }], []);
    await expect(assignRole(mockDb, memberId, { roleId, branchId }, adminAuth))
      .rejects.toThrow('Role not found or inactive');
  });

  it('rejects missing branch', async () => {
    setupSelectSequence([{ id: memberId }], [{ id: roleId }], []);
    await expect(assignRole(mockDb, memberId, { roleId, branchId }, adminAuth))
      .rejects.toThrow('Branch not found or inactive');
  });

  it('rejects duplicate active role', async () => {
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId }],
      [{ id: branchId }],
      [{ id: 'existing-id' }],
    );
    await expect(assignRole(mockDb, memberId, { roleId, branchId }, adminAuth))
      .rejects.toThrow('Member already has this role in this branch');
  });

  // A revoked grant must not block granting the same role again the same
  // day. `removeRole` is a soft delete, so the revoked row keeps its
  // assigned_date, and a non-partial unique index on
  // (member, role, scope, assigned_date) used to reject the second insert —
  // the admin saw "This value already exists and must be unique" against a
  // member whose roles list read "No roles assigned". Dropped in migration
  // 0060; the service's own duplicate check already looks only at ACTIVE
  // rows, which is the behaviour this pins.
  it('grants a role again after it was revoked, on the same day', async () => {
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId }],
      [{ id: branchId }],
      // The revoked row is inactive, so the duplicate check does not see it.
      [],
    );
    setupInsert([{ id: roleAssignmentId, memberId, roleId, branchId, isActive: true }]);
    await expect(
      assignRole(mockDb, memberId, { roleId, branchId }, adminAuth),
    ).resolves.toBeDefined();
  });

  // ── Scope shape is derived from the role, not assumed ────
  //
  // This used to hardcode `scopeKind: 'branch'`, which was true of every role
  // until the church scope arrived. Granting a church-scoped role then wrote a
  // branch-scoped row that `resolveGrants` turns into a grant matching
  // NOTHING: the UI reported success and the grantee stayed locked out, with
  // no error anywhere to explain it. Silent, so it needs a test.

  it('writes a CHURCH scope for Membership Admin, not a branch one', async () => {
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId, roleName: 'Membership Admin' }],
      [{ id: branchId }],
      [],
    );
    const insertSpy = vi.fn(() => createChain([{ id: roleAssignmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await assignRole(mockDb, memberId, { roleId, branchId }, adminAuth);

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['values']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written['scopeKind']).toBe('church');
    // The nil UUID: a church scope names no entity.
    expect(written['scopeId']).toBe('00000000-0000-0000-0000-000000000000');
    // branchId stays the supplied branch — a query handle, not the reach.
    expect(written['branchId']).toBe(branchId);
  });

  it('still writes a branch scope for a branch-scoped role', async () => {
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId, roleName: 'Branch System Admin' }],
      [{ id: branchId }],
      [],
    );
    const insertSpy = vi.fn(() => createChain([{ id: roleAssignmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await assignRole(mockDb, memberId, { roleId, branchId }, adminAuth);

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['values']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written['scopeKind']).toBe('branch');
    expect(written['scopeId']).toBe(branchId);
  });

  it('treats an unmapped operational role as branch-scoped', async () => {
    // "Worship Lead" and friends carry no authority and are not in the
    // FunctionalRole catalog. They keep the shape they have always had.
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId, roleName: 'Worship Lead' }],
      [{ id: branchId }],
      [],
    );
    const insertSpy = vi.fn(() => createChain([{ id: roleAssignmentId }]));
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(insertSpy);

    await assignRole(mockDb, memberId, { roleId, branchId }, adminAuth);

    const chain = insertSpy.mock.results[0]!.value as Record<string, ReturnType<typeof vi.fn>>;
    const written = chain['values']!.mock.calls[0]![0] as Record<string, unknown>;
    expect(written['scopeKind']).toBe('branch');
  });

  it('refuses a fellowship-scoped role here, since it has no fellowship to scope to', async () => {
    setupSelectSequence([{ id: memberId }], [{ id: roleId, roleName: 'Fellowship Leader' }]);
    await expect(
      assignRole(mockDb, memberId, { roleId, branchId }, adminAuth),
    ).rejects.toThrow(/scoped to a fellowship/);
  });

  it('reports a duplicate church grant in church terms', async () => {
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId, roleName: 'Membership Admin' }],
      [{ id: branchId }],
      [{ id: 'existing-id' }],
    );
    await expect(
      assignRole(mockDb, memberId, { roleId, branchId }, adminAuth),
    ).rejects.toThrow('Member already has this church-wide role');
  });

  it('refuses cross-branch assignment from a branch-scoped admin', async () => {
    const otherBranchId = '550e8400-0000-0000-0000-0000000000ff';
    const scopedAuth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      assignRole(mockDb, memberId, { roleId, branchId: otherBranchId }, scopedAuth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('allows in-scope assignment for a branch-scoped admin', async () => {
    const scopedAuth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    setupSelectSequence(
      [{ id: memberId }],
      [{ id: roleId }],
      [{ id: branchId }],
      [],
    );
    setupInsert([{ id: roleAssignmentId, memberId, roleId, branchId, isActive: true }]);
    const result = await assignRole(mockDb, memberId, { roleId, branchId }, scopedAuth);
    expect(result).toBeDefined();
  });
});

// ── removeRole ────────────────────────────────────────────

describe('removeRole', () => {
  it('removes role successfully', async () => {
    setupSelect([{ id: roleAssignmentId, memberId }]);
    setupUpdate([{ id: roleAssignmentId, isActive: false }]);
    const result = await removeRole(mockDb, memberId, roleAssignmentId, adminAuth);
    expect(result).toBeDefined();
  });

  it('rejects a member who administers no branch', async () => {
    await expect(removeRole(mockDb, memberId, roleAssignmentId, memberAuth))
      .rejects.toThrow('Only branch administrators can manage roles');
  });

  it('throws NotFoundError for missing assignment', async () => {
    setupSelect([]);
    await expect(removeRole(mockDb, memberId, roleAssignmentId, adminAuth))
      .rejects.toThrow('Role assignment not found');
  });

  it('refuses cross-branch revoke from a branch-scoped admin', async () => {
    const otherBranchId = '550e8400-0000-0000-0000-0000000000ff';
    // Assignment is owned by another branch; the scoped admin is locked to
    // branchId. Scope check must fire after the membership lookup so the
    // service knows which branch the assignment belongs to.
    setupSelect([{ id: roleAssignmentId, memberId, branchId: otherBranchId }]);
    const scopedAuth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      removeRole(mockDb, memberId, roleAssignmentId, scopedAuth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('allows in-scope revoke for a branch-scoped admin', async () => {
    setupSelect([{ id: roleAssignmentId, memberId, branchId }]);
    setupUpdate([{ id: roleAssignmentId, isActive: false }]);
    const scopedAuth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    const result = await removeRole(mockDb, memberId, roleAssignmentId, scopedAuth);
    expect(result).toBeDefined();
  });
});

// ── getMemberRoles ────────────────────────────────────────

describe('getMemberRoles', () => {
  it('returns roles for admin', async () => {
    setupSelect([sampleRoleAssignment, sampleRoleAssignment]);
    const result = await getMemberRoles(mockDb, memberId, adminAuth);
    expect(result).toHaveLength(2);
  });

  it('returns own roles for member', async () => {
    setupSelect([sampleRoleAssignment]);
    const result = await getMemberRoles(mockDb, memberId, memberAuth);
    expect(result).toHaveLength(1);
  });

  it('rejects access to other member roles', async () => {
    await expect(getMemberRoles(mockDb, memberId, otherAuth))
      .rejects.toThrow('You can only access your own profile');
  });
});

// ── deactivateMember ──────────────────────────────────────

describe('deactivateMember', () => {
  it('deactivates member and cascades role + NB enrollment + department-member deactivation', async () => {
    setupSelect([{ id: memberId }]);
    setupUpdate([{ ...sampleMemberFull, isActive: false }]);
    const result = await deactivateMember(mockDb, memberId, adminAuth);
    expect(result).toBeDefined();
    expect(mockDb.update).toHaveBeenCalledTimes(4); // roles + NB enrollments + dept members + member
  });

  it('rejects non-admin', async () => {
    await expect(deactivateMember(mockDb, memberId, memberAuth))
      .rejects.toThrow('Only branch-tier admins can deactivate members');
  });
  it('throws NotFoundError for missing member', async () => {
    setupSelect([]);
    await expect(deactivateMember(mockDb, memberId, adminAuth))
      .rejects.toThrow('Member not found');
  });
});

// ── listRoles ─────────────────────────────────────────────

describe('listRoles', () => {
  it('returns all active roles, each with the scope shape it takes', async () => {
    // `scopeKind` is derived from the FunctionalRole catalogue, not stored:
    // `roles` is a flat name/description table. It is here because without it
    // a picker cannot tell which roles need a branch, and both member-detail
    // screens asked for one unconditionally — including for the three
    // church-wide roles, whose grants then ignored the answer. The scope cases
    // themselves live in role-scope.test.ts.
    const roles = [
      { id: roleId, roleName: 'Usher', description: 'Ushering team' },
      { id: 'role-2', roleName: 'Deacon', description: 'Deacon role' },
    ];
    setupSelect(roles);
    const result = await listRoles(mockDb);
    expect(result).toEqual(roles.map((r) => ({ ...r, scopeKind: 'branch' })));
    expect(mockDb.select).toHaveBeenCalled();
  });
});

// ── createMember ──────────────────────────────────────────

describe('createMember', () => {
  const createInput = {
    firstName: 'Jane',
    lastName: 'Smith',
    email: 'jane@test.com',
    homeBranchId: branchId,
    phone: '999888',
  };

  const createdMember = {
    ...sampleMemberFull,
    id: 'new-member-id',
    firstName: 'Jane',
    lastName: 'Smith',
    email: 'jane@test.com',
    phone: '999888',
    approvalStatus: 'approved',
    emailVerified: true,
  };

  it('creates a member with generated password for admin', async () => {
    // 1) email check → empty, 2) phone check → empty
    setupSelectSequence([], []);
    setupInsert([createdMember]);
    const result = await createMember(mockDb, createInput, adminAuth);
    expect(result.member).toEqual(createdMember);
    expect(result.generatedPassword).toBeDefined();
    expect(typeof result.generatedPassword).toBe('string');
  });
  it('creates a member with secondary branch fields', async () => {
    setupSelectSequence([], []);
    const createdWithSecondary = {
      ...createdMember,
      secondaryBranchId,
      secondaryAddress: '10 Side St',
      secondaryCity: 'Manchester',
      secondaryPostalCode: 'M1 1AA',
    };
    setupInsert([createdWithSecondary]);
    const result = await createMember(mockDb, { ...createInput, secondaryBranchId, secondaryAddress: '10 Side St', secondaryCity: 'Manchester', secondaryPostalCode: 'M1 1AA' }, adminAuth);
    expect(result.member.secondaryBranchId).toBe(secondaryBranchId);
    expect(result.member.secondaryAddress).toBe('10 Side St');
    expect(result.member.secondaryCity).toBe('Manchester');
    expect(result.member.secondaryPostalCode).toBe('M1 1AA');
  });

  it('throws ForbiddenError for regular member', async () => {
    // The message changed when the redundant scope-less `branch:read` gate
    // above the scoped `branch:write` check was deleted. Same 403, same
    // caller refused, one gate instead of two.
    await expect(createMember(mockDb, createInput, memberAuth))
      .rejects.toThrow('You cannot create members in this branch');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('throws ConflictError for duplicate email', async () => {
    // email check → found
    setupSelect([{ id: 'existing-id' }]);
    await expect(createMember(mockDb, createInput, adminAuth))
      .rejects.toThrow('A member with this email already exists');
  });

  it('throws ConflictError for duplicate phone', async () => {
    // 1) email check → empty, 2) phone check → found
    setupSelectSequence([], [{ id: 'existing-id' }]);
    await expect(createMember(mockDb, createInput, adminAuth))
      .rejects.toThrow('A member with this phone number already exists');
  });

  it('never writes a caller-supplied systemRole — always inserts "member"', async () => {
    // POST /api/members is gated on `branch:write`, not on admin. While the
    // create path wrote `input.systemRole` through, anyone who could add a
    // member could mint a fully-approved global admin and read its generated
    // password out of the 201.
    setupSelectSequence([], []);
    setupInsert([createdMember]);

    await createMember(
      mockDb,
      // The field is gone from the type; a hand-rolled body could still
      // carry it, so prove the insert ignores it.
      { ...createInput, systemRole: 'admin' } as never,
      adminAuth,
    );

    const inserted = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value.values.mock.calls[0]![0] as Record<string, unknown>;
    expect(inserted['systemRole']).toBe('member');
  });

  it('refuses to create into a branch the caller has no authority over', async () => {
    // Nothing used to compare `homeBranchId` against the caller's grants, so
    // a BranchAdmin for one branch could write members into any other by
    // naming its id — directly, or a cell at a time through the CSV import.
    const branchAdmin = {
      ...memberAuth,
      branchId: 'branch-a',
      grants: [
        {
          role: 'BranchAdmin' as const,
          scope: { kind: 'branch' as const, id: 'branch-a' },
          branchId: 'branch-a',
        },
      ],
    };

    await expect(createMember(mockDb, { ...createInput, homeBranchId: branchId }, branchAdmin))
      .rejects.toThrow('You cannot create members in this branch');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('allows a branch admin to create into their own branch', async () => {
    const branchAdmin = {
      ...memberAuth,
      grants: [
        {
          role: 'BranchAdmin' as const,
          scope: { kind: 'branch' as const, id: branchId },
          branchId,
        },
      ],
    };
    setupSelectSequence([], []);
    setupInsert([createdMember]);

    const result = await createMember(mockDb, createInput, branchAdmin);
    expect(result.member).toEqual(createdMember);
  });
});

// ── reactivateMember ──────────────────────────────────────

describe('reactivateMember', () => {
  it('reactivates an inactive member', async () => {
    setupSelect([{ id: memberId, isActive: false }]);
    const reactivated = { ...sampleMemberFull, isActive: true, approvalStatus: 'approved' };
    setupUpdate([reactivated]);
    const result = await reactivateMember(mockDb, memberId, adminAuth);
    expect(result).toEqual(reactivated);
  });

  it('throws ForbiddenError for non-admin', async () => {
    await expect(reactivateMember(mockDb, memberId, memberAuth))
      .rejects.toThrow('Only branch-tier admins can reactivate members');
  });
  it('throws NotFoundError for missing member', async () => {
    setupSelect([]);
    await expect(reactivateMember(mockDb, memberId, adminAuth))
      .rejects.toThrow('Member not found');
  });

  it('throws ConflictError if member is already active', async () => {
    setupSelect([{ id: memberId, isActive: true }]);
    await expect(reactivateMember(mockDb, memberId, adminAuth))
      .rejects.toThrow('Member is already active');
  });
});

// ── setMembershipClassCompleted (Task #33 P1) ─────────────

describe('setMembershipClassCompleted', () => {
  const completedAt = new Date('2026-06-01T00:00:00.000Z');
  const memberRow = {
    id: memberId,
    firstName: 'John',
    lastName: 'Doe',
    homeBranchId: branchId,
    previousCompleted: false,
    branchName: 'Lagos Branch',
  };

  it('stamps the certification for an admin and dispatches lifecycle.member_confirmed', async () => {
    setupSelect([memberRow]);
    const updated = { ...sampleMemberFull, membershipClassCompleted: true, membershipClassCompletedAt: completedAt };
    setupUpdate([updated]);
    const result = await setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt }, adminAuth);
    expect(result).toEqual(updated);
    // Initial lookup + dispatch fan-out (branch authority + recipients + preferences).
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
  });

  it('does not dispatch when the certification is being re-set (idempotent)', async () => {
    setupSelect([{ ...memberRow, previousCompleted: true }]);
    const updated = { ...sampleMemberFull, membershipClassCompleted: true, membershipClassCompletedAt: completedAt };
    setupUpdate([updated]);
    await setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt }, adminAuth);
    // Only the initial lookup — no dispatch fan-out.
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('clears the certification when completed is false and does not dispatch', async () => {
    setupSelect([memberRow]);
    const updated = { ...sampleMemberFull, membershipClassCompleted: false, membershipClassCompletedAt: null };
    setupUpdate([updated]);
    const result = await setMembershipClassCompleted(
      mockDb, memberId, { completed: false, completedAt: null }, adminAuth,
    );
    expect(result).toEqual(updated);
    expect(result?.membershipClassCompletedAt).toBeNull();
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('records a completion with no date, and still dispatches', async () => {
    // Migration 0073's whole reason to exist: the onboarding backfill records
    // a Member whose branch knows they sat the class and not when. Before the
    // split this call was indistinguishable from clearing the certification.
    setupSelect([memberRow]);
    const updated = { ...sampleMemberFull, membershipClassCompleted: true, membershipClassCompletedAt: null };
    setupUpdateTracked([updated]);
    await setMembershipClassCompleted(
      mockDb, memberId, { completed: true, completedAt: null }, adminAuth,
    );
    const set = updateSetArgs[0] as Record<string, unknown>;
    expect(set['membershipClassCompleted']).toBe(true);
    expect(set['membershipClassCompletedAt']).toBeNull();
    expect(set['memberType']).toBe('member');
    // The flag flipped false → true, so the member is told.
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls.length).toBeGreaterThan(1);
  });

  it('drops the date when the certification is cleared, so the 0073 CHECK cannot fail', async () => {
    setupSelect([{ ...memberRow, previousCompleted: true }]);
    setupUpdateTracked([sampleMemberFull]);
    await setMembershipClassCompleted(
      mockDb, memberId, { completed: false, completedAt: new Date('2026-06-01T00:00:00.000Z') }, adminAuth,
    );
    const set = updateSetArgs[0] as Record<string, unknown>;
    // A date with the flag false is the one drift direction the CHECK rejects,
    // and it is the direction that would silently undercount Members.
    expect(set['membershipClassCompleted']).toBe(false);
    expect(set['membershipClassCompletedAt']).toBeNull();
  });

  it('throws ForbiddenError for a plain member', async () => {
    await expect(setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt }, memberAuth))
      .rejects.toThrow('Only branch-tier admins can certify membership');
  });

  it('throws NotFoundError when the member is missing', async () => {
    setupSelect([]);
    await expect(setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt }, adminAuth))
      .rejects.toThrow('Member not found');
  });

  it('narrows the lookup to the caller branch for non-admins', async () => {
    // Simulate cross-branch grant: caller has branch:write but the lookup
    // filters by homeBranchId === auth.branchId, so the member is not visible.
    const branchAdmin = {
      ...memberAuth,
      branchId: 'other-branch',
      grants: [
        {
          role: 'BranchAdmin' as const,
          scope: { kind: 'branch' as const, id: 'other-branch' },
          branchId: 'other-branch',
        },
      ],
    };
    setupSelect([]); // narrowed lookup returns nothing
    await expect(setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt }, branchAdmin))
      .rejects.toThrow('Member not found');
  });
});

// ── importMembers ─────────────────────────────────────────

describe('importMembers', () => {
  it('imports valid CSV rows', async () => {
    const csv = `firstName,lastName,email\nJane,Doe,jane@test.com\nBob,Lee,bob@test.com`;
    // Each createMember call: email check → empty, insert → created
    // No phone provided so no phone check
    setupSelect([]);
    setupInsert([{ id: 'new-1' }]);
    const result = await importMembers(mockDb, csv, adminAuth);
    expect(result.imported).toBe(2);
    expect(result.errors).toHaveLength(0);
  });

  it('reports errors for rows missing required fields', async () => {
    const csv = `firstName,lastName,email\n,Doe,jane@test.com\nBob,Lee,bob@test.com`;
    // First row missing firstName → error, second row succeeds
    setupSelect([]);
    setupInsert([{ id: 'new-1' }]);
    const result = await importMembers(mockDb, csv, adminAuth);
    expect(result.imported).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Row 2');
  });

  it('throws ValidationError for CSV with only header', async () => {
    const csv = `firstName,lastName,email`;
    await expect(importMembers(mockDb, csv, adminAuth))
      .rejects.toThrow('CSV must have a header row and at least one data row');
  });

  it('catches createMember errors per row and continues', async () => {
    const csv = `firstName,lastName,email\nJane,Doe,existing@test.com\nBob,Lee,bob@test.com`;
    // First row: email check → conflict, second row: email check → empty + insert
    let emailCallCount = 0;
    (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => {
      emailCallCount++;
      // First call (email check for row 1) returns existing, rest return empty
      return createChain(emailCallCount === 1 ? [{ id: 'dup' }] : []);
    });
    setupInsert([{ id: 'new-1' }]);
    const result = await importMembers(mockDb, csv, adminAuth);
    expect(result.imported).toBe(1);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('email already exists');
  });

  it('ignores a systemRole column instead of obeying it', async () => {
    // `row['systemRole']` went straight into the insert, so an importer could
    // mint admins in bulk with no schema in the way. The column is tolerated
    // (exportMembersCsv emits it, so the round trip has to work) but carries
    // no authority.
    const csv = `firstName,lastName,email,systemRole
Jane,Doe,jane@test.com,admin`;
    setupSelect([]);
    setupInsert([{ id: 'new-1' }]);

    const result = await importMembers(mockDb, csv, adminAuth);

    expect(result.imported).toBe(1);
    expect(result.errors).toHaveLength(0);
    const inserted = (mockDb.insert as ReturnType<typeof vi.fn>).mock.results[0]!
      .value.values.mock.calls[0]![0] as Record<string, unknown>;
    expect(inserted['systemRole']).toBe('member');
  });

  it('refuses rows naming a branch the importer has no authority over', async () => {
    // `homeBranchId: row['homeBranchId'] || auth.branchId` trusted the cell,
    // so an importer could write members into ANY branch by naming its id.
    const branchAdmin = {
      ...memberAuth,
      branchId: '220e8400-0000-0000-0000-00000000000a',
      grants: [
        {
          role: 'BranchAdmin' as const,
          scope: { kind: 'branch' as const, id: '220e8400-0000-0000-0000-00000000000a' },
          branchId: '220e8400-0000-0000-0000-00000000000a',
        },
      ],
    };
    const csv = `firstName,lastName,email,homeBranchId
Jane,Doe,jane@test.com,${branchId}`;
    setupSelect([]);
    setupInsert([{ id: 'new-1' }]);

    const result = await importMembers(mockDb, csv, branchAdmin);

    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('cannot create members in this branch');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('rejects a malformed row rather than passing the cell through', async () => {
    // The route carried no validator at all, so shapes were never checked.
    const csv = `firstName,lastName,email,homeBranchId,gender
Jane,Doe,not-an-email,not-a-uuid,Martian`;
    setupSelect([]);
    setupInsert([{ id: 'new-1' }]);

    const result = await importMembers(mockDb, csv, adminAuth);

    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0]).toContain('Row 2');
    expect(result.errors[0]).toContain('email is not a valid email address');
    expect(result.errors[0]).toContain('homeBranchId must be a branch UUID');
    expect(result.errors[0]).toContain('gender must be Male or Female');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

// ── exportMembersCsv ──────────────────────────────────────

describe('exportMembersCsv', () => {
  it('exports CSV with headers and member rows for admin', async () => {
    const row = {
      firstName: 'John', lastName: 'Doe', email: 'john@test.com', phone: '123456',
      gender: 'Male', dateOfBirth: null, address: null, city: 'Lagos',
      branchName: 'Lagos Branch', membershipDate: '2024-01-01',
      emergencyContactName: null, emergencyContactPhone: null,
      emergencyContactRelationship: null, systemRole: 'member', approvalStatus: 'approved',
    };
    setupSelect([row]);
    const csv = await exportMembersCsv(mockDb, adminAuth);
    const lines = csv.split('\n');
    expect(lines[0]).toBe('firstName,lastName,email,phone,gender,dateOfBirth,address,city,branchName,membershipDate,emergencyContactName,emergencyContactPhone,emergencyContactRelationship,systemRole,approvalStatus');
    expect(lines[1]).toContain('John');
    expect(lines[1]).toContain('Doe');
    expect(lines).toHaveLength(2);
  });

  it('escapes CSV values containing commas', async () => {
    const row = {
      firstName: 'John', lastName: 'Doe', email: 'john@test.com', phone: '123456',
      gender: 'Male', dateOfBirth: null, address: '123, Main Street', city: 'Lagos',
      branchName: 'Lagos Branch', membershipDate: '2024-01-01',
      emergencyContactName: null, emergencyContactPhone: null,
      emergencyContactRelationship: null, systemRole: 'member', approvalStatus: 'approved',
    };
    setupSelect([row]);
    const csv = await exportMembersCsv(mockDb, adminAuth);
    expect(csv).toContain('"123, Main Street"');
  });

  it('returns only headers when no members found', async () => {
    setupSelect([]);
    const csv = await exportMembersCsv(mockDb, adminAuth);
    const lines = csv.split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('firstName');
  });

  // The export applied NO redaction at all and filtered on `auth.branchId`,
  // which is the ACTIVE branch rather than the authority branch. Together that
  // handed a branch admin toggled to a secondary branch that branch's roll,
  // minors' dates of birth and emergency contacts included, one click away
  // from a screen that would have nulled them.
  const minorCsvRow = {
    id: 'minor-1',
    homeBranchId: branchId,
    memberType: 'child',
    firstName: 'Tiny', lastName: 'Tot', email: 'kid@test.com', phone: '555000',
    gender: 'Female', dateOfBirth: '2016-01-01', address: '1 Kid St', city: 'Lagos',
    branchName: 'Lagos Branch', membershipDate: '2024-01-01',
    emergencyContactName: 'Mum', emergencyContactPhone: '555111',
    emergencyContactRelationship: 'Parent', systemRole: 'member', approvalStatus: 'approved',
  };

  // Selects, in order: the member rows, then the viewer's guardianships
  // (skipped entirely for a platform admin).
  it("redacts a minor's DOB and emergency contacts for a caller without directory access", async () => {
    // Rows now go through the same gate the screen uses, so the file can never
    // be more generous than the page it came from.
    setupSelectSequence([minorCsvRow], []);
    const csv = await exportMembersCsv(mockDb, branchAdminOtherBranchAuth);

    expect(csv).not.toContain('2016-01-01');
    expect(csv).not.toContain('Mum');
    expect(csv).not.toContain('555111');
    expect(csv).not.toContain('kid@test.com');
    // The row is still there, just emptied of the protected fields.
    expect(csv).toContain('Tiny');
    expect(csv).toContain('Lagos Branch');
  });

  it("keeps a minor's fields for a branch admin of the child's own branch", async () => {
    // The pair to the test above, and the reason the directory path keeps
    // `branch:read`: this caller may EDIT the record, so blanking what they
    // read would have them save the blanks back.
    setupSelectSequence([minorCsvRow], []);
    const csv = await exportMembersCsv(mockDb, branchAdminSameBranchAuth);
    expect(csv).toContain('2016-01-01');
    expect(csv).toContain('Mum');
  });

  it('scopes the export to branches the caller holds branch:write on, not the active one', async () => {
    // branchAdminSameBranchAuth administers `branchId`. Put them at
    // `otherBranchId` — the toggled-to-secondary case — and the export must
    // still be of `branchId`, which is what they actually administer.
    const toggled = { ...branchAdminSameBranchAuth, branchId: otherBranchId };
    setupSelectSequence([], []);
    await exportMembersCsv(mockDb, toggled);

    // Drizzle's SQL object is self-referential, so pull the string leaves out
    // rather than serialising it.
    const strings: string[] = [];
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        Object.values(v as Record<string, unknown>).forEach(walk);
      }
    };
    walk((mockDb.select as ReturnType<typeof vi.fn>).mock.results[0]!.value.where.mock.calls[0]![0]);

    expect(strings).toContain(branchId);
    expect(strings).not.toContain(otherBranchId);
  });

  it('refuses a caller who holds branch:write on no branch at all', async () => {
    // Previously this exported `auth.branchId` regardless — a fellowship
    // leader standing in a branch got that branch's whole roll.
    const fellowshipLeader = viewer('000-fl', branchId, [
      { role: 'FellowshipLeader', scope: { kind: 'branch', id: branchId }, branchId },
    ]);
    await expect(exportMembersCsv(mockDb, fellowshipLeader))
      .rejects.toThrow('You have no branch to export');
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

// ── switchActiveBranch ────────────────────────────────────

describe('switchActiveBranch', () => {
  const sampleMemberForSwitch = {
    id: memberId,
    homeBranchId: branchId,
    secondaryBranchId,
    isAtSecondaryBranch: false,
    systemRole: 'member',
    email: 'member@test.com',
    activeRole: 'member',
  };

  it('toggles from home to secondary, returns secondaryBranchId as activeBranchId', async () => {
    setupSelect([sampleMemberForSwitch]);
    setupUpdate([]);
    const result = await switchActiveBranch(mockDb, memberAuth, memberId, TEST_SECRETS);
    expect(result.isAtSecondaryBranch).toBe(true);
    expect(result.activeBranchId).toBe(secondaryBranchId);
    expect(result.tokens.accessToken).toBeDefined();
  });

  it('toggles from secondary to home, returns homeBranchId as activeBranchId', async () => {
    setupSelect([{ ...sampleMemberForSwitch, isAtSecondaryBranch: true }]);
    setupUpdate([]);
    const result = await switchActiveBranch(mockDb, memberAuth, memberId, TEST_SECRETS);
    expect(result.isAtSecondaryBranch).toBe(false);
    expect(result.activeBranchId).toBe(branchId);
  });

  it('keeps the home branch in the token when the member switches away from it', async () => {
    // The token names two branches: where they are and where they belong.
    // Setting both to the active branch would mean a member who toggles over
    // to their second branch loses sight of their own, which is precisely
    // what the home branch was added to stop (ruled 13/12/2026).
    setupSelect([sampleMemberForSwitch]);
    setupUpdate([]);
    const result = await switchActiveBranch(mockDb, memberAuth, memberId, TEST_SECRETS);

    const payloadSegment = result.tokens.accessToken.split('.')[1] ?? '';
    const claims = JSON.parse(
      Buffer.from(payloadSegment, 'base64url').toString('utf8'),
    ) as { branchId: string; homeBranchId: string };
    expect(claims.branchId).toBe(secondaryBranchId);
    expect(claims.homeBranchId).toBe(branchId);
  });

  it('throws ForbiddenError when switching another member\'s branch', async () => {
    await expect(switchActiveBranch(mockDb, otherAuth, memberId, TEST_SECRETS))
      .rejects.toThrow('You can only switch your own active branch');
  });

  it('throws ValidationError when member has no secondaryBranchId', async () => {
    setupSelect([{ ...sampleMemberForSwitch, secondaryBranchId: null }]);
    await expect(switchActiveBranch(mockDb, memberAuth, memberId, TEST_SECRETS))
      .rejects.toThrow('No secondary branch assigned');
  });

  it('throws NotFoundError when member does not exist', async () => {
    setupSelect([]);
    await expect(switchActiveBranch(mockDb, memberAuth, memberId, TEST_SECRETS))
      .rejects.toThrow('Member not found');
  });
});

// ── Minor data protection ─────────────────────────────────

const otherBranchId = '220e8400-0000-0000-0000-000000000077';
const guardianId = '440e8400-0000-0000-0000-000000000004';

// A minor member living in `branchId`, with `guardianId` as their guardian.
const minorMember = {
  ...sampleMemberFull,
  id: 'minor-1',
  firstName: 'Tiny',
  lastName: 'Tot',
  dateOfBirth: '2016-01-01',
  email: 'kid@test.com',
  phone: '555000',
  address: '1 Kid St',
  city: 'Lagos',
  postalCode: 'LG1',
  emergencyContactName: 'Mum',
  emergencyContactPhone: '555111',
  emergencyContactRelationship: 'Parent',
  homeBranchId: branchId,
  branchName: 'Lagos Branch',
  memberType: 'member',
  guardianMemberId: guardianId,
};

// Auth contexts for the various viewers.
//
// Safeguarding access is now decided by a CAPABILITY on the caller's grants,
// not by a `roles.roleName = 'Safeguarding Lead'` lookup, so these fixtures
// carry grants rather than relying on a mocked database row. That is the whole
// point of the change: the role-name string missed SafeguardingHead and the
// derived BranchPastor, both of whom carry `safeguarding:read`.
const CHURCH_NIL = '00000000-0000-0000-0000-000000000000';

function viewer(
  memberId: string,
  activeBranchId: string,
  grants: Array<{ role: string; scope: { kind: 'branch' | 'church'; id: string }; branchId: string }> = [],
) {
  return {
    memberId,
    email: `${memberId}@test.com`,
    systemRole: 'member' as const,
    branchId: activeBranchId,
    homeBranchId: activeBranchId,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    grants,
  } as unknown as import('@kairos/types').AuthContext;
}

/** No grants at all — a plain member standing in the child's branch. */
const leaderAuth = viewer('000-leader', branchId);
/** A guardian with no grants. The guardian path must not need one. */
const guardianAuth = viewer(guardianId, branchId);
/** Safeguarding Lead for the child's own branch. */
const sgLeadSameBranchAuth = viewer('000-sg-same', branchId, [
  { role: 'SafeguardingLead', scope: { kind: 'branch', id: branchId }, branchId },
]);
// Physically present in `branchId` but holds Safeguarding Lead only in a
// DIFFERENT branch (otherBranchId).
const sgLeadOtherBranchAuth = viewer('000-sg-other', branchId, [
  { role: 'SafeguardingLead', scope: { kind: 'branch', id: otherBranchId }, branchId: otherBranchId },
]);
/**
 * Church-scoped SafeguardingHead, standing in some other branch. A church
 * grant satisfies a branch target, so this reaches every branch — the
 * escalation path above the Leads, which the old role-name lookup never saw.
 */
const sgHeadAuth = viewer('000-sg-head', otherBranchId, [
  { role: 'SafeguardingHead', scope: { kind: 'church', id: CHURCH_NIL }, branchId: otherBranchId },
]);
/**
 * A Main Pastor: `resolveGrants` synthesises a BranchPastor grant from
 * `branch_leadership`, carrying safeguarding:read/write for their own branch
 * and nothing else. Also invisible to the old role-name lookup.
 */
const branchPastorAuth = viewer('000-pastor', branchId, [
  { role: 'BranchPastor', scope: { kind: 'branch', id: branchId }, branchId },
]);
/**
 * A fellowship leader. `fellowship:read` is a directory capability, so they
 * receive full rows — but they hold no `branch:read`, so a minor's fields in
 * those rows are still nulled by redaction. The one caller for whom in-list
 * minor protection is observable rather than moot.
 */
const fellowshipLeaderAuth = viewer('000-fl-dir', branchId, [
  { role: 'FellowshipLeader', scope: { kind: 'branch', id: branchId }, branchId },
]);
/** BranchAdmin of the child's own branch: directory yes, health record no. */
const branchAdminSameBranchAuth = viewer('000-badmin-same', branchId, [
  { role: 'BranchAdmin', scope: { kind: 'branch', id: branchId }, branchId },
]);
/** BranchAdmin of a different branch: neither. */
const branchAdminOtherBranchAuth = viewer('000-badmin-other', otherBranchId, [
  { role: 'BranchAdmin', scope: { kind: 'branch', id: otherBranchId }, branchId: otherBranchId },
]);

describe('getMember — minor redaction', () => {
  it('admin sees full minor record (not redacted)', async () => {
    // select 1: member row. The guardianship prefetch is skipped for a
    // platform admin, so there is no second select.
    setupSelect([minorMember]);
    const result = await getMember(mockDb, 'minor-1', adminAuth);
    expect(result.isMinor).toBe(true);
    expect(result.redacted).toBe(false);
    expect(result.dateOfBirth).toBe('2016-01-01');
    expect(result.email).toBe('kid@test.com');
  });

  // Every non-admin viewer costs exactly two selects now: the member row, then
  // the members they guard. The separate Safeguarding-Lead branch lookup is
  // gone — that authority is a capability on the caller's grants.
  it('guardian sees their own child full record', async () => {
    setupSelectSequence([minorMember], [{ memberId: 'minor-1' }]);
    const result = await getMember(mockDb, 'minor-1', guardianAuth);
    expect(result.redacted).toBe(false);
    expect(result.phone).toBe('555000');
    expect(result.emergencyContactName).toBe('Mum');
  });

  it('guardian active in a DIFFERENT branch still sees their own child full record', async () => {
    // The guardian link is branch-independent — a guardian scoped to another
    // branch must not be locked out of their own child's record.
    const crossBranchGuardian = { ...guardianAuth, branchId: otherBranchId };
    setupSelectSequence([minorMember], [{ memberId: 'minor-1' }]);
    const result = await getMember(mockDb, 'minor-1', crossBranchGuardian);
    expect(result.redacted).toBe(false);
    expect(result.dateOfBirth).toBe('2016-01-01');
    expect(result.emergencyContactName).toBe('Mum');
  });

  it('unrelated in-branch leader gets a REDACTED minor record', async () => {
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', leaderAuth);
    expect(result.isMinor).toBe(true);
    expect(result.redacted).toBe(true);
    expect(result.dateOfBirth).toBeNull();
    expect(result.email).toBeNull();
    expect(result.phone).toBeNull();
    expect(result.address).toBeNull();
    expect(result.city).toBeNull();
    expect(result.postalCode).toBeNull();
    expect(result.emergencyContactName).toBeNull();
    expect(result.emergencyContactPhone).toBeNull();
    expect(result.emergencyContactRelationship).toBeNull();
    // Non-sensitive fields are kept
    expect(result.firstName).toBe('Tiny');
    expect(result.homeBranchId).toBe(branchId);
    expect(result.photoUrl).toBeNull();
  });

  it('Safeguarding Lead in the member branch sees full record', async () => {
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', sgLeadSameBranchAuth);
    expect(result.redacted).toBe(false);
    expect(result.email).toBe('kid@test.com');
  });

  it('Safeguarding Lead in a DIFFERENT branch does NOT see full record', async () => {
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', sgLeadOtherBranchAuth);
    expect(result.redacted).toBe(true);
    expect(result.email).toBeNull();
  });

  it('GAINED: a church-scoped SafeguardingHead sees the full record', async () => {
    // The old gate looked up `roles.roleName = 'Safeguarding Lead'`, so the
    // escalation role above the Leads — the one person who must be able to
    // look across branches — could not read a minor's record at all. A church
    // grant satisfies a branch target, so the capability check admits them.
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', sgHeadAuth);
    expect(result.redacted).toBe(false);
    expect(result.email).toBe('kid@test.com');
  });

  it('GAINED: a Main Pastor (derived BranchPastor grant) sees the full record', async () => {
    // Also invisible to the role-name lookup: BranchPastor is synthesised from
    // `branch_leadership` by resolveGrants and has no `member_roles` row.
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', branchPastorAuth);
    expect(result.redacted).toBe(false);
    expect(result.email).toBe('kid@test.com');
  });

  it('a branch admin of the subject branch KEEPS the directory record', async () => {
    // Deliberate: editing is gated on `branch:write`, which this caller holds,
    // and redaction nulls fields rather than hiding them. Narrow the directory
    // too and they would open the edit form, see empty fields, press Save and
    // blank the child's record. A viewer who may write a field must read it.
    setupSelectSequence([minorMember], []);
    const result = await getMember(mockDb, 'minor-1', branchAdminSameBranchAuth);
    expect(result.redacted).toBe(false);
    expect(result.dateOfBirth).toBe('2016-01-01');
  });

  it('a branch admin of ANOTHER branch is refused the record outright', async () => {
    setupSelectSequence([minorMember], []);
    await expect(getMember(mockDb, 'minor-1', branchAdminOtherBranchAuth))
      .rejects.toThrow('You can only access members in your branch');
  });

  // ── The health record is a separate surface ────────────────────
  //
  // The gate used to be one predicate answering both questions with an
  // UNSCOPED `branch:read`, true for any holder on ANY branch — so a
  // BranchAdmin or BranchDataAdmin of one branch could read and write every
  // child's health record in the church. `loadMemberForSafeguarding` does not
  // pre-filter by the viewer's branch (correctly: a guardian's active branch
  // may differ from their child's), so this was the only check there.
  //
  // The surface is split, not the capability: health records take
  // `safeguarding:read` scoped to the subject's branch, the directory keeps
  // `branch:read`, and safeguarding sight implies directory sight.
  describe('getHealthRecord — the safeguarding surface', () => {
    const healthRecord = { memberId: 'minor-1', allergies: 'Peanuts', isActive: true };
    const minorSubject = {
      id: 'minor-1',
      homeBranchId: branchId,
      memberType: 'member',
      dateOfBirth: '2016-01-01',
    };

    it('REMOVED: a branch admin of the subject branch is DENIED the health record', async () => {
      // The pair to "KEEPS the directory record" above. Branch administration
      // is not safeguarding standing; a BranchAdmin holds no safeguarding
      // capability, so the clinical record is now out of reach even in their
      // own branch. selects: member row, guarded members. The record select is
      // never reached.
      setupSelectSequence([minorSubject], []);
      await expect(getHealthRecord(mockDb, 'minor-1', branchAdminSameBranchAuth))
        .rejects.toThrow('You do not have safeguarding access to this member');
    });

    it('REMOVED: a branch admin of another branch is denied it too', async () => {
      setupSelectSequence([minorSubject], []);
      await expect(getHealthRecord(mockDb, 'minor-1', branchAdminOtherBranchAuth))
        .rejects.toThrow('You do not have safeguarding access to this member');
    });

    it('a platform admin still reads it', async () => {
      // systemRole === 'admin' short-circuits before scope is read, and skips
      // the guardianship lookup.
      setupSelectSequence([minorSubject], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', adminAuth);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('a guardian active in a DIFFERENT branch still reads it', async () => {
      const crossBranchGuardian = { ...guardianAuth, branchId: otherBranchId };
      setupSelectSequence([minorSubject], [{ memberId: 'minor-1' }], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', crossBranchGuardian);
      expect(result?.allergies).toBe('Peanuts');
    });

    it("a Safeguarding Lead for the child's branch still reads it", async () => {
      setupSelectSequence([minorSubject], [], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', sgLeadSameBranchAuth);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('a Safeguarding Lead for a DIFFERENT branch is still refused', async () => {
      setupSelectSequence([minorSubject], []);
      await expect(getHealthRecord(mockDb, 'minor-1', sgLeadOtherBranchAuth))
        .rejects.toThrow('You do not have safeguarding access to this member');
    });

    it('GAINED: a church-scoped SafeguardingHead reads it', async () => {
      setupSelectSequence([minorSubject], [], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', sgHeadAuth);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('GAINED: a Main Pastor (derived BranchPastor grant) reads it', async () => {
      setupSelectSequence([minorSubject], [], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', branchPastorAuth);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('a branch admin of A who is a GUARDIAN of a child in B still reads it', async () => {
      // The guardianship resolver used to hand an empty set to any
      // `branch:read` holder — "they see everything anyway". Scoping the gate
      // made that false, so the short-circuit is now platform-admin only.
      const guardianAlsoBranchAdmin = { ...branchAdminOtherBranchAuth, memberId: guardianId };
      setupSelectSequence([minorSubject], [{ memberId: 'minor-1' }], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', guardianAlsoBranchAdmin);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('a branch admin of A who is a SAFEGUARDING LEAD for B still reads it', async () => {
      const leadAlsoBranchAdmin = viewer('000-sg-badmin', otherBranchId, [
        { role: 'BranchAdmin', scope: { kind: 'branch', id: otherBranchId }, branchId: otherBranchId },
        { role: 'SafeguardingLead', scope: { kind: 'branch', id: branchId }, branchId },
      ]);
      setupSelectSequence([minorSubject], [], [healthRecord]);
      const result = await getHealthRecord(mockDb, 'minor-1', leadAlsoBranchAdmin);
      expect(result?.allergies).toBe('Peanuts');
    });

    it('upsert needs safeguarding:WRITE, so a branch admin cannot write it', async () => {
      setupSelectSequence([minorSubject], []);
      await expect(upsertHealthRecord(mockDb, 'minor-1', { allergies: 'x' }, branchAdminSameBranchAuth))
        .rejects.toThrow('You do not have safeguarding access to this member');
    });
  });

  it('admin sees a non-minor record unredacted', async () => {
    const adult = { ...minorMember, dateOfBirth: '1980-01-01', memberType: 'member' };
    setupSelect([adult]);
    const result = await getMember(mockDb, 'minor-1', adminAuth);
    expect(result.isMinor).toBe(false);
    expect(result.redacted).toBe(false);
    expect(result.email).toBe('kid@test.com');
  });

  it('an unrelated in-branch leader CANNOT read an adult record (adult privacy preserved)', async () => {
    // Adults keep the original strict gate: privileged/self only. A general
    // in-branch leader is forbidden — they must NOT see another adult's address
    // or emergency contacts via the detail endpoint.
    const adult = { ...minorMember, dateOfBirth: '1980-01-01', memberType: 'member' };
    setupSelectSequence([adult], []);
    await expect(getMember(mockDb, 'minor-1', leaderAuth)).rejects.toThrow(
      'You can only access your own profile',
    );
  });
});

describe('listMembers — minor redaction', () => {
  /**
   * A fellowship leader now gets the CORE row for someone outside their
   * groups, where they used to get the whole record.
   *
   * This test used to assert the opposite — "a fellowship leader gets full
   * rows" — and that was the finding: holding `fellowship:read` handed over
   * email, phone, address, date of birth and emergency contacts for every
   * adult in the branch, two hundred of whom are not in their fellowship.
   *
   * selects, in order: members they guard → rows → count → fellowships they
   * lead → departments they lead. Both leadership lookups come back empty, so
   * the two member-of-group queries never run.
   */
  it('gives a fellowship leader the core row for someone outside their groups', async () => {
    const adult = { ...minorMember, id: 'adult-1', dateOfBirth: '1980-01-01' };
    setupSelectSequence([], [minorMember, adult], [{ count: 2 }], [], []);
    const result = await listMembers(mockDb, fellowshipLeaderAuth, { page: 1, limit: 20 });

    const adultRow = result.data.find((m) => m.id === 'adult-1')! as Record<string, unknown>;
    expect(adultRow['firstName']).toBe('Tiny');
    expect(Object.keys(adultRow)).not.toContain('email');
    expect(Object.keys(adultRow)).not.toContain('phone');
    expect(Object.keys(adultRow)).not.toContain('address');
  });

  /**
   * Minor protection is NOT loosened by group leadership.
   *
   * Leading a youth fellowship does not make a child's date of birth and
   * emergency contacts yours to read — that stays with safeguarding, the
   * guardian, and the branch admins who can edit the record. So a minor in
   * your own group comes back marked `redacted` with those fields null, the
   * same answer every other non-safeguarding reader gets.
   */
  it('does not unredact a minor just because they are in a led group', async () => {
    // guarded → rows → count → led fellowships (one) → led departments (none)
    // → members of that fellowship (the minor). The department-members query
    // is skipped entirely because there are no led departments.
    setupSelectSequence(
      [],
      [minorMember],
      [{ count: 1 }],
      [{ id: 'f-1' }],
      [],
      [{ memberId: 'minor-1' }],
    );
    const result = await listMembers(mockDb, fellowshipLeaderAuth, { page: 1, limit: 20 });
    const row = result.data[0]! as Record<string, unknown>;

    expect(row['isMinor']).toBe(true);
    expect(row['redacted']).toBe(true);
    expect(row['email']).toBeNull();
    expect(row['phone']).toBeNull();
  });

  it('does not redact for a guardian viewing their own child in the list', async () => {
    // A guardian who also leads a fellowship: the guardian path wins the
    // redaction verdict, and the directory capability earns the full row.
    const guardianWithGrant = { ...fellowshipLeaderAuth, memberId: guardianId };
    setupSelectSequence([{ memberId: 'minor-1' }], [minorMember], [{ count: 1 }]);
    const result = await listMembers(mockDb, guardianWithGrant, { page: 1, limit: 20 });
    const minorRow = result.data[0]!;
    expect(minorRow.redacted).toBe(false);
    expect(minorRow.email).toBe('kid@test.com');
  });

  /**
   * A guardian now sees their own child's full row in the LIST, not just on
   * the detail page.
   *
   * This asserted core-only before, and the comment it carried gave the game
   * away: "their child's full record is one tap away on the detail endpoint,
   * which the guardian path also admits." The list and the detail page
   * disagreed about the same person for no reason anyone had chosen — the
   * old code took two independent decisions (is this row redacted / is this
   * caller a full-row caller) and a guardian passed the first and failed the
   * second.
   *
   * Now that depth is one per-row question, both answer the same way. No new
   * data reaches the guardian; it reaches them in one fewer tap.
   */
  it("gives a guardian their own child's full row in the list", async () => {
    // guarded → the child; rows; count; led fellowships → none; led departments → none.
    setupSelectSequence([{ memberId: 'minor-1' }], [minorMember], [{ count: 1 }], [], []);
    const result = await listMembers(mockDb, guardianAuth, { page: 1, limit: 20 });
    const row = result.data[0]! as Record<string, unknown>;

    expect(row['redacted']).toBe(false);
    expect(row['firstName']).toBe('Tiny');
    expect(row['email']).toBe('kid@test.com');
  });

  it('admin sees all list rows unredacted without a capability prefetch', async () => {
    setupSelectSequence([minorMember], [{ count: 1 }]);
    const result = await listMembers(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data[0]!.redacted).toBe(false);
    expect(result.data[0]!.email).toBe('kid@test.com');
  });

  // ── Least privilege by projection ─────────────────────────────
  //
  // GET /api/members had no authorization at all, and a row was the whole
  // contact record. Gating the endpoint closed that and took the mobile
  // Community tab's People segment with it — a member-facing browse showing
  // nothing but an avatar, a name and a branch. So the narrowing is by FIELD:
  // the rows a member can reach are unchanged, the fields they carry are not.
  const WITHHELD_FROM_MEMBERS = [
    'email', 'phone', 'address', 'city', 'postalCode', 'dateOfBirth',
    'emergencyContactName', 'emergencyContactPhone', 'emergencyContactRelationship',
    'systemRole',
  ];

  it('withholds the contact fields from a caller holding no directory capability', async () => {
    const adult = { ...minorMember, id: 'adult-1', dateOfBirth: '1980-01-01', memberType: 'member' };
    setupSelectSequence([], [adult], [{ count: 1 }]);

    const result = await listMembers(mockDb, leaderAuth, { page: 1, limit: 20 });
    const row = result.data[0]! as Record<string, unknown>;

    // Absent KEYS, not undefined values — so a future `...row` spread cannot
    // quietly reintroduce them, and no reader can mistake "not sent to you"
    // for "not recorded".
    for (const field of WITHHELD_FROM_MEMBERS) {
      expect(Object.keys(row)).not.toContain(field);
    }
    expect(row).toEqual({
      id: 'adult-1',
      firstName: 'Tiny',
      lastName: 'Tot',
      photoUrl: null,
      homeBranchId: branchId,
      branchName: 'Lagos Branch',
      memberType: 'member',
      isMinor: false,
      redacted: false,
    });
  });

  it('serves the full row to a branch admin of the subject branch', async () => {
    const adult = { ...minorMember, id: 'adult-1', dateOfBirth: '1980-01-01', memberType: 'member' };
    setupSelectSequence([], [adult], [{ count: 1 }]);

    const result = await listMembers(mockDb, branchAdminSameBranchAuth, { page: 1, limit: 20 });
    const row = result.data[0]! as Record<string, unknown>;

    for (const field of WITHHELD_FROM_MEMBERS) {
      expect(Object.keys(row)).toContain(field);
    }
    expect(row['email']).toBe('kid@test.com');
    expect(row['emergencyContactName']).toBe('Mum');
  });

  it('redacts a minor UNDER the projection for a caller without directory access', async () => {
    // Minor protection runs first and its verdict travels with the core, so a
    // member browsing the roll still learns a row is a protected minor — they
    // simply never had the fields redaction would have nulled.
    setupSelectSequence([], [minorMember], [{ count: 1 }]);

    const result = await listMembers(mockDb, leaderAuth, { page: 1, limit: 20 });
    const row = result.data[0]! as Record<string, unknown>;

    expect(row['isMinor']).toBe(true);
    expect(row['redacted']).toBe(true);
    for (const field of WITHHELD_FROM_MEMBERS) {
      expect(Object.keys(row)).not.toContain(field);
    }
  });

  it('still narrows a member to their own branch — the projection widened nobody', async () => {
    setupSelectSequence([], [], [{ count: 0 }]);
    await listMembers(mockDb, leaderAuth, { page: 1, limit: 20 });

    // The rows query is the second select. Walk its `where` for the caller's
    // branch id: the branch condition is still applied for a caller without
    // `branch:read`.
    const strings: string[] = [];
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        Object.values(v as Record<string, unknown>).forEach(walk);
      }
    };
    walk((mockDb.select as ReturnType<typeof vi.fn>).mock.results[1]!.value.where.mock.calls[0]![0]);
    expect(strings).toContain(branchId);
  });

  /**
   * The directory's row scope used to be decided by an UNSCOPED
   * `authHasCapability(auth, 'branch:read')`, which is true for a holder on
   * ANY branch. A Branch Admin of one branch therefore fell past the branch
   * filter into an arm that added no condition at all unless the request
   * carried `?branchId=` — so they read the whole church's roll, every row
   * with email, phone and date of birth, because `branch:read` is also what
   * earns the unredacted fields.
   *
   * Confirmed against the dev seed before the fix: a Branch Data Admin of
   * Accra received 41 rows spanning all five branches.
   */
  it('narrows a branch admin to the branches their grants actually reach', async () => {
    setupSelectSequence([], [], [{ count: 0 }]);
    await listMembers(mockDb, branchAdminOtherBranchAuth, { page: 1, limit: 20 });

    const strings: string[] = [];
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        Object.values(v as Record<string, unknown>).forEach(walk);
      }
    };
    walk((mockDb.select as ReturnType<typeof vi.fn>).mock.results[1]!.value.where.mock.calls[0]![0]);

    // Their own branch is in the filter; the branch they hold nothing over
    // is not — and before the fix NEITHER was, because no condition was added.
    expect(strings).toContain(otherBranchId);
    expect(strings).not.toContain(branchId);
  });

  it('refuses to widen when ?branchId= names a branch the caller cannot read', async () => {
    setupSelectSequence([], [], [{ count: 0 }]);
    await listMembers(mockDb, branchAdminOtherBranchAuth, {
      page: 1,
      limit: 20,
      branchId, // a branch they hold no grant over
    });

    const strings: string[] = [];
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        Object.values(v as Record<string, unknown>).forEach(walk);
      }
    };
    walk((mockDb.select as ReturnType<typeof vi.fn>).mock.results[1]!.value.where.mock.calls[0]![0]);

    // Resolves to nothing rather than falling back to everything they CAN read.
    expect(strings).toContain('false');
    expect(strings).not.toContain(branchId);
  });

  it('still lets a platform admin read every branch', async () => {
    // Two selects, not three: the guardianship prefetch is skipped for a
    // platform admin, so the rows query is the first.
    setupSelectSequence([], [{ count: 0 }]);
    await listMembers(mockDb, adminAuth, { page: 1, limit: 20 });

    const strings: string[] = [];
    const seen = new Set<unknown>();
    const walk = (v: unknown) => {
      if (typeof v === 'string') strings.push(v);
      else if (v && typeof v === 'object' && !seen.has(v)) {
        seen.add(v);
        Object.values(v as Record<string, unknown>).forEach(walk);
      }
    };
    walk((mockDb.select as ReturnType<typeof vi.fn>).mock.results[0]!.value.where.mock.calls[0]![0]);
    expect(strings).not.toContain(branchId);
  });
});

// ── Health Record ─────────────────────────────────────────

const healthRecord = {
  id: 'hr-1',
  memberId: 'minor-1',
  branchId,
  medicalConditions: 'Asthma',
  allergies: null,
  medications: null,
  dietaryNeeds: null,
  additionalNotes: null,
  photoMediaConsent: null,
  medicalTreatmentConsent: null,
  dataProcessingConsent: null,
  consentRecordedBy: null,
  consentDate: null,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

describe('getHealthRecord', () => {
  it('returns the record for a Safeguarding Lead in the member branch', async () => {
    // select 1: member (id/homeBranchId/memberType/dob/guardian); select 2: SG branches; select 3: record
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [{ branchId }],
      [healthRecord],
    );
    const result = await getHealthRecord(mockDb, 'minor-1', sgLeadSameBranchAuth);
    expect(result).toEqual(healthRecord);
  });

  it('returns null when no record exists (admin)', async () => {
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [],
    );
    const result = await getHealthRecord(mockDb, 'minor-1', adminAuth);
    expect(result).toBeNull();
  });

  it('throws NotFoundError for a missing member', async () => {
    setupSelectSequence([]);
    await expect(getHealthRecord(mockDb, 'minor-1', adminAuth))
      .rejects.toThrow('Member not found');
  });

  it('throws ForbiddenError when the viewer lacks safeguarding access', async () => {
    // member exists; viewer is a leader with no SG-Lead role
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [],
    );
    await expect(getHealthRecord(mockDb, 'minor-1', leaderAuth))
      .rejects.toThrow('do not have safeguarding access');
  });

  it('allows the guardian to read their child record', async () => {
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [healthRecord],
    );
    const result = await getHealthRecord(mockDb, 'minor-1', guardianAuth);
    expect(result).toEqual(healthRecord);
  });

  it('allows a guardian active in a DIFFERENT branch to read their child record', async () => {
    // The member lookup is no longer pre-filtered by the viewer's branch, so a
    // cross-branch guardian resolves the child and the guardian match grants access.
    const crossBranchGuardian = { ...guardianAuth, branchId: otherBranchId };
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [healthRecord],
    );
    const result = await getHealthRecord(mockDb, 'minor-1', crossBranchGuardian);
    expect(result).toEqual(healthRecord);
  });
});

describe('upsertHealthRecord', () => {
  it('inserts a new record when none exists and stamps consent', async () => {
    // select 1: member; select 2: SG branches (admin → skipped, but harness tolerates); select 3: existing record → none
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [],
    );
    setupInsert([{ ...healthRecord, photoMediaConsent: true, consentRecordedBy: adminAuth.memberId }]);
    const result = await upsertHealthRecord(
      mockDb,
      'minor-1',
      { medicalConditions: 'Asthma', photoMediaConsent: true },
      adminAuth,
    );
    expect(mockDb.insert).toHaveBeenCalled();
    expect(result.consentRecordedBy).toBe(adminAuth.memberId);
    expect(result.photoMediaConsent).toBe(true);
  });

  it('updates an existing record when present', async () => {
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [{ id: 'hr-1' }],
    );
    setupUpdate([{ ...healthRecord, medicalConditions: 'Peanut allergy' }]);
    const result = await upsertHealthRecord(
      mockDb,
      'minor-1',
      { medicalConditions: 'Peanut allergy' },
      adminAuth,
    );
    expect(mockDb.update).toHaveBeenCalled();
    expect(result.medicalConditions).toBe('Peanut allergy');
  });

  it('throws ForbiddenError when the viewer lacks safeguarding access', async () => {
    setupSelectSequence(
      [{ id: 'minor-1', homeBranchId: branchId, memberType: 'member', dateOfBirth: '2016-01-01', guardianMemberId: guardianId }],
      [],
    );
    await expect(upsertHealthRecord(mockDb, 'minor-1', { medicalConditions: 'x' }, leaderAuth))
      .rejects.toThrow('do not have safeguarding access');
  });

  it('throws NotFoundError for a missing member', async () => {
    setupSelectSequence([]);
    await expect(upsertHealthRecord(mockDb, 'minor-1', { medicalConditions: 'x' }, adminAuth))
      .rejects.toThrow('Member not found');
  });
});

describe('listUnguardedMinors', () => {
  // The query now counts guardian LINKS and aggregates their names, rather
  // than left-joining one column: "nobody was ever named" and "everyone named
  // is deactivated" are different rows, and a child can have several.
  const unguardedRow = {
    id: 'minor-1',
    firstName: 'Lily',
    lastName: 'Thompson',
    dateOfBirth: '2016-01-01',
    homeBranchId: branchId,
    branchName: 'Lagos Branch',
    linkedGuardianCount: 0,
    guardianNames: null,
    emergencyContactName: null,
  };

  it('admin gets the list (no capability query) with guardianStatus "none"', async () => {
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    const result = await listUnguardedMinors(mockDb, adminAuth, PAGE_1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]!.guardianStatus).toBe('none');
    expect(result.data[0]!.guardianNames).toBeNull();
  });

  it('maps an inactive-guardian row to guardianStatus "inactive" with the names', async () => {
    setupSelectSequence(
      [{ ...unguardedRow, linkedGuardianCount: 2, guardianNames: 'Emma Thompson, Joseph Thompson' }],
      [{ value: 1 }],
    );
    const result = await listUnguardedMinors(mockDb, adminAuth, PAGE_1);
    expect(result.data[0]!.guardianStatus).toBe('inactive');
    // Both named guardians, primary first — the point of the aggregate.
    expect(result.data[0]!.guardianNames).toBe('Emma Thompson, Joseph Thompson');
  });

  it('allows a Safeguarding Lead scoped to the branch', async () => {
    // One select: the minors query. Authority is read off the caller's grants,
    // so there is no lookup query any more.
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    const result = await listUnguardedMinors(mockDb, sgLeadSameBranchAuth, PAGE_1);
    expect(result.data).toHaveLength(1);
  });

  it('forbids a caller with no safeguarding grant', async () => {
    await expect(listUnguardedMinors(mockDb, leaderAuth, PAGE_1))
      .rejects.toThrow('need safeguarding access');
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('forbids a BRANCH ADMIN — branch administration is not safeguarding standing', async () => {
    // This gate used to accept an UNSCOPED `branch:read`, so a branch admin of
    // any branch could list any other branch's minors.
    await expect(listUnguardedMinors(mockDb, branchAdminSameBranchAuth, { ...PAGE_1, branchId }))
      .rejects.toThrow('need safeguarding access');
  });

  it('forbids a Safeguarding Lead querying a branch they do not cover', async () => {
    // Holds SG-Lead in otherBranchId only; asks about branchId.
    await expect(listUnguardedMinors(mockDb, sgLeadOtherBranchAuth, { ...PAGE_1, branchId }))
      .rejects.toThrow('need safeguarding access');
  });

  it('allows a church-scoped SafeguardingHead to query any branch', async () => {
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    const result = await listUnguardedMinors(mockDb, sgHeadAuth, { ...PAGE_1, branchId });
    expect(result.data).toHaveLength(1);
  });

  /**
   * A branch that has never worked this queue accumulates, and the screen
   * rendered every row with nothing saying how many there were. The count
   * line is the point: a Safeguarding Lead looking at fifty children needs to
   * know whether fifty is all of them.
   */
  it('windows the page and counts the whole queue', async () => {
    setupSelectSequence([unguardedRow], [{ value: 73 }]);
    const result = await listUnguardedMinors(mockDb, adminAuth, { page: 2, limit: 50 });

    expect(result.meta).toEqual({ page: 2, limit: 50, total: 73, totalPages: 2 });
    expect(selectChain(0)['limit']).toHaveBeenCalledWith(50);
    expect(selectChain(0)['offset']).toHaveBeenCalledWith(50);
    // The count is of the queue, so it must not carry the window.
    expect(selectChain(1)['limit']).not.toHaveBeenCalled();
    expect(selectChain(1)['offset']).not.toHaveBeenCalled();
  });

  it('counts the same branch the page is drawn from', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listUnguardedMinors(mockDb, sgHeadAuth, { ...PAGE_1, branchId });
    expect(boundValues(selectChain(1)['where']!.mock.calls[0]![0])).toContain(branchId);
  });

  /**
   * A guardian link names another MEMBER, so it can only ever describe an
   * adult who has a login here. A child whose mother worships at a different
   * church cannot have one however complete her details are, so this queue
   * flagged that child in red permanently and nothing a Safeguarding Lead
   * could do would clear the row.
   *
   * `boundValues` cannot see this condition: it binds no parameter, so a test
   * written that way passes just as happily with the whole predicate deleted.
   * Hence `referencedColumns`.
   */
  it('lets a telephone number on the child own record clear the queue', async () => {
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    await listUnguardedMinors(mockDb, adminAuth, PAGE_1);

    const where = referencedColumns(selectChain(0)['where']!.mock.calls[0]![0]);
    expect(where).toContain('emergency_contact_phone');
  });

  /**
   * The NUMBER, not the name. A name with nobody to ring is not a contact, and
   * closing the row on it would drop a child the branch still cannot reach.
   */
  it('does not let a contact name alone clear the queue', async () => {
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    await listUnguardedMinors(mockDb, adminAuth, PAGE_1);

    const where = referencedColumns(selectChain(0)['where']!.mock.calls[0]![0]);
    expect(where).not.toContain('emergency_contact_name');
  });

  /**
   * The predicate is built once and spread into both queries. This is the
   * assertion that keeps it that way: a count over a different predicate than
   * the rows is a total describing a population nobody is looking at.
   */
  it('counts the queue over exactly the predicate the page uses', async () => {
    setupSelectSequence([unguardedRow], [{ value: 9 }]);
    await listUnguardedMinors(mockDb, adminAuth, PAGE_1);

    expect(referencedColumns(selectChain(1)['where']!.mock.calls[0]![0])).toEqual(
      referencedColumns(selectChain(0)['where']!.mock.calls[0]![0]),
    );
  });

  /**
   * The child's own branch, which the screen needs and had no way to get.
   *
   * The attach control is gated on safeguarding WRITE over the branch the
   * child is in. Without this field the browser's only option was to re-derive
   * the READER's active branch from home, secondary and the at-secondary flag,
   * a second implementation of a rule the server owns. Drop the column and the
   * gate silently evaluates against `undefined`, so nobody is offered the
   * action and nothing says why.
   */
  it('carries the branch the child is in, for the screen to gate on', async () => {
    setupSelectSequence([unguardedRow], [{ value: 1 }]);
    const result = await listUnguardedMinors(mockDb, adminAuth, PAGE_1);
    expect(result.data[0]!.homeBranchId).toBe(branchId);
  });

  it('surfaces a half-recorded contact, because that is a different job', async () => {
    // In the queue, so there is no number. A name regardless means somebody is
    // known and nobody can be rung, which is "find the number" rather than
    // "find a guardian".
    setupSelectSequence(
      [{ ...unguardedRow, emergencyContactName: 'Grace Thompson' }],
      [{ value: 1 }],
    );
    const result = await listUnguardedMinors(mockDb, adminAuth, PAGE_1);
    expect(result.data[0]!.emergencyContactName).toBe('Grace Thompson');
    expect(result.data[0]!.guardianStatus).toBe('none');
  });
});

// ── listGuardians ──────────────────────────────────────────
//
// Without this read the detach endpoint was unreachable by construction:
// removing a guardian takes that guardian's member id, and nothing in either
// client could discover it. The queue carries a comma-joined string of names,
// and a name is not an id.
describe('listGuardians', () => {
  const childId = 'minor-1';
  /** The subject as `loadMemberForSafeguarding` selects it. */
  const childRow = {
    id: childId,
    homeBranchId: branchId,
    memberType: 'child',
    dateOfBirth: '2016-01-01',
  };
  const motherLink = {
    id: 'link-mother',
    memberId: childId,
    guardianMemberId: guardianId,
    guardianFirstName: 'Emma',
    guardianLastName: 'Thompson',
    guardianPhotoUrl: null,
    guardianBranchName: 'Lagos Branch',
    guardianIsActive: true,
    relationship: 'Mother',
    isPrimary: true,
  };

  it('returns the links for the Safeguarding Lead of the child branch', async () => {
    // select 1: the child; select 2: the viewer's guarded ids; select 3: links.
    setupSelectSequence([childRow], [], [motherLink]);
    const result = await listGuardians(mockDb, sgLeadSameBranchAuth, childId);
    expect(result).toEqual([motherLink]);
  });

  it('forbids a caller with no safeguarding standing over the child branch', async () => {
    setupSelectSequence([childRow], []);
    await expect(listGuardians(mockDb, sgLeadOtherBranchAuth, childId))
      .rejects.toThrow('do not have safeguarding access');
  });

  it('forbids a BRANCH ADMIN — branch administration is not safeguarding standing', async () => {
    setupSelectSequence([childRow], []);
    await expect(listGuardians(mockDb, branchAdminSameBranchAuth, childId))
      .rejects.toThrow('do not have safeguarding access');
  });

  it('throws NotFound for a member who does not exist', async () => {
    setupSelectSequence([]);
    await expect(listGuardians(mockDb, adminAuth, childId)).rejects.toThrow('Member not found');
  });

  /**
   * The deliberate asymmetry with the two writes. They gate on
   * `safeguarding:write` and admit no guardian bypass, so a parent cannot add
   * a second guardian to their own child. The read admits a guardian, so a
   * mother can see that the father is linked too, which widens nothing: she
   * already holds the child's whole record.
   *
   * `guardianAuth` carries no grants at all, so the guarded-id set is the only
   * thing that can allow this.
   */
  it('admits an active guardian of the child, so one parent sees the other', async () => {
    setupSelectSequence([childRow], [{ memberId: childId }], [motherLink]);
    const result = await listGuardians(mockDb, guardianAuth, childId);
    expect(result).toEqual([motherLink]);
  });

  /**
   * A guardian link is branch-independent, so this list can name an adult at a
   * branch the reader holds nothing over. Carrying their direct line here
   * would hand a Safeguarding Lead at one branch the contact details of a
   * member at another, through a screen about somebody else entirely.
   */
  it('carries no telephone number or email for the guardian', async () => {
    setupSelectSequence([childRow], [], [motherLink]);
    await listGuardians(mockDb, sgLeadSameBranchAuth, childId);

    const fields = (mockDb.select as ReturnType<typeof vi.fn>).mock.calls[2]![0] as Record<
      string,
      unknown
    >;
    expect(Object.keys(fields).filter((k) => /phone|email|address/i.test(k))).toEqual([]);
  });

  /**
   * Two different "inactive"s meet here and only one of them filters. A
   * DETACHED link is revoked and is left out. A live link whose ADULT has been
   * deactivated stays in, because that is precisely what the queue reports as
   * `guardianStatus: 'inactive'`, and a screen that dropped those rows would
   * show an empty guardian list beside a chip naming two people.
   */
  it('keeps a live link whose adult has been deactivated', async () => {
    const standDown = { ...motherLink, guardianIsActive: false };
    setupSelectSequence([childRow], [], [standDown]);
    const result = await listGuardians(mockDb, sgLeadSameBranchAuth, childId);
    expect(result).toEqual([standDown]);

    // Two filters, both on the link: the subject and whether the link is live.
    // A third would mean somebody had added `eq(guardian.isActive, true)` and
    // quietly hidden the rows the queue is reporting.
    expect(referencedColumns(selectChain(2)['where']!.mock.calls[0]![0])).toEqual([
      'member_id',
      'is_active',
    ]);
  });
});

// ── Guardian links: attach / detach ────────────────────────
//
// The resolution path for the unguarded-minors list. Before this existed the
// list reported a safeguarding problem nobody could act on: the only writes to
// member_guardians were `createMemberShell` (always a brand-new member) and the
// first-time-visitor form (gated to subjects it minted itself).
//
// The gate is `safeguarding:write` scoped to the SUBJECT's home branch, because
// writing the link IS the access-control decision — `hasHealthRecordAccess`
// grants on `guardedMemberIds.has(member.id)`. These tests prove the gate, and
// prove the ACCESS the link confers rather than merely the row.
describe('attachGuardian / detachGuardian', () => {
  const childId = 'child-guardian-1';
  const linkId = 'link-1';

  /** The subject as loaded by `loadGuardianLinkSubject` — a protected minor. */
  const childSubject = {
    id: childId,
    homeBranchId: branchId,
    memberType: 'child',
    dateOfBirth: '2016-01-01',
    isActive: true,
  };
  /** An adult, eligible to carry responsibility. */
  const adultGuardian = {
    id: guardianId,
    memberType: 'member',
    dateOfBirth: '1990-01-01',
    isActive: true,
  };
  const newLinkRow = {
    id: linkId,
    memberId: childId,
    guardianMemberId: guardianId,
    relationship: 'Mother',
    isPrimary: false,
    isActive: true,
  };

  /** Selects for a clean attach: subject, guardian, no existing link, new link. */
  function armAttach(subject: unknown = childSubject, guardian: unknown = adultGuardian) {
    setupSelectSequence([subject], [guardian], [], [newLinkRow]);
    setupInsertTracked([], []);
    setupUpdateTracked([]);
  }

  it('lets a Safeguarding Lead for the subject branch attach a guardian', async () => {
    armAttach();
    const { attachGuardian } = await import('./service');
    const link = await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
      relationship: 'Mother',
    });

    const rows = guardianLinkRows();
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      memberId: childId,
      guardianMemberId: guardianId,
      relationship: 'Mother',
    });
    expect(link?.id).toBe(linkId);
  });

  it('grants the new guardian safeguarding access to the child', async () => {
    // The row is not the point — the access is. Once the link is active,
    // `getViewerGuardedMemberIds` returns the child for that guardian and the
    // health record opens, with no grant of any kind on the caller.
    armAttach();
    const { attachGuardian, getHealthRecord } = await import('./service');
    await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
    });

    // select 1: the child. select 2: the guardianship prefetch, now returning
    // the link attachGuardian just wrote. select 3: the health record.
    setupSelectSequence(
      [{ ...minorMember, id: childId, homeBranchId: branchId, memberType: 'child' }],
      [{ memberId: childId }],
      [{ memberId: childId, medicalConditions: 'Asthma' }],
    );
    const record = await getHealthRecord(mockDb, childId, guardianAuth);
    expect(record?.medicalConditions).toBe('Asthma');
  });

  it('refuses a BranchAdmin of the subject own branch — the point of the gate', async () => {
    // A BranchAdmin holds `branch:write` and may edit the member, but branch
    // administration is not safeguarding standing: handing out sight of a
    // child's health record is not an administrative act.
    setupSelectSequence([childSubject]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, branchAdminSameBranchAuth, childId, { guardianMemberId: guardianId }),
    ).rejects.toThrow('need safeguarding access');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('refuses a Safeguarding Lead who covers a different branch', async () => {
    setupSelectSequence([childSubject]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadOtherBranchAuth, childId, { guardianMemberId: guardianId }),
    ).rejects.toThrow('need safeguarding access');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('lets a platform admin attach', async () => {
    armAttach();
    const { attachGuardian } = await import('./service');
    const link = await attachGuardian(mockDb, adminAuth, childId, {
      guardianMemberId: guardianId,
    });
    expect(link?.id).toBe(linkId);
  });

  it('lets a church-scoped SafeguardingHead attach in any branch', async () => {
    // A church grant satisfies a branch target; the reverse never holds.
    armAttach();
    const { attachGuardian } = await import('./service');
    const link = await attachGuardian(mockDb, sgHeadAuth, childId, {
      guardianMemberId: guardianId,
    });
    expect(link?.id).toBe(linkId);
  });

  it('refuses making a member their own guardian', async () => {
    // linkGuardians drops self-links silently, so without this the request
    // would report success for a row it never wrote.
    setupSelectSequence([childSubject]);
    setupInsertTracked([]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, childId, { guardianMemberId: childId }),
    ).rejects.toThrow('cannot be their own guardian');
    expect(guardianLinkRows()).toHaveLength(0);
  });

  it('refuses a guardian who is themselves under 16', async () => {
    // One child must not become responsible for another, and the link would
    // hand them sight of that child's health record.
    armAttach(childSubject, {
      id: 'kid-2',
      memberType: 'child',
      dateOfBirth: '2017-01-01',
      isActive: true,
    });
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, childId, { guardianMemberId: 'kid-2' }),
    ).rejects.toThrow('under 16 cannot be a guardian');
    expect(guardianLinkRows()).toHaveLength(0);
  });

  it('refuses attaching a guardian to an adult subject', async () => {
    // hasHealthRecordAccess does not check minor status, so an adult subject
    // would let a safeguarding holder give a third party standing access to an
    // adult member's health record.
    setupSelectSequence([
      {
        id: 'adult-1',
        homeBranchId: branchId,
        memberType: 'member',
        dateOfBirth: '1988-01-01',
        isActive: true,
      },
    ]);
    setupInsertTracked([]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, 'adult-1', { guardianMemberId: guardianId }),
    ).rejects.toThrow('under 16');
    expect(guardianLinkRows()).toHaveLength(0);
  });

  it('refuses re-linking a guardian who is already active', async () => {
    // onConflictDoNothing would make this a silent no-op reported as success.
    setupSelectSequence([childSubject], [adultGuardian], [{ id: linkId }]);
    setupInsertTracked([]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, childId, { guardianMemberId: guardianId }),
    ).rejects.toThrow('already an active guardian');
    expect(guardianLinkRows()).toHaveLength(0);
  });

  it('allows a guardian whose home branch differs from the child', async () => {
    // Deliberate: guardian access is branch-independent so a parent who
    // attends another branch still reaches their own child. Authority is
    // checked on the SUBJECT's branch, which is the record being opened up.
    armAttach(childSubject, { ...adultGuardian, homeBranchId: otherBranchId });
    const { attachGuardian } = await import('./service');
    const link = await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
    });
    expect(link?.id).toBe(linkId);
  });

  it('does not mark a non-primary attach as primary', async () => {
    // linkGuardians defaults a LONE link to primary, which is right when
    // minting a record and wrong here: uq_member_guardians_primary would
    // refuse a second primary and onConflictDoNothing would swallow the miss,
    // losing the link while reporting success.
    armAttach();
    const { attachGuardian } = await import('./service');
    await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
    });
    expect(guardianLinkRows()[0]).toMatchObject({ isPrimary: false });
    // No demotion was needed, so nothing was updated.
    expect(updateSetArgs).toHaveLength(0);
  });

  it('demotes the existing primary when the new link claims primary', async () => {
    armAttach();
    const { attachGuardian } = await import('./service');
    await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
      isPrimary: true,
    });
    // The standing primary is demoted rather than letting the unique index
    // reject the insert. The old link stays active — only primacy moves.
    expect(updateSetArgs).toHaveLength(1);
    expect(updateSetArgs[0]).toMatchObject({ isPrimary: false });
    expect(guardianLinkRows()[0]).toMatchObject({ isPrimary: true });
  });

  it('writes a guardian_linked audit row naming the actor and the subject', async () => {
    armAttach();
    const { attachGuardian } = await import('./service');
    await attachGuardian(mockDb, sgLeadSameBranchAuth, childId, {
      guardianMemberId: guardianId,
      relationship: 'Mother',
    });

    const row = auditRow();
    expect(row).toBeDefined();
    expect(row).toMatchObject({
      actorMemberId: sgLeadSameBranchAuth.memberId,
      action: 'guardian_linked',
      outcome: 'success',
      targetType: 'member_guardian',
      targetId: linkId,
    });
    expect(row!['metadata']).toMatchObject({
      guardedMemberId: childId,
      guardianMemberId: guardianId,
      branchId,
      relationship: 'Mother',
    });
  });

  // ── Unlink ───────────────────────────────────────────────

  it('deactivates the link rather than deleting it', async () => {
    // Grant resolution filters on isActive, so flipping the flag is what
    // revokes access — and destroying the record of who once had sight of a
    // child's data is the opposite of what a safeguarding audit needs.
    setupSelectSequence([childSubject], [{ id: linkId, isPrimary: true }]);
    setupUpdateTracked([{ id: linkId, isActive: false }]);
    setupInsertTracked([]);
    const { detachGuardian } = await import('./service');
    const result = await detachGuardian(mockDb, sgLeadSameBranchAuth, childId, guardianId);

    expect(updateSetArgs).toHaveLength(1);
    expect(updateSetArgs[0]).toMatchObject({ isActive: false, isPrimary: false });
    expect(result).toMatchObject({ id: linkId, isActive: false });
  });

  it('leaves the former guardian without access once unlinked', async () => {
    setupSelectSequence([childSubject], [{ id: linkId, isPrimary: true }]);
    setupUpdateTracked([{ id: linkId, isActive: false }]);
    setupInsertTracked([]);
    const { detachGuardian, getHealthRecord } = await import('./service');
    await detachGuardian(mockDb, sgLeadSameBranchAuth, childId, guardianId);

    // The guardianship prefetch now returns nothing for them — the deactivated
    // row is filtered out — and the former guardian holds no grant.
    setupSelectSequence(
      [{ ...minorMember, id: childId, homeBranchId: branchId, memberType: 'child' }],
      [],
    );
    await expect(getHealthRecord(mockDb, childId, guardianAuth)).rejects.toThrow(
      'do not have safeguarding access',
    );
  });

  it('writes a guardian_unlinked audit row', async () => {
    setupSelectSequence([childSubject], [{ id: linkId, isPrimary: true }]);
    setupUpdateTracked([{ id: linkId, isActive: false }]);
    setupInsertTracked([]);
    const { detachGuardian } = await import('./service');
    await detachGuardian(mockDb, sgLeadSameBranchAuth, childId, guardianId);

    const row = auditRow();
    expect(row).toMatchObject({
      actorMemberId: sgLeadSameBranchAuth.memberId,
      action: 'guardian_unlinked',
      outcome: 'success',
      targetType: 'member_guardian',
      targetId: linkId,
    });
    expect(row!['metadata']).toMatchObject({
      guardedMemberId: childId,
      guardianMemberId: guardianId,
      wasPrimary: true,
    });
  });

  it('refuses an unlink from a caller without safeguarding write on that branch', async () => {
    setupSelectSequence([childSubject]);
    const { detachGuardian } = await import('./service');
    await expect(
      detachGuardian(mockDb, branchAdminSameBranchAuth, childId, guardianId),
    ).rejects.toThrow('need safeguarding access');
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('404s when there is no active link to remove', async () => {
    setupSelectSequence([childSubject], []);
    setupUpdateTracked([]);
    const { detachGuardian } = await import('./service');
    await expect(
      detachGuardian(mockDb, sgLeadSameBranchAuth, childId, guardianId),
    ).rejects.toThrow('Guardian link not found');
    expect(updateSetArgs).toHaveLength(0);
  });

  it('unlinks from an adult subject, unlike attach', async () => {
    // Asymmetric on purpose: a link that should not exist — over an adult, or
    // left by older data — has to be removable, and refusing on the subject's
    // age would strand exactly the rows most worth removing.
    setupSelectSequence(
      [
        {
          id: 'adult-1',
          homeBranchId: branchId,
          memberType: 'member',
          dateOfBirth: '1988-01-01',
          isActive: true,
        },
      ],
      [{ id: linkId, isPrimary: false }],
    );
    setupUpdateTracked([{ id: linkId, isActive: false }]);
    setupInsertTracked([]);
    const { detachGuardian } = await import('./service');
    const result = await detachGuardian(mockDb, sgLeadSameBranchAuth, 'adult-1', guardianId);
    expect(result).toMatchObject({ isActive: false });
  });

  it('404s on an inactive subject', async () => {
    setupSelectSequence([{ ...childSubject, isActive: false }]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, childId, { guardianMemberId: guardianId }),
    ).rejects.toThrow('Member not found');
  });

  it('404s on a guardian who does not exist', async () => {
    setupSelectSequence([childSubject], []);
    setupInsertTracked([]);
    const { attachGuardian } = await import('./service');
    await expect(
      attachGuardian(mockDb, sgLeadSameBranchAuth, childId, { guardianMemberId: 'nobody' }),
    ).rejects.toThrow('Guardian not found');
    expect(guardianLinkRows()).toHaveLength(0);
  });
});

// ── Audit coverage for member data access ─────────────────
//
// These close the gap `docs/security/incident-response.md` §2 named: a
// data-exfiltration or tampering incident could not be scoped, because
// neither the CSV export nor a member edit left any trace. UK GDPR Article 33
// allows 72 hours to decide whether a breach needs reporting, and that
// decision needs to know who touched what.
//
// They also guard the opposite failure. An audit log that copies field values
// out of `members` becomes a second store of the same personal data, under a
// different retention period and a different access gate — so these assert on
// what is NOT recorded as much as on what is.

describe('audit coverage for member data access', () => {
  describe('member_updated', () => {
    it('records who changed whose record, and which fields', async () => {
      setupSelect([{ id: memberId, phone: '000-original' }]);
      setupUpdateTracked([{ ...sampleMemberFull, phone: '999-new' }]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await updateMember(mockDb, memberId, { phone: '999-new', city: 'Lagos' }, adminAuth);

      const row = auditRow();
      expect(row).toBeDefined();
      expect(row?.['action']).toBe('member_updated');
      expect(row?.['outcome']).toBe('success');
      expect(row?.['actorMemberId']).toBe(adminAuth.memberId);
      expect(row?.['targetType']).toBe('member');
      expect(row?.['targetId']).toBe(memberId);
      // Sorted, so the assertion does not depend on payload key order.
      expect((row?.['metadata'] as Record<string, unknown>)['fields']).toEqual(['city', 'phone']);
    });

    it('never records the field values, only their names', async () => {
      setupSelect([{ id: memberId, phone: '000-original' }]);
      setupUpdateTracked([{ ...sampleMemberFull, phone: '07700900123' }]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await updateMember(
        mockDb,
        memberId,
        { phone: '07700900123', emergencyContactName: 'Jane Doe' },
        adminAuth,
      );

      // The whole metadata blob, serialised, must not leak the personal data.
      const serialised = JSON.stringify(auditRow()?.['metadata']);
      expect(serialised).not.toContain('07700900123');
      expect(serialised).not.toContain('Jane Doe');
      expect(serialised).toContain('emergencyContactName');
      expect(serialised).toContain('phone');
    });

    it('records a self-edit too, marked as one', async () => {
      // The admin-edit NOTIFICATION stays silent on self-edits by design. The
      // audit trail must not — "the member did it themselves" is a finding, not
      // a reason to write nothing.
      setupSelect([{ id: memberId, phone: '000-original' }]);
      setupUpdateTracked([{ ...sampleMemberFull, phone: '999-new' }]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await updateMember(mockDb, memberId, { phone: '999-new' }, memberAuth);

      const row = auditRow();
      expect(row?.['action']).toBe('member_updated');
      expect((row?.['metadata'] as Record<string, unknown>)['selfEdit']).toBe(true);
      expect(row?.['actorMemberId']).toBe(memberId);
    });

    it('marks an admin edit as not a self-edit', async () => {
      setupSelect([{ id: memberId, phone: '000-original' }]);
      setupUpdateTracked([{ ...sampleMemberFull, phone: '999-new' }]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await updateMember(mockDb, memberId, { phone: '999-new' }, adminAuth);

      expect((auditRow()?.['metadata'] as Record<string, unknown>)['selfEdit']).toBe(false);
    });

    it('writes no audit row when the member does not exist', async () => {
      // The update never happened, so there is nothing to record. A row here
      // would be a false positive in a breach investigation.
      setupSelect([]);
      setupUpdateTracked([]);
      setupInsertTracked([]);

      await expect(updateMember(mockDb, memberId, { phone: '999' }, adminAuth)).rejects.toThrow(
        'Member not found',
      );
      expect(auditRow()).toBeUndefined();
    });
  });

  describe('member_exported', () => {
    const csvRow = {
      firstName: 'John', lastName: 'Doe', email: 'john@test.com', phone: '123456',
      gender: 'Male', dateOfBirth: null, address: null, city: 'Lagos',
      branchName: 'Lagos Branch', membershipDate: '2024-01-01',
      emergencyContactName: null, emergencyContactPhone: null,
      emergencyContactRelationship: null, systemRole: 'member', approvalStatus: 'approved',
    };

    it('records the export, with the row count and an all-branches scope for an admin', async () => {
      setupSelect([csvRow, csvRow]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await exportMembersCsv(mockDb, adminAuth);

      const row = auditRow();
      expect(row).toBeDefined();
      expect(row?.['action']).toBe('member_exported');
      expect(row?.['actorMemberId']).toBe(adminAuth.memberId);
      expect(row?.['targetType']).toBe('member_directory');
      const meta = row?.['metadata'] as Record<string, unknown>;
      expect(meta['rowCount']).toBe(2);
      expect(meta['scope']).toBe('all_branches');
      expect(meta['format']).toBe('csv');
    });

    it('names the granted branches for a non-admin, so the blast radius is on the row', async () => {
      setupSelectSequence([csvRow], []);
      setupInsertTracked([{ id: 'audit-1' }]);

      await exportMembersCsv(mockDb, branchAdminSameBranchAuth);

      const meta = auditRow()?.['metadata'] as Record<string, unknown>;
      expect(meta['scope']).toBe('granted_branches');
      expect(meta['branchIds']).toEqual([branchId]);
    });

    it('records an empty export, because a zero-row pull is still a pull', async () => {
      setupSelect([]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await exportMembersCsv(mockDb, adminAuth);

      expect((auditRow()?.['metadata'] as Record<string, unknown>)['rowCount']).toBe(0);
    });

    it('never records which members were in the file', async () => {
      // Listing the ids would make the audit row a map of the breach rather
      // than a description of it.
      setupSelect([csvRow]);
      setupInsertTracked([{ id: 'audit-1' }]);

      await exportMembersCsv(mockDb, adminAuth);

      const serialised = JSON.stringify(auditRow()?.['metadata']);
      expect(serialised).not.toContain('john@test.com');
      expect(serialised).not.toContain('John');
      expect(serialised).not.toContain('Doe');
    });

    it('writes no audit row when the caller is refused the export', async () => {
      setupInsertTracked([]);
      await expect(exportMembersCsv(mockDb, fellowshipLeaderAuth)).rejects.toThrow(
        'You have no branch to export',
      );
      expect(auditRow()).toBeUndefined();
    });
  });

  it('declares both actions in AUDIT_ACTIONS, so the settings screen can label them', async () => {
    const { AUDIT_ACTIONS: actions, AUDIT_ACTION_LABEL: labels } = await import('@kairos/types');
    expect(actions).toContain('member_updated');
    expect(actions).toContain('member_exported');
    expect(labels['member_updated']).toBeTruthy();
    expect(labels['member_exported']).toBeTruthy();
  });
});

// ── Group C: approving a signup is scoped to the signup's branch ───────────
//
// `approveMember` gated on a scope-less `branch:read` and never read the
// member's branch at all, so a Branch Data Admin for one branch could approve
// or reject every pending signup in the church. The member's branch is now
// read and the capability checked against it.

const APPROVE_HOME = '220e8400-0000-0000-0000-0000000000b1';
const APPROVE_GRANTED = '220e8400-0000-0000-0000-0000000000b2';

const approverElsewhere = {
  ...grantedElsewhere({ home: APPROVE_HOME, granted: APPROVE_GRANTED }),
  memberId: '000-approver',
};

function pendingSignupIn(branch: string) {
  return {
    id: memberId,
    approvalStatus: 'pending',
    email: 'pending@test.com',
    firstName: 'Pending',
    homeBranchId: branch,
    secondaryBranchId: null,
    isAtSecondaryBranch: false,
  };
}

describe('approveMember: scoped to the branch the signup belongs to', () => {
  it("refuses a signup in the approver's own branch when the grant is elsewhere", async () => {
    setupSelect([pendingSignupIn(APPROVE_HOME)]);
    setupUpdate([{ ...sampleMemberFull, approvalStatus: 'approved' }]);
    await expect(approveMember(mockDb, memberId, true, approverElsewhere)).rejects.toThrow(
      'You can only approve members in a branch you administer',
    );
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('refuses a signup in a branch held by nobody', async () => {
    setupSelect([pendingSignupIn('220e8400-0000-0000-0000-0000000000b3')]);
    setupUpdate([{ ...sampleMemberFull, approvalStatus: 'approved' }]);
    await expect(approveMember(mockDb, memberId, false, approverElsewhere)).rejects.toThrow(
      'You can only approve members in a branch you administer',
    );
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('allows a signup in the branch the grant names', async () => {
    setupSelect([pendingSignupIn(APPROVE_GRANTED)]);
    setupUpdate([{ ...sampleMemberFull, approvalStatus: 'approved' }]);
    await expect(approveMember(mockDb, memberId, true, approverElsewhere)).resolves.toBeDefined();
  });

  it('answers 404 before 403 for an unknown member id', async () => {
    // Pinning the one error this reorders. The branch a signup belongs to is
    // a fact about the member, so it cannot be checked before the member is
    // read, and an unknown id therefore reports "not found" to a caller who
    // might not have been allowed to read it.
    //
    // Bounded, not free: the route's own `requireCapability('signup:approve')`
    // turns away anyone who can approve nobody, so the only caller who sees
    // this already approves signups in some branch.
    setupSelect([]);
    await expect(approveMember(mockDb, memberId, true, approverElsewhere)).rejects.toThrow(
      'Member not found',
    );
  });
});

// ── Group B: enforceMemberAccess ───────────────────────────────────────────
//
// The riskiest guard in the sweep. Its comment said "branch-tier admins can
// read members in branches they admin"; the scope-less check it sat on read
// "anyone who administers ANY branch can read ANY member in the church". It
// took no branch, so it could not express the right answer at all.

const ACCESS_HOME = '220e8400-0000-0000-0000-0000000000d1';
const ACCESS_GRANTED = '220e8400-0000-0000-0000-0000000000d2';

const readerElsewhere = {
  ...grantedElsewhere({ home: ACCESS_HOME, granted: ACCESS_GRANTED }),
  memberId: '000-reader',
};

function memberBranchRow(branch: string) {
  return { homeBranchId: branch, secondaryBranchId: null, isAtSecondaryBranch: false };
}

describe('enforceMemberAccess: a grant reaches the members of the branches it names', () => {
  it("refuses a member in the reader's own branch when the grant is elsewhere", async () => {
    setupSelectSequence([memberBranchRow(ACCESS_HOME)], []);
    await expect(getMemberRoles(mockDb, memberId, readerElsewhere)).rejects.toThrow(
      'You can only access members in a branch you administer',
    );
  });

  it('allows a member in the branch the grant names', async () => {
    setupSelectSequence([memberBranchRow(ACCESS_GRANTED)], []);
    await expect(getMemberRoles(mockDb, memberId, readerElsewhere)).resolves.toEqual([]);
  });

  it('lets anyone read their own record without reading a branch at all', async () => {
    // Self-access is checked before the capability, so the common case never
    // touches the database for a branch it does not need.
    setupSelectSequence([]);
    await expect(getMemberRoles(mockDb, memberId, memberAuth)).resolves.toEqual([]);
    expect((mockDb.select as ReturnType<typeof vi.fn>).mock.calls).toHaveLength(1);
  });

  it('refuses a stranger with no grants before touching the database', async () => {
    setupSelectSequence([memberBranchRow(ACCESS_HOME)], []);
    const stranger = { ...memberAuth, memberId: '000-stranger' };
    await expect(getMemberRoles(mockDb, memberId, stranger)).rejects.toThrow(
      'You can only access your own profile',
    );
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown member id, where it used to answer an empty list', async () => {
    // The one behaviour this reorders, pinned. `getMemberRoles` returned `[]`
    // for a member that does not exist, which is a lie about a member that
    // does not exist; `updateMember` already answered 404, so it is unchanged.
    setupSelectSequence([], []);
    await expect(getMemberRoles(mockDb, memberId, readerElsewhere)).rejects.toThrow(
      'Member not found',
    );
  });
});

// ── Group D: gate scope-lessly, then narrow to the WRONG branch ────────────
//
// Three writes shared one shape: check the capability with no scope, then
// narrow the query to `auth.branchId`. For a caller whose grant is elsewhere
// that composes into the exact inversion of the rule — a Chatham grant acting
// on Bristol and powerless on Chatham.
//
// These need a THIRD branch held by nobody. With only HOME and GRANTED every
// case is green before and after, because the old code reached HOME and the
// new code reaches GRANTED, and a single-branch test only ever looks at one.

const GD_HOME = '220e8400-0000-0000-0000-0000000000d1';
const GD_GRANTED = '220e8400-0000-0000-0000-0000000000d2';
const GD_FOREIGN = '220e8400-0000-0000-0000-0000000000d3';

const gdGrantElsewhere = {
  ...grantedElsewhere({ home: GD_HOME, granted: GD_GRANTED }),
  memberId: '000-gd-admin',
};
const gdNoGrants = {
  ...gdGrantElsewhere,
  grants: [] as never[],
  branchDataAdminBranchIds: [] as string[],
  branchSystemAdminBranchIds: [] as string[],
};

/** The branch ids a given select bound, as an array of leaf values. */
function gdBoundBranchIds(selectIndex = 0): unknown[] {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[selectIndex]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return boundValues(chain?.where.mock.calls[0]?.[0]);
}

describe('group D: a write narrows to the branches the grant NAMES', () => {
  // Each of the three is the same assertion against a different export, so
  // the table IS the list of writes that share the shape. Adding a fourth
  // without adding a row here shows up in review.
  const writes: Array<[string, (auth: typeof gdGrantElsewhere) => Promise<unknown>]> = [
    ['deactivateMember', (auth) => deactivateMember(mockDb, memberId, auth)],
    ['reactivateMember', (auth) => reactivateMember(mockDb, memberId, auth)],
    [
      'setMembershipClassCompleted',
      (auth) => setMembershipClassCompleted(mockDb, memberId, { completed: true, completedAt: new Date() }, auth),
    ],
  ];

  it.each(writes)('%s binds the granted branch and not the home branch', async (_name, run) => {
    setupSelect([{ id: memberId, isActive: false }]);
    setupUpdate([{ id: memberId }]);
    await run(gdGrantElsewhere).catch(() => {
      // Some of the three throw further down on the partial-mock DB. The
      // assertion is on the branch ids BOUND, which happens before that.
    });
    const bound = gdBoundBranchIds();
    expect(bound, 'the branch the grant names must be bound').toContain(GD_GRANTED);
    expect(bound, 'the home branch must NOT be bound — no grant there').not.toContain(GD_HOME);
    expect(bound).not.toContain(GD_FOREIGN);
  });

  it.each(writes)('%s refuses a caller with no grants at all', async (_name, run) => {
    // `branchIdsWithCapability`, not `branchIdsVisibleFor`: the home branch is
    // not added for free here, so no grant means no member is reachable.
    setupSelect([{ id: memberId, isActive: false }]);
    setupUpdate([{ id: memberId }]);
    await expect(run(gdNoGrants)).rejects.toThrow(/Only branch-tier admins/);
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});
