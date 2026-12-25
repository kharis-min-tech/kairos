import { describe, it, expect, vi, beforeEach } from 'vitest';
import { FunctionalRole } from '@kairos/types';
import { boundValues, churchGrant, grantedElsewhere, testAuth } from '../test-helpers';

// ── Flexible Drizzle mock builder ─────────────────────────
// Each chainable method returns itself, `.then()` resolves configured result.
function createChain(result: unknown = []) {
  const chain: Record<string, unknown> = {};
  const methods = [
    'select', 'from', 'where', 'innerJoin', 'leftJoin', 'groupBy', 'orderBy', 'limit',
    'insert', 'values', 'returning',
    'update', 'set', 'delete',
  ];
  for (const m of methods) {
    chain[m] = vi.fn().mockReturnValue(chain);
  }
  // Make the chain thenable so `await db.select()...` works
  chain['then'] = (resolve: (v: unknown) => void) => resolve(result);
  return chain;
}

let selectResult: unknown;
let insertResult: unknown;
let updateResult: unknown;

// Second-call select results (for secondary lookups within the same function)
let selectResults: unknown[];
let selectCallIndex: number;

const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
} as unknown as import('@kairos/database').Database;

function setupSelect(result: unknown) {
  selectResult = result;
  selectResults = [result];
  selectCallIndex = 0;
  (mockDb.select as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(selectResult));
}

function setupSelectSequence(...results: unknown[]) {
  selectResults = results;
  selectCallIndex = 0;
  const fn = mockDb.select as ReturnType<typeof vi.fn>;
  fn.mockImplementation(() => {
    const r = selectResults[selectCallIndex] ?? selectResults[selectResults.length - 1];
    selectCallIndex++;
    return createChain(r);
  });
}

function setupInsert(result: unknown) {
  insertResult = result;
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(insertResult));
}

function setupUpdate(result: unknown = undefined) {
  updateResult = result;
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(updateResult));
}

// ── Fixtures ──────────────────────────────────────────────

const regionId = '110e8400-0000-0000-0000-000000000001';
const branchId = '220e8400-0000-0000-0000-000000000002';
const memberId = '330e8400-0000-0000-0000-000000000003';
const leadershipId = '440e8400-0000-0000-0000-000000000004';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId: branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId: '000-member', email: 'member@test.com', systemRole: 'member' as const, branchId: branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherBranchAuth = { memberId: '000-other', email: 'other@test.com', systemRole: 'member' as const, branchId: 'other-branch-id', homeBranchId: 'other-branch-id', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleRegion = { id: regionId, regionName: 'North Region', country: 'Nigeria', createdAt: new Date(), updatedAt: new Date() };
const sampleBranch = {
  id: branchId, branchName: 'Lagos Branch', regionId, branchType: 'Main',
  address: '123 St', city: 'Lagos', postalCode: null, phone: null, email: null,
  establishedDate: null, isActive: true, createdAt: new Date(), updatedAt: new Date(),
};
const sampleLeadership = {
  id: leadershipId, branchId, memberId, role: 'Main Pastor',
  startDate: '2024-01-01', endDate: null, isCurrent: true,
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

// ── Region Tests ──────────────────────────────────────────

describe('listRegions', () => {
  it('returns each region with its branchCount coerced to a number', async () => {
    const { listRegions } = await import('./service');
    // The service uses a LEFT JOIN + COUNT(branches.id) — mock the pre-map
    // shape (branchCount arrives as a string/number/bigint from PG).
    setupSelect([{ ...sampleRegion, branchCount: '2' }]);
    const result = await listRegions(mockDb);
    expect(result).toEqual([{ ...sampleRegion, branchCount: 2 }]);
    expect(mockDb.select).toHaveBeenCalled();
  });
});

describe('createRegion', () => {
  it('creates a region when the (name, country) pair is unique', async () => {
    const { createRegion } = await import('./service');
    setupSelectSequence([]);
    setupInsert([sampleRegion]);

    const result = await createRegion(mockDb, { regionName: 'North Region', country: 'Nigeria' });
    expect(result).toEqual(sampleRegion);
  });

  it('rejects a duplicate (name, country) pair', async () => {
    const { createRegion } = await import('./service');
    setupSelectSequence([sampleRegion]);

    await expect(
      createRegion(mockDb, { regionName: 'North Region', country: 'Nigeria' }),
    ).rejects.toThrow('A region already exists for that continent and country');
  });
});

describe('updateRegion', () => {
  it('updates a region when it has no branches attached', async () => {
    const { updateRegion } = await import('./service');
    // 1) fetch existing region → found; 2) branch count → 0
    setupSelectSequence([sampleRegion], [{ value: 0 }]);
    const renamed = { ...sampleRegion, regionName: 'Africa', country: 'Kenya' };
    setupUpdate([renamed]);

    const result = await updateRegion(mockDb, regionId, {
      regionName: 'Africa',
      country: 'Kenya',
    });
    expect(result).toEqual(renamed);
  });

  it('is a no-op that returns the existing row when the input is empty', async () => {
    const { updateRegion } = await import('./service');
    setupSelectSequence([sampleRegion], [{ value: 0 }]);
    const result = await updateRegion(mockDb, regionId, {});
    expect(result).toEqual(sampleRegion);
    expect(mockDb.update).not.toHaveBeenCalled();
  });

  it('throws NotFoundError when the region does not exist', async () => {
    const { updateRegion } = await import('./service');
    setupSelectSequence([]); // region not found — no second select happens
    await expect(
      updateRegion(mockDb, regionId, { regionName: 'X', country: 'Y' }),
    ).rejects.toThrow('Region not found');
  });

  it('is blocked with a ConflictError when branches are attached', async () => {
    const { updateRegion } = await import('./service');
    setupSelectSequence([sampleRegion], [{ value: 3 }]);
    await expect(
      updateRegion(mockDb, regionId, { regionName: 'X', country: 'Y' }),
    ).rejects.toThrow('3 branches are still assigned to this region');
  });

  it('translates a Postgres 23505 unique-violation into a ConflictError', async () => {
    const { updateRegion } = await import('./service');
    setupSelectSequence([sampleRegion], [{ value: 0 }]);
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      const chain: Record<string, unknown> = {};
      chain['set'] = vi.fn().mockReturnValue(chain);
      chain['where'] = vi.fn().mockReturnValue(chain);
      chain['returning'] = vi.fn().mockRejectedValue(Object.assign(new Error('duplicate'), { code: '23505' }));
      return chain;
    });
    await expect(
      updateRegion(mockDb, regionId, { regionName: 'North Region', country: 'Nigeria' }),
    ).rejects.toThrow('A region already exists for that continent and country');
  });
});

describe('deleteRegion', () => {
  it('deletes when the region exists and has no branches', async () => {
    const { deleteRegion } = await import('./service');
    setupSelectSequence([{ id: regionId }], [{ value: 0 }]);
    const deleteFn = vi.fn().mockReturnValue({ where: vi.fn().mockResolvedValue(undefined) });
    (mockDb as unknown as { delete: typeof deleteFn }).delete = deleteFn;
    await expect(deleteRegion(mockDb, regionId)).resolves.toBeUndefined();
    expect(deleteFn).toHaveBeenCalled();
  });

  it('throws NotFoundError when the region does not exist', async () => {
    const { deleteRegion } = await import('./service');
    setupSelectSequence([]);
    await expect(deleteRegion(mockDb, regionId)).rejects.toThrow('Region not found');
  });

  it('is blocked with a ConflictError when branches are attached', async () => {
    const { deleteRegion } = await import('./service');
    setupSelectSequence([{ id: regionId }], [{ value: 1 }]);
    await expect(deleteRegion(mockDb, regionId)).rejects.toThrow('1 branch is still assigned to this region');
  });
});

// ── Branch CRUD Tests ─────────────────────────────────────

describe('listBranches', () => {
  it('should return all active branches for admin', async () => {
    const { listBranches } = await import('./service');
    const branchWithRegion = { ...sampleBranch, regionName: 'North Region' };
    setupSelect([branchWithRegion]);

    const result = await listBranches(mockDb, adminAuth);
    expect(result).toEqual([branchWithRegion]);
  });

  it('should return only own branch for non-admin', async () => {
    const { listBranches } = await import('./service');
    const branchWithRegion = { ...sampleBranch, regionName: 'North Region' };
    setupSelect([branchWithRegion]);

    const result = await listBranches(mockDb, memberAuth);
    expect(result).toEqual([branchWithRegion]);
  });
});

describe('getBranch', () => {
  it('should return branch for admin', async () => {
    const { getBranch } = await import('./service');
    const branchWithRegion = { ...sampleBranch, regionName: 'North Region' };
    setupSelect([branchWithRegion]);

    const result = await getBranch(mockDb, branchId, adminAuth);
    expect(result).toEqual(branchWithRegion);
  });

  it('should return branch for member of same branch', async () => {
    const { getBranch } = await import('./service');
    setupSelect([{ ...sampleBranch, regionName: 'North Region' }]);

    const result = await getBranch(mockDb, branchId, memberAuth);
    expect(result.id).toBe(branchId);
  });

  it('should throw ForbiddenError for member of different branch', async () => {
    const { getBranch } = await import('./service');

    await expect(
      getBranch(mockDb, branchId, otherBranchAuth),
    ).rejects.toThrow('Access denied to this branch');
  });

  it('should throw NotFoundError when branch does not exist', async () => {
    const { getBranch } = await import('./service');
    setupSelect([]);

    await expect(
      getBranch(mockDb, 'nonexistent-id', adminAuth),
    ).rejects.toThrow('Branch not found');
  });
});

describe('createBranch', () => {
  it('should create a branch when region exists', async () => {
    const { createBranch } = await import('./service');
    // First select: region exists; Insert: returns new branch
    setupSelectSequence([sampleRegion]);
    setupInsert([sampleBranch]);

    const result = await createBranch(mockDb, { branchName: 'Lagos Branch', regionId });
    expect(result).toEqual(sampleBranch);
  });

  it('should throw ValidationError for invalid region ID', async () => {
    const { createBranch } = await import('./service');
    setupSelectSequence([]);

    await expect(
      createBranch(mockDb, { branchName: 'Lagos Branch', regionId: 'bad-id' }),
    ).rejects.toThrow('Invalid region ID');
  });
});

describe('updateBranch', () => {
  it('should update a branch for admin', async () => {
    const { updateBranch } = await import('./service');
    // First select: branch exists
    setupSelectSequence([sampleBranch]);
    // Update returns updated branch
    const updated = { ...sampleBranch, branchName: 'Updated Branch' };
    setupUpdate([updated]);

    const result = await updateBranch(mockDb, branchId, { branchName: 'Updated Branch' }, adminAuth);
    expect(result).toEqual(updated);
  });

  it('should throw ForbiddenError for member of different branch', async () => {
    const { updateBranch } = await import('./service');

    await expect(
      updateBranch(mockDb, branchId, { branchName: 'Hack' }, otherBranchAuth),
    ).rejects.toThrow('Access denied to this branch');
  });

  it('should throw NotFoundError for non-existent branch', async () => {
    const { updateBranch } = await import('./service');
    setupSelectSequence([]);

    await expect(
      updateBranch(mockDb, 'nonexistent', { branchName: 'X' }, adminAuth),
    ).rejects.toThrow('Branch not found');
  });

  it('should validate regionId when changed', async () => {
    const { updateBranch } = await import('./service');
    // First select: branch exists; Second select: region not found
    setupSelectSequence([sampleBranch], []);

    await expect(
      updateBranch(mockDb, branchId, { regionId: 'bad-region' }, adminAuth),
    ).rejects.toThrow('Invalid region ID');
  });
});

describe('deleteBranch', () => {
  it('should soft-delete a branch with no active members', async () => {
    const { deleteBranch } = await import('./service');
    // First select: branch exists; Second select: member count = 0
    setupSelectSequence([sampleBranch], [{ count: 0 }]);
    setupUpdate([{ ...sampleBranch, isActive: false }]);

    const result = await deleteBranch(mockDb, branchId, adminAuth);
    expect(result!.isActive).toBe(false);
  });

  it('should throw NotFoundError for non-existent branch', async () => {
    const { deleteBranch } = await import('./service');
    setupSelectSequence([]);

    await expect(
      deleteBranch(mockDb, 'nonexistent', adminAuth),
    ).rejects.toThrow('Branch not found');
  });

  it('should throw ValidationError when branch has active members', async () => {
    const { deleteBranch } = await import('./service');
    setupSelectSequence([sampleBranch], [{ count: 5 }]);

    await expect(
      deleteBranch(mockDb, branchId, adminAuth),
    ).rejects.toThrow('Cannot deactivate branch with active members');
  });
});

// ── Leadership Tests ──────────────────────────────────────

describe('getBranchLeadership', () => {
  it('should return current leadership for branch', async () => {
    const { getBranchLeadership } = await import('./service');
    const leaderRow = { ...sampleLeadership, memberFirstName: 'John', memberLastName: 'Doe' };
    setupSelect([leaderRow]);

    const result = await getBranchLeadership(mockDb, branchId, adminAuth);
    expect(result).toEqual([leaderRow]);
  });

  it('should return all leadership including history when includeHistory is true', async () => {
    const { getBranchLeadership } = await import('./service');
    const currentLeader = { ...sampleLeadership, memberFirstName: 'John', memberLastName: 'Doe', isCurrent: true };
    const pastLeader = { ...sampleLeadership, id: 'past-id', memberFirstName: 'Jane', memberLastName: 'Smith', isCurrent: false, endDate: '2023-12-31' };
    setupSelect([currentLeader, pastLeader]);

    const result = await getBranchLeadership(mockDb, branchId, adminAuth, { includeHistory: true });
    expect(result).toHaveLength(2);
    expect(result).toEqual([currentLeader, pastLeader]);
  });

  it('should throw ForbiddenError for member of different branch', async () => {
    const { getBranchLeadership } = await import('./service');

    await expect(
      getBranchLeadership(mockDb, branchId, otherBranchAuth),
    ).rejects.toThrow('Access denied to this branch');
  });
});

describe('assignLeadership', () => {
  it('should assign leadership when member and branch exist', async () => {
    const { assignLeadership } = await import('./service');
    // Selects: branch exists, member exists, no existing assignment
    setupSelectSequence([sampleBranch], [{ id: memberId, isActive: true }], []);
    // Update for deactivating existing Main Pastor (no-op if none)
    setupUpdate(undefined);
    setupInsert([sampleLeadership]);

    const result = await assignLeadership(mockDb, branchId, { memberId, role: 'Main Pastor' }, adminAuth);
    expect(result).toEqual(sampleLeadership);
  });

  it('should throw NotFoundError when branch does not exist', async () => {
    const { assignLeadership } = await import('./service');
    setupSelectSequence([]);

    await expect(
      assignLeadership(mockDb, 'bad-branch', { memberId, role: 'Minister' }, adminAuth),
    ).rejects.toThrow('Branch not found');
  });

  it('should throw NotFoundError when member does not exist', async () => {
    const { assignLeadership } = await import('./service');
    setupSelectSequence([sampleBranch], []);

    await expect(
      assignLeadership(mockDb, branchId, { memberId: 'bad-member', role: 'Minister' }, adminAuth),
    ).rejects.toThrow('Member not found or inactive');
  });

  it('should throw ConflictError for duplicate assignment', async () => {
    const { assignLeadership } = await import('./service');
    // Branch exists, member exists, existing assignment found
    setupSelectSequence([sampleBranch], [{ id: memberId, isActive: true }], [sampleLeadership]);
    setupUpdate(undefined);

    await expect(
      assignLeadership(mockDb, branchId, { memberId, role: 'Main Pastor' }, adminAuth),
    ).rejects.toThrow('Member already holds this role in this branch');
  });
});

describe('removeLeadership', () => {
  it('should deactivate a leadership assignment', async () => {
    const { removeLeadership } = await import('./service');
    setupSelect([sampleLeadership]);
    const removed = { ...sampleLeadership, isCurrent: false, endDate: '2024-06-01' };
    setupUpdate([removed]);

    const result = await removeLeadership(mockDb, branchId, leadershipId, adminAuth);
    expect(result!.isCurrent).toBe(false);
  });

  it('should throw NotFoundError for non-existent leadership', async () => {
    const { removeLeadership } = await import('./service');
    setupSelect([]);

    await expect(
      removeLeadership(mockDb, branchId, 'bad-id', adminAuth),
    ).rejects.toThrow('Leadership assignment not found');
  });
});

// ── Phase 4: scope-aware enforceBranchAccess ──────────────
//
// A branch-admin who logs in with scope=branch:X is acting AS that branch.
// Even if they hold authority over multiple branches, this token narrows them
// to just X — any other branch in the URL is refused.

describe('scope=branch narrowing', () => {
  const otherBranchId = '220e8400-0000-0000-0000-000000000099';

  it('allows access when the URL branch matches the scope', async () => {
    const { getBranch } = await import('./service');
    setupSelect([sampleBranch]);
    const auth = {
      ...adminAuth,
      scope: { kind: 'branch' as const, id: branchId },
    };
    const result = await getBranch(mockDb, branchId, auth);
    expect(result).toEqual(sampleBranch);
  });

  it('refuses an admin acting on a different branch than their scope', async () => {
    // Even a system admin gets narrowed by scope. The "Branch System Admin —
    // London" picker option produces this exact token shape.
    const { getBranch } = await import('./service');
    const auth = {
      ...adminAuth,
      scope: { kind: 'branch' as const, id: branchId },
    };
    await expect(getBranch(mockDb, otherBranchId, auth)).rejects.toThrow(
      /outside your current branch scope/,
    );
  });

  it('refuses a branch-admin (BSA) acting on a different branch than their scope', async () => {
    const { updateBranch } = await import('./service');
    const auth = {
      memberId: '000-bsa',
      email: 'bsa@test.com',
      systemRole: 'member' as const,
      branchId,
      homeBranchId: branchId,
      branchSystemAdminBranchIds: [branchId, otherBranchId],
      branchDataAdminBranchIds: [], grants: [],
      scope: { kind: 'branch' as const, id: branchId },
    };
    await expect(
      updateBranch(mockDb, otherBranchId, { branchName: 'Hack' }, auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  // Defense-in-depth: each of the five write functions middleware-gates on the
  // branch param. Phase-5 hardening adds a service-side scope re-check so that
  // a scope-bound session can't be tricked into writing to a different branch
  // even if a hypothetical router refactor severs the middleware tie.

  it('deleteBranch refuses cross-scope target', async () => {
    const { deleteBranch } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      deleteBranch(mockDb, otherBranchId, auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('assignLeadership refuses cross-scope target', async () => {
    const { assignLeadership } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      assignLeadership(mockDb, otherBranchId, { memberId, role: 'Minister' }, auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('removeLeadership refuses cross-scope target', async () => {
    const { removeLeadership } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      removeLeadership(mockDb, otherBranchId, leadershipId, auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('assignBranchSystemAdmin refuses cross-scope target', async () => {
    const { assignBranchSystemAdmin } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      assignBranchSystemAdmin(mockDb, otherBranchId, memberId, auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('revokeBranchSystemAdmin refuses cross-scope target', async () => {
    const { revokeBranchSystemAdmin } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    await expect(
      revokeBranchSystemAdmin(mockDb, otherBranchId, 'assign-1', auth),
    ).rejects.toThrow(/outside your current branch scope/);
  });

  it('deleteBranch permits in-scope target', async () => {
    const { deleteBranch } = await import('./service');
    const auth = { ...adminAuth, scope: { kind: 'branch' as const, id: branchId } };
    setupSelectSequence([sampleBranch], [{ count: 0 }]);
    setupUpdate([{ ...sampleBranch, isActive: false }]);
    const result = await deleteBranch(mockDb, branchId, auth);
    expect(result!.isActive).toBe(false);
  });
});

// ────────────────────────────────────────────────────────────
// The branch pickers: what a grant-holder is offered
// ────────────────────────────────────────────────────────────
//
// Every branch picker on the web app reads `listBranches`, and mobile's
// pickers are being switched onto it in this PR. The two cases above do not
// discriminate: `memberAuth` carries no grants, so "only own branch" is the
// right answer before and after, and `adminAuth` passes either way.
//
// HOME is where the caller stands, GRANTED is the branch their grant names.
describe('listBranches / listWritableBranches — the set a picker is offered', () => {
  const HOME = '660e8400-e29b-41d4-a716-446655440000';
  const GRANTED = '660e8400-e29b-41d4-a716-446655440001';

  function capturingDb(rows: unknown[] = []) {
    const whereArgs: unknown[] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'innerJoin', 'orderBy']) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    chain['where'] = vi.fn((arg: unknown) => {
      whereArgs.push(arg);
      return chain;
    });
    chain['then'] = (resolve: (v: unknown) => void) => resolve(rows);
    // `select` must be the db's own mock, not the chain's: a test asserting
    // "no query was issued" against the chain's copy would never fail, since
    // nothing calls `chain.select`.
    const select = vi.fn(() => chain);
    return {
      db: { select } as unknown as import('@kairos/database').Database,
      whereArgs,
      select,
    };
  }

  const ids = (whereArgs: unknown[]) =>
    boundValues(whereArgs[0]).filter((v) => typeof v === 'string');

  it('offers the granted branch as well as home', async () => {
    const { listBranches } = await import('./service');
    const { db, whereArgs } = capturingDb();

    await listBranches(db, grantedElsewhere({ home: HOME, granted: GRANTED }));

    // Before this, a non-admin's list was pinned to `auth.branchId` alone, so
    // the one branch they held authority over was the one branch no picker
    // would offer them.
    expect(ids(whereArgs)).toContain(GRANTED);
    expect(ids(whereArgs)).toContain(HOME);
  });

  it('offers a member with no grants their own branch, and nothing else', async () => {
    const { listBranches } = await import('./service');
    const { db, whereArgs } = capturingDb();

    await listBranches(db, testAuth({ branchId: HOME }));

    const bound = ids(whereArgs);
    expect(bound).toContain(HOME);
    expect(bound).not.toContain(GRANTED);
  });

  it('binds no branch at all for a platform admin', async () => {
    const { listBranches } = await import('./service');
    const { db, whereArgs } = capturingDb();

    await listBranches(db, testAuth({ systemRole: 'admin', branchId: HOME }));

    expect(ids(whereArgs)).toHaveLength(0);
  });

  it('offers a church-scope grant every branch', async () => {
    const { listBranches } = await import('./service');
    const { db, whereArgs } = capturingDb();

    await listBranches(
      db,
      testAuth({ branchId: HOME, grants: [churchGrant(FunctionalRole.MembershipAdmin, HOME)] }),
    );

    // MembershipAdmin carries no branch capability, so it does not widen a
    // branch read: the church rule is only consulted once the capability
    // itself matches. This pins that, because "a church grant passes any
    // branch check" is a tempting and wrong summary.
    expect(ids(whereArgs)).toContain(HOME);
  });

  describe('listWritableBranches', () => {
    it('offers the granted branch but NOT the caller home branch', async () => {
      // The whole point of the separate list. A write picker that offered
      // HOME here would be offering a branch the server refuses, which is
      // what this PR exists to stop.
      const { listWritableBranches } = await import('./service');
      const { db, whereArgs } = capturingDb();

      await listWritableBranches(db, grantedElsewhere({ home: HOME, granted: GRANTED }));

      const bound = ids(whereArgs);
      expect(bound).toContain(GRANTED);
      expect(bound).not.toContain(HOME);
    });

    it('offers a member with no grants nothing, without querying', async () => {
      const { listWritableBranches } = await import('./service');
      const { db, select } = capturingDb();

      const result = await listWritableBranches(db, testAuth({ branchId: HOME }));

      expect(result).toEqual([]);
      expect(select).not.toHaveBeenCalled();
    });

    it('binds no branch at all for a platform admin', async () => {
      const { listWritableBranches } = await import('./service');
      const { db, whereArgs } = capturingDb();

      await listWritableBranches(db, testAuth({ systemRole: 'admin', branchId: HOME }));

      expect(ids(whereArgs)).toHaveLength(0);
    });
  });
});

// ────────────────────────────────────────────────────────────
//
// `listBranchLocations` is the one branch read that is deliberately NOT
// grant-filtered, so it needs its own proof. It feeds the fellowship map,
// and the map's whole job is to answer "where is the nearest one?" for a
// member who holds nothing anywhere.
//
// Before 25/12/2026 the map did not call any endpoint: it carried a literal
// array of five seed branches, so it showed the same five pins to everyone
// and never showed a real branch at all.
describe('listBranchLocations — the map set', () => {
  const HOME = '660e8400-e29b-41d4-a716-446655440000';
  const GRANTED = '660e8400-e29b-41d4-a716-446655440001';

  function capturingDb(rows: unknown[] = []) {
    const whereArgs: unknown[] = [];
    const chain: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'innerJoin', 'orderBy']) {
      chain[m] = vi.fn().mockReturnValue(chain);
    }
    chain['where'] = vi.fn((arg: unknown) => {
      whereArgs.push(arg);
      return chain;
    });
    chain['then'] = (resolve: (v: unknown) => void) => resolve(rows);
    const select = vi.fn(() => chain);
    return { db: { select } as unknown as import('@kairos/database').Database, whereArgs, select };
  }

  const ids = (whereArgs: unknown[]) =>
    boundValues(whereArgs[0]).filter((v) => typeof v === 'string');

  it('takes no auth, so it cannot be narrowed by one', async () => {
    const service = await import('./service');
    // One argument. A second would mean somebody had reintroduced the
    // filtering this function exists to avoid.
    expect(service.listBranchLocations).toHaveLength(1);
  });

  it('binds no branch id for a member holding nothing', async () => {
    const { listBranchLocations, listBranches } = await import('./service');

    const wide = capturingDb();
    await listBranchLocations(wide.db);

    const narrow = capturingDb();
    await listBranches(narrow.db, testAuth({ branchId: HOME }));

    // The differential is the point: the same caller gets one branch out of
    // `listBranches` and the whole church out of `listBranchLocations`.
    expect(ids(narrow.whereArgs)).toContain(HOME);
    expect(ids(wide.whereArgs)).toHaveLength(0);
  });

  it('binds no branch id for a member granted elsewhere either', async () => {
    const { listBranchLocations } = await import('./service');
    const { db, whereArgs } = capturingDb();

    await listBranchLocations(db);

    const bound = ids(whereArgs);
    expect(bound).not.toContain(HOME);
    expect(bound).not.toContain(GRANTED);
  });

  it('returns the rows the query produced', async () => {
    const { listBranchLocations } = await import('./service');
    const row = {
      id: branchId,
      branchName: 'Reading',
      branchType: 'Main',
      city: 'Reading',
      regionName: 'United Kingdom',
      country: 'United Kingdom',
      latitude: 51.4543,
      longitude: -0.9781,
    };
    const { db } = capturingDb([row]);

    await expect(listBranchLocations(db)).resolves.toEqual([row]);
  });
});
