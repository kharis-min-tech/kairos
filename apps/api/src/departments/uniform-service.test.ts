import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { grantedElsewhere, groupGrant, testAuth } from '../test-helpers';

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

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupDelete(result: unknown = undefined) {
  (mockDb.delete as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

const branchId = '220e8400-0000-0000-0000-000000000002';
const branchDeptId = '440e8400-0000-0000-0000-000000000004';
const outfitId = '770e8400-0000-0000-0000-000000000077';
const assignmentId = '880e8400-0000-0000-0000-000000000088';

const adminAuth = { memberId: '000-admin', email: 'a@x', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId: '000-member', email: 'm@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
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

import {
  listOutfits,
  createOutfit,
  updateOutfit,
  deactivateOutfit,
  listSchedule,
  assignSchedule,
  removeAssignment,
  listUpcomingAssignments,
} from './uniform-service';

// ── Outfits ───────────────────────────────────────────────

describe('listOutfits', () => {
  it('returns active outfits by default', async () => {
    const rows = [{ id: outfitId, name: 'Sunday Whites', isActive: true }];
    setupSelectSequence([sampleBd], rows);
    const result = await listOutfits(mockDb, adminAuth, branchDeptId);
    expect(result).toEqual(rows);
  });

  it('throws ForbiddenError for cross-branch viewer', async () => {
    setupSelectSequence([sampleBd]);
    await expect(listOutfits(mockDb, otherBranchAuth, branchDeptId)).rejects.toThrow(
      'You can only access departments in your branch',
    );
  });
});

describe('createOutfit', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      createOutfit(mockDb, memberAuth, branchDeptId, {
        name: 'X',
        imageUrl: 'https://example.com/x.jpg',
      }),
    ).rejects.toThrow('Only department leads or above');
  });

  it('throws NotFoundError when dept missing', async () => {
    setupSelectSequence([]);
    await expect(
      createOutfit(mockDb, adminAuth, 'missing', {
        name: 'X',
        imageUrl: 'https://example.com/x.jpg',
      }),
    ).rejects.toThrow('Department not found');
  });
});

describe('updateOutfit', () => {
  it('updates an existing outfit', async () => {
    setupSelectSequence([sampleBd], [{ id: outfitId, branchDepartmentId: branchDeptId }]);
    setupUpdate([{ id: outfitId, name: 'Renamed' }]);
    const result = await updateOutfit(mockDb, adminAuth, branchDeptId, outfitId, { name: 'Renamed' });
    expect(result.name).toBe('Renamed');
  });

  it('throws NotFoundError when outfit missing', async () => {
    setupSelectSequence([sampleBd], []);
    await expect(
      updateOutfit(mockDb, adminAuth, branchDeptId, outfitId, { name: 'X' }),
    ).rejects.toThrow('Outfit not found');
  });

  it('throws NotFoundError when outfit belongs to another dept', async () => {
    setupSelectSequence([sampleBd], [{ id: outfitId, branchDepartmentId: 'other-bd' }]);
    await expect(
      updateOutfit(mockDb, adminAuth, branchDeptId, outfitId, { name: 'X' }),
    ).rejects.toThrow('Outfit not found');
  });
});

describe('deactivateOutfit', () => {
  it('soft-deletes (sets isActive=false)', async () => {
    setupSelectSequence([sampleBd], [{ id: outfitId, branchDepartmentId: branchDeptId }]);
    setupUpdate([{ id: outfitId, isActive: false }]);
    const result = await deactivateOutfit(mockDb, adminAuth, branchDeptId, outfitId);
    expect(result.isActive).toBe(false);
  });
});

// ── Schedule ──────────────────────────────────────────────

describe('listSchedule', () => {
  it('returns scheduled assignments enriched with affectsCount', async () => {
    const rows = [
      { id: assignmentId, serviceDate: '2026-05-10', genderTarget: 'Unisex' },
      { id: 'b', serviceDate: '2026-05-17', genderTarget: 'Male' },
      { id: 'c', serviceDate: '2026-05-24', genderTarget: 'Female' },
    ];
    setupSelectSequence(
      [sampleBd],
      rows,
      [
        { gender: 'Male', count: 6 },
        { gender: 'Female', count: 4 },
      ],
    );
    const result = await listSchedule(mockDb, adminAuth, branchDeptId, {
      from: '2026-05-01',
      to: '2026-05-31',
    });
    expect(result).toHaveLength(3);
    expect(result[0]).toMatchObject({ genderTarget: 'Unisex', affectsCount: 10 });
    expect(result[1]).toMatchObject({ genderTarget: 'Male', affectsCount: 6 });
    expect(result[2]).toMatchObject({ genderTarget: 'Female', affectsCount: 4 });
  });

  it('returns empty array when no schedule rows', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await listSchedule(mockDb, adminAuth, branchDeptId, {});
    expect(result).toEqual([]);
  });

  it('throws ForbiddenError for cross-branch viewer', async () => {
    setupSelectSequence([sampleBd]);
    await expect(listSchedule(mockDb, otherBranchAuth, branchDeptId, {})).rejects.toThrow(
      'You can only access departments in your branch',
    );
  });
});

describe('assignSchedule', () => {
  it('throws ConflictError when outfit is archived', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: outfitId, branchDepartmentId: branchDeptId, isActive: false }],
    );
    await expect(
      assignSchedule(mockDb, adminAuth, branchDeptId, {
        outfitId,
        serviceDate: '2026-05-10',
      }),
    ).rejects.toThrow('archived outfit');
  });

  it('throws NotFoundError when outfit not in this dept', async () => {
    setupSelectSequence([sampleBd], [{ id: outfitId, branchDepartmentId: 'other-bd', isActive: true }]);
    await expect(
      assignSchedule(mockDb, adminAuth, branchDeptId, {
        outfitId,
        serviceDate: '2026-05-10',
      }),
    ).rejects.toThrow('Outfit not found');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      assignSchedule(mockDb, memberAuth, branchDeptId, {
        outfitId,
        serviceDate: '2026-05-10',
      }),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('removeAssignment', () => {
  it('deletes the assignment', async () => {
    setupSelectSequence([sampleBd], [{ id: assignmentId, branchDepartmentId: branchDeptId }]);
    setupDelete();
    const result = await removeAssignment(mockDb, adminAuth, branchDeptId, assignmentId);
    expect(result.id).toBe(assignmentId);
    expect(mockDb.delete).toHaveBeenCalled();
  });

  it('throws NotFoundError when assignment missing', async () => {
    setupSelectSequence([sampleBd], []);
    await expect(
      removeAssignment(mockDb, adminAuth, branchDeptId, assignmentId),
    ).rejects.toThrow('Assignment not found');
  });

  it('throws ForbiddenError for member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      removeAssignment(mockDb, memberAuth, branchDeptId, assignmentId),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('listUpcomingAssignments', () => {
  it('returns the earliest upcoming assignment per gender target', async () => {
    const rows = [
      { id: 'a1', outfitId, outfitName: 'White', outfitImageUrl: 'x', serviceDate: '2026-05-10', genderTarget: 'Male', notes: null },
      { id: 'a2', outfitId, outfitName: 'White', outfitImageUrl: 'x', serviceDate: '2026-05-10', genderTarget: 'Female', notes: null },
      { id: 'a3', outfitId, outfitName: 'White', outfitImageUrl: 'x', serviceDate: '2026-05-17', genderTarget: 'Male', notes: null }, // dup gender, later date — excluded
      { id: 'a4', outfitId, outfitName: 'Blue', outfitImageUrl: 'x', serviceDate: '2026-05-24', genderTarget: 'Unisex', notes: null },
    ];
    setupSelectSequence([sampleBd], rows);
    const result = await listUpcomingAssignments(mockDb, adminAuth, branchDeptId);
    expect(result.map((r) => r.id).sort()).toEqual(['a1', 'a2', 'a4'].sort());
  });

  it('returns empty when nothing scheduled', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await listUpcomingAssignments(mockDb, adminAuth, branchDeptId);
    expect(result).toEqual([]);
  });

  it('throws ForbiddenError for cross-branch viewer', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      listUpcomingAssignments(mockDb, otherBranchAuth, branchDeptId),
    ).rejects.toThrow('You can only access departments in your branch');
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
const LEAD_REFUSAL = 'Only department leads or above can perform this action';

function bdIn(branch: string) {
  return { ...sampleBd, branchId: branch, leadMemberId: NOT_THE_CALLER, deputyMemberId: null };
}

type ScopeEntry = [string, 'branch' | 'lead', (auth: AuthContext) => Promise<unknown>];

const SCOPE_ENTRY_POINTS: ScopeEntry[] = [
  ['listOutfits', 'branch', (a) => listOutfits(mockDb, a, branchDeptId)],
  ['createOutfit', 'lead', (a) =>
    createOutfit(mockDb, a, branchDeptId, { name: 'Whites', imageUrl: 'https://x/y.jpg' })],
  ['updateOutfit', 'lead', (a) => updateOutfit(mockDb, a, branchDeptId, outfitId, { name: 'X' })],
  ['deactivateOutfit', 'lead', (a) => deactivateOutfit(mockDb, a, branchDeptId, outfitId)],
  ['listSchedule', 'branch', (a) => listSchedule(mockDb, a, branchDeptId, {})],
  ['assignSchedule', 'lead', (a) =>
    assignSchedule(mockDb, a, branchDeptId, { outfitId, serviceDate: '2026-01-04' })],
  ['removeAssignment', 'lead', (a) => removeAssignment(mockDb, a, branchDeptId, assignmentId)],
  ['listUpcomingAssignments', 'branch', (a) => listUpcomingAssignments(mockDb, a, branchDeptId)],
];

describe('department uniforms: cross-branch scoping', () => {
  it.each(SCOPE_ENTRY_POINTS)(
    '%s refuses a department in a branch the caller holds no grant over (%s guard)',
    async (_name, guard, call) => {
      setupSelectSequence([bdIn(FOREIGN_BRANCH)], []);
      setupUpdate([{ id: outfitId }]);
      setupDelete([]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(
        guard === 'branch' ? BRANCH_REFUSAL : LEAD_REFUSAL,
      );
    },
  );

  it("refuses a write on a department in the caller's OWN branch when the grant is elsewhere", async () => {
    setupSelectSequence([bdIn(HOME_BRANCH)], []);
    setupUpdate([{ id: outfitId }]);
    await expect(
      createOutfit(mockDb, grantElsewhereAuth, branchDeptId, {
        name: 'Whites',
        imageUrl: 'https://x/y.jpg',
      }),
    ).rejects.toThrow(LEAD_REFUSAL);
  });

  it("allows the branch the grant names, and still allows the department's own lead", async () => {
    setupSelectSequence([bdIn(GRANTED_BRANCH)], []);
    await expect(listOutfits(mockDb, grantElsewhereAuth, branchDeptId)).resolves.toBeDefined();

    const leadInHome = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('department', branchDeptId, HOME_BRANCH)],
    });
    setupSelectSequence([{ ...bdIn(HOME_BRANCH), leadMemberId: leadInHome.memberId }], []);
    await expect(
      updateOutfit(mockDb, leadInHome, branchDeptId, outfitId, { name: 'X' }),
    ).rejects.not.toThrow(LEAD_REFUSAL);
  });
});
