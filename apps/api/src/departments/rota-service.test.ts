import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { boundValues, grantedElsewhere, groupGrant, testAuth } from '../test-helpers';
import { FunctionalRole } from '@kairos/types';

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
let insertResults: unknown[];
let insertIdx: number;
let updateResults: unknown[];
let updateIdx: number;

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

/** The nth select's chain, so a test can read the argument a method got. */
function selectChain(i: number): Record<string, ReturnType<typeof vi.fn>> {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
  if (!chain) throw new Error(`no select at index ${i}`);
  return chain as Record<string, ReturnType<typeof vi.fn>>;
}

const PAGE_1 = { page: 1, limit: 50 };

function setupInsertSequence(...results: unknown[]) {
  insertResults = results;
  insertIdx = 0;
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = insertResults[insertIdx] ?? insertResults[insertResults.length - 1];
    insertIdx++;
    return createChain(r);
  });
}

function setupUpdateSequence(...results: unknown[]) {
  updateResults = results;
  updateIdx = 0;
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
    const r = updateResults[updateIdx] ?? updateResults[updateResults.length - 1];
    updateIdx++;
    return createChain(r);
  });
}

const branchId = '220e8400-0000-0000-0000-000000000002';
const branchDeptId = '440e8400-0000-0000-0000-000000000004';
const templateId = '550e8400-0000-0000-0000-000000000055';
const slotId = '660e8400-0000-0000-0000-000000000066';
const memberId1 = '770e8400-0000-0000-0000-000000000077';
const memberId2 = '880e8400-0000-0000-0000-000000000088';
const poolMemberId = '990e8400-0000-0000-0000-000000000099';
const instanceId = 'aa0e8400-0000-0000-0000-0000000000aa';
const assignmentId = 'bb0e8400-0000-0000-0000-0000000000bb';
const swapRequestId = 'cc0e8400-0000-0000-0000-0000000000cc';

// RBAC Phase 4c: post-cutover, 'leader' systemRole is gone. The lead grants
// department-tier capability via a DepartmentLeader grant scoped to the bd.
const leaderAuth = {
  memberId: 'lead-1',
  email: 'l@x',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    { role: FunctionalRole.DepartmentLeader, scope: { kind: 'department' as const, id: branchDeptId }, branchId },
  ],
};
const memberAuth = { memberId: memberId1, email: 'm@x', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const adminAuth = { memberId: 'admin-1', email: 'a@x', systemRole: 'admin' as const, branchId: 'other', homeBranchId: 'other', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const crossBranchAuth = { memberId: 'x', email: 'x@x', systemRole: 'member' as const, branchId: 'other-br', homeBranchId: 'other-br', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleBd = {
  id: branchDeptId,
  branchId,
  leadMemberId: leaderAuth.memberId,
  deputyMemberId: null,
  isActive: true,
};

const sampleTemplate = {
  id: templateId,
  branchDepartmentId: branchDeptId,
  name: 'Sunday Choir',
  recurrence: 'Weekly',
  weekday: 0,
  defaultStartTime: '10:00',
  notes: null,
  isActive: true,
};

beforeEach(() => {
  vi.clearAllMocks();
});

import {
  listTemplates,
  createTemplate,
  updateTemplate,
  deactivateTemplate,
  listSlots,
  createSlot,
  updateSlot,
  deleteSlot,
  listPool,
  addPoolMember,
  removePoolMember,
  generateRota,
  listInstances,
  getInstance,
  regenerateInstance,
  updateInstanceStatus,
  updateAssignment,
  createSwapRequest,
  listSwapRequests,
  reviewSwapRequest,
  listMyUpcomingRota,
  getRotaStats,
} from './rota-service';

// ── Templates ─────────────────────────────────────────────

describe('listTemplates', () => {
  it('returns active templates with summary counts', async () => {
    const rows = [sampleTemplate];
    setupSelectSequence(
      [sampleBd], // loadBranchDepartment
      rows, // templates
      [{ templateId, count: 3, positions: 5 }], // slot counts
      [{ templateId, count: 7 }], // pool counts
      [{ templateId, lastServiceDate: '2026-05-10' }], // last generated
    );
    const result = await listTemplates(mockDb, leaderAuth, branchDeptId);
    expect(result).toHaveLength(1);
    expect(result[0]).toMatchObject({
      ...sampleTemplate,
      slotCount: 3,
      positionCount: 5,
      poolCount: 7,
      lastGeneratedAt: '2026-05-10',
    });
  });

  it('returns empty array when no templates exist', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await listTemplates(mockDb, leaderAuth, branchDeptId);
    expect(result).toEqual([]);
  });

  it('throws ForbiddenError for cross-branch viewer', async () => {
    setupSelectSequence([sampleBd]);
    await expect(listTemplates(mockDb, crossBranchAuth, branchDeptId)).rejects.toThrow(
      'You can only access departments in your branch',
    );
  });
});

describe('createTemplate', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      createTemplate(mockDb, memberAuth, branchDeptId, { name: 'X', weekday: 0 }),
    ).rejects.toThrow('Only department leads or above');
  });
});

// ── Slots ─────────────────────────────────────────────────

describe('createSlot', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      createSlot(mockDb, memberAuth, branchDeptId, templateId, { roleName: 'X' }),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('listSlots', () => {
  it('returns active slots for the template', async () => {
    const rows = [{ id: slotId, roleName: 'Soprano' }];
    setupSelectSequence([sampleBd], [sampleTemplate], rows);
    const result = await listSlots(mockDb, leaderAuth, branchDeptId, templateId);
    expect(result).toEqual(rows);
  });
});

// ── Pool ──────────────────────────────────────────────────

describe('addPoolMember', () => {
  it('rejects when member is already in pool', async () => {
    setupSelectSequence([sampleBd], [sampleTemplate], [{ id: poolMemberId, isActive: true }]);
    await expect(
      addPoolMember(mockDb, leaderAuth, branchDeptId, templateId, { memberId: memberId1 }),
    ).rejects.toThrow('already in the pool');
  });
});

describe('removePoolMember', () => {
  it('soft-deletes pool member', async () => {
    setupSelectSequence([sampleBd], [sampleTemplate], [{ id: poolMemberId, templateId }]);
    setupUpdateSequence([]);
    const result = await removePoolMember(
      mockDb,
      leaderAuth,
      branchDeptId,
      templateId,
      poolMemberId,
    );
    expect(result.id).toBe(poolMemberId);
  });
});

describe('listPool', () => {
  it('returns pool members joined with member names', async () => {
    const rows = [{ id: poolMemberId, memberId: memberId1, firstName: 'Ada', lastName: 'Lovelace' }];
    setupSelectSequence([sampleBd], [sampleTemplate], rows);
    const result = await listPool(mockDb, leaderAuth, branchDeptId, templateId);
    expect(result).toEqual(rows);
  });
});

// ── Generation ────────────────────────────────────────────

describe('generateRota', () => {
  it('throws ValidationError when template has no active slots', async () => {
    setupSelectSequence([sampleBd], [sampleTemplate], []);
    await expect(
      generateRota(mockDb, leaderAuth, branchDeptId, templateId, {
        weeks: 4,
        startDate: '2026-05-04',
      }),
    ).rejects.toThrow('Template has no active slots');
  });

  it('throws ValidationError when weeks out of range', async () => {
    setupSelectSequence([sampleBd], [sampleTemplate]);
    await expect(
      generateRota(mockDb, leaderAuth, branchDeptId, templateId, {
        weeks: 0,
        startDate: '2026-05-04',
      }),
    ).rejects.toThrow('weeks must be');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      generateRota(mockDb, memberAuth, branchDeptId, templateId, {
        weeks: 4,
        startDate: '2026-05-04',
      }),
    ).rejects.toThrow('Only department leads or above');
  });

  it('creates instances and assignments end-to-end (4 weeks, 1 slot, 4 members)', async () => {
    const slots = [
      { id: slotId, templateId, roleName: 'Soprano', positionsRequired: 1, sortOrder: 0, isActive: true },
    ];
    const pool = [
      { memberId: memberId1, lastScheduledAt: null, preferredRoleName: null },
      { memberId: memberId2, lastScheduledAt: null, preferredRoleName: null },
    ];
    // sequence: bd, template, slots, pool, existingInstances
    setupSelectSequence([sampleBd], [sampleTemplate], slots, pool, []);
    // insert sequence: instances (4 created), then assignments
    const createdInstances = [
      { id: 'i1', serviceDate: '2026-05-10' },
      { id: 'i2', serviceDate: '2026-05-17' },
    ];
    setupInsertSequence(createdInstances, []);
    setupUpdateSequence([], []);
    const result = await generateRota(mockDb, leaderAuth, branchDeptId, templateId, {
      weeks: 2,
      startDate: '2026-05-04',
    });
    expect(result.instanceCount).toBe(2);
    expect(result.assignmentCount).toBe(2);
    expect(result.openSlotCount).toBe(0);
  });
});

// ── Instances ─────────────────────────────────────────────

describe('listInstances', () => {
  it('returns instances enriched with summary and assigned member previews', async () => {
    const rows = [
      {
        id: instanceId,
        branchDepartmentId: branchDeptId,
        templateId,
        serviceDate: '2026-05-10',
        status: 'Draft',
        publishedAt: null,
        notes: null,
        createdAt: new Date(),
        updatedAt: new Date(),
        templateName: 'Sunday Choir',
        templateStartTime: '10:00',
      },
    ];
    setupSelectSequence(
      [sampleBd], // bd
      rows, // the page of instances
      [{ value: 1 }], // the total beside it
      [{ value: 0 }], // the window's cancelled count
      [{ instanceId, total: 4, filled: 3 }], // slot counts, over the page's ids
      [
        { instanceId, memberId: memberId1, firstName: 'A', lastName: 'B', photoUrl: null, sortOrder: 0 },
        { instanceId, memberId: memberId2, firstName: 'C', lastName: 'D', photoUrl: null, sortOrder: 1 },
      ], // assigned member rows
    );
    const result = await listInstances(mockDb, leaderAuth, branchDeptId, {
      ...PAGE_1,
      from: '2026-05-01',
      to: '2026-05-31',
    });
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      id: instanceId,
      templateName: 'Sunday Choir',
      totalSlots: 4,
      filledSlots: 3,
      openSlots: 1,
    });
    expect(result.data[0]!.assignedMembers).toHaveLength(2);
  });

  /**
   * The early exit skips both fan-out queries and still owes a real page: a
   * client reading `.data` off a bare array gets `undefined` and throws
   * rather than rendering an empty rota.
   */
  it('returns a well-formed empty page when no instances are found', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 0 }]);
    const result = await listInstances(mockDb, leaderAuth, branchDeptId, PAGE_1);
    expect(result).toEqual({
      data: [],
      meta: { page: 1, limit: 50, total: 0, totalPages: 0 },
      summary: { cancelled: 0 },
    });
  });

  it('asks for one page rather than the whole rota history', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 0 }]);
    await listInstances(mockDb, leaderAuth, branchDeptId, { page: 3, limit: 20 });
    // select 0 is the branch department, select 1 is the page.
    expect(selectChain(1)['limit']!.mock.calls[0]![0]).toBe(20);
    expect(selectChain(1)['offset']!.mock.calls[0]![0]).toBe(40);
  });

  /**
   * `from` and `to` are BOTH optional, so the default read was the whole
   * history of the department, and each row then drove two more queries.
   */
  it('reports the total so a caller can tell the history is longer', async () => {
    const rows = [{ id: instanceId, branchDepartmentId: branchDeptId, serviceDate: '2026-05-10' }];
    setupSelectSequence([sampleBd], rows, [{ value: 318 }], [{ value: 0 }], [], []);
    const result = await listInstances(mockDb, leaderAuth, branchDeptId, { page: 1, limit: 20 });
    expect(result.meta).toEqual({ page: 1, limit: 20, total: 318, totalPages: 16 });
  });

  /**
   * The chips and the "Show cancelled (N)" toggle on the rota tab used to
   * filter the rows the tab held. Paged, that stops being the same thing:
   * the toggle would count the cancellations among the first fifty services
   * rather than in the window it names. So the filters move to the query and
   * the cancelled count comes back as a summary over the whole window.
   */
  it('narrows the page by status', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 0 }]);
    await listInstances(mockDb, leaderAuth, branchDeptId, { ...PAGE_1, status: 'Draft' });
    expect(boundValues(selectChain(1)['where']!.mock.calls[0]![0])).toContain('Draft');
    expect(boundValues(selectChain(2)['where']!.mock.calls[0]![0])).toContain('Draft');
  });

  it('drops cancelled services when the caller asks it to', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 0 }]);
    await listInstances(mockDb, leaderAuth, branchDeptId, {
      ...PAGE_1,
      includeCancelled: false,
    });
    expect(boundValues(selectChain(1)['where']!.mock.calls[0]![0])).toContain('Cancelled');
  });

  it('keeps cancelled services by default, as every caller got before the flag', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 0 }]);
    await listInstances(mockDb, leaderAuth, branchDeptId, PAGE_1);
    expect(boundValues(selectChain(1)['where']!.mock.calls[0]![0])).not.toContain('Cancelled');
  });

  it('counts cancellations across the whole window, not the page', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 318 }], [{ value: 27 }]);
    const result = await listInstances(mockDb, leaderAuth, branchDeptId, {
      ...PAGE_1,
      includeCancelled: false,
    });
    expect(result.summary).toEqual({ cancelled: 27 });
    // The cancelled count must ignore both the page window and the filters
    // that hide cancellations, or it can only ever report zero.
    expect(selectChain(3)['limit']).not.toHaveBeenCalled();
    expect(boundValues(selectChain(3)['where']!.mock.calls[0]![0])).toContain('Cancelled');
    expect(result.meta.total).toBe(318);
  });

  /**
   * Stated with a status rather than the cancelled flag, because both the
   * page's filter and the cancelled count bind the literal 'Cancelled' and
   * `boundValues` cannot tell `=` from `<>`. A status the count must NOT
   * carry makes the claim decidable.
   */
  it('counts cancellations outside the chips the caller has set', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }], [{ value: 27 }]);
    const result = await listInstances(mockDb, leaderAuth, branchDeptId, {
      ...PAGE_1,
      status: 'Draft',
    });
    expect(result.summary).toEqual({ cancelled: 27 });
    expect(boundValues(selectChain(3)['where']!.mock.calls[0]![0])).not.toContain('Draft');
  });

  /**
   * This is what makes the whole function safe rather than just tidy. The
   * slot counts and the member previews are fanned out with
   * `inArray(instanceIds)`, so bounding the first query bounds all three.
   * Without it, a department with three years of rotas ran two unbounded
   * aggregate queries over every instance it had ever had.
   */
  it('fans the two aggregate queries out over the page only', async () => {
    const rows = [
      { id: instanceId, branchDepartmentId: branchDeptId, serviceDate: '2026-05-10' },
      { id: 'inst-2', branchDepartmentId: branchDeptId, serviceDate: '2026-05-17' },
    ];
    setupSelectSequence([sampleBd], rows, [{ value: 318 }], [{ value: 0 }], [], []);
    await listInstances(mockDb, leaderAuth, branchDeptId, { page: 1, limit: 2 });

    const pageIds = [instanceId, 'inst-2'];
    for (const i of [4, 5]) {
      const bound = boundValues(selectChain(i)['where']!.mock.calls[0]![0]);
      expect(bound, `select ${i} is scoped to the page's ids`).toEqual(
        expect.arrayContaining(pageIds),
      );
    }
  });
});

describe('getInstance', () => {
  it('returns instance with assignments aggregate', async () => {
    const instance = { id: instanceId, branchDepartmentId: branchDeptId, serviceDate: '2026-05-10' };
    const assignments = [{ id: assignmentId, slotId, memberId: memberId1, status: 'Assigned' }];
    setupSelectSequence([sampleBd], [instance], assignments);
    const result = await getInstance(mockDb, leaderAuth, branchDeptId, instanceId);
    expect(result.id).toBe(instanceId);
    expect(result.assignments).toEqual(assignments);
  });

  it('throws NotFoundError when instance belongs to different dept', async () => {
    setupSelectSequence([sampleBd], [{ id: instanceId, branchDepartmentId: 'other' }]);
    await expect(getInstance(mockDb, leaderAuth, branchDeptId, instanceId)).rejects.toThrow(
      'Rota instance not found',
    );
  });
});

describe('updateInstanceStatus', () => {
  it('sets publishedAt when transitioning to Published', async () => {
    setupSelectSequence([sampleBd], [{ id: instanceId, branchDepartmentId: branchDeptId }]);
    setupUpdateSequence([{ id: instanceId, status: 'Published', publishedAt: new Date() }]);
    const result = await updateInstanceStatus(mockDb, leaderAuth, branchDeptId, instanceId, {
      status: 'Published',
    });
    expect(result.status).toBe('Published');
    expect(result.publishedAt).toBeTruthy();
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      updateInstanceStatus(mockDb, memberAuth, branchDeptId, instanceId, { status: 'Published' }),
    ).rejects.toThrow('Only department leads or above');
  });
});

describe('updateAssignment (manual override)', () => {
  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      updateAssignment(mockDb, memberAuth, branchDeptId, instanceId, assignmentId, {
        status: 'Confirmed',
      }),
    ).rejects.toThrow('Only department leads or above');
  });
});

// ── Swap requests ─────────────────────────────────────────

describe('createSwapRequest', () => {
  it('lets the assigned member request a swap', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: assignmentId, instanceId, memberId: memberAuth.memberId }],
      [], // no pending duplicate
    );
    setupInsertSequence([{ id: swapRequestId, status: 'pending' }]);
    const result = await createSwapRequest(
      mockDb,
      memberAuth,
      branchDeptId,
      instanceId,
      assignmentId,
      { reason: 'Out of town' },
    );
    expect(result.id).toBe(swapRequestId);
  });

  it('throws ForbiddenError when a different member tries to request', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: assignmentId, instanceId, memberId: memberId2 }],
    );
    await expect(
      createSwapRequest(
        mockDb,
        { ...memberAuth, memberId: 'someone-else' },
        branchDeptId,
        instanceId,
        assignmentId,
        {},
      ),
    ).rejects.toThrow('Only the assigned member or a department lead');
  });

  it('rejects duplicate pending request', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ id: assignmentId, instanceId, memberId: memberAuth.memberId }],
      [{ id: 'existing-req' }],
    );
    await expect(
      createSwapRequest(mockDb, memberAuth, branchDeptId, instanceId, assignmentId, {}),
    ).rejects.toThrow('pending swap request already exists');
  });
});

describe('reviewSwapRequest', () => {
  it('approves and swaps assignment when proposedMemberId is set', async () => {
    setupSelectSequence(
      [sampleBd],
      [{
        id: swapRequestId,
        assignmentId,
        proposedMemberId: memberId2,
        status: 'pending',
        branchDepartmentId: branchDeptId,
      }],
    );
    setupUpdateSequence(
      [{ id: swapRequestId, status: 'approved' }], // request update
      [], // assignment swap update
    );
    const result = await reviewSwapRequest(mockDb, leaderAuth, branchDeptId, swapRequestId, {
      decision: 'approved',
    });
    expect(result.status).toBe('approved');
    // Both updates should have been called
    expect((mockDb.update as ReturnType<typeof vi.fn>).mock.calls.length).toBe(2);
  });

  it('rejects without touching assignment', async () => {
    setupSelectSequence(
      [sampleBd],
      [{
        id: swapRequestId,
        assignmentId,
        proposedMemberId: memberId2,
        status: 'pending',
        branchDepartmentId: branchDeptId,
      }],
    );
    setupUpdateSequence([{ id: swapRequestId, status: 'rejected' }]);
    const result = await reviewSwapRequest(mockDb, leaderAuth, branchDeptId, swapRequestId, {
      decision: 'rejected',
    });
    expect(result.status).toBe('rejected');
    expect((mockDb.update as ReturnType<typeof vi.fn>).mock.calls.length).toBe(1);
  });

  it('throws ConflictError when request is not pending', async () => {
    setupSelectSequence(
      [sampleBd],
      [{
        id: swapRequestId,
        assignmentId,
        proposedMemberId: memberId2,
        status: 'approved',
        branchDepartmentId: branchDeptId,
      }],
    );
    await expect(
      reviewSwapRequest(mockDb, leaderAuth, branchDeptId, swapRequestId, { decision: 'approved' }),
    ).rejects.toThrow('already approved');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      reviewSwapRequest(mockDb, memberAuth, branchDeptId, swapRequestId, { decision: 'approved' }),
    ).rejects.toThrow('Only department leads or above');
  });
});

// ── Member-facing aggregation ─────────────────────────────

describe('listMyUpcomingRota', () => {
  it('returns upcoming assignments across all departments', async () => {
    const rows = [
      {
        assignmentId,
        instanceId,
        branchDepartmentId: branchDeptId,
        templateId,
        templateName: 'Sunday Choir',
        serviceDate: '2026-05-10',
        startTime: '10:00',
        slotRoleName: 'Soprano',
        status: 'Assigned',
        instanceStatus: 'Published',
      },
    ];
    setupSelectSequence(rows);
    const result = await listMyUpcomingRota(mockDb, memberAuth, {});
    expect(result).toEqual(rows);
  });
});

// ── Rota stats ────────────────────────────────────────────

describe('getRotaStats', () => {
  it('aggregates published/draft counts inside the window for the dept lead', async () => {
    setupSelectSequence(
      [sampleBd],
      [
        { status: 'Published', c: 3 },
        { status: 'Draft', c: 2 },
      ],
    );
    const result = await getRotaStats(mockDb, leaderAuth, branchDeptId, { windowDays: 28 });
    expect(result.branchDepartmentId).toBe(branchDeptId);
    expect(result.windowDays).toBe(28);
    expect(result.upcomingCount).toBe(5);
    expect(result.publishedCount).toBe(3);
    expect(result.draftCount).toBe(2);
  });

  it('defaults windowDays to 28 when omitted', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await getRotaStats(mockDb, leaderAuth, branchDeptId, {});
    expect(result.windowDays).toBe(28);
    expect(result.upcomingCount).toBe(0);
  });

  it('returns zero counts when no upcoming instances exist', async () => {
    setupSelectSequence([sampleBd], []);
    const result = await getRotaStats(mockDb, leaderAuth, branchDeptId, { windowDays: 14 });
    expect(result.upcomingCount).toBe(0);
    expect(result.publishedCount).toBe(0);
    expect(result.draftCount).toBe(0);
  });

  it('forbids non-lead member from viewing stats', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      getRotaStats(mockDb, memberAuth, branchDeptId, {}),
    ).rejects.toThrow(/lead\/deputy/);
  });

  it('forbids access when the department is not in the caller branch', async () => {
    setupSelectSequence([sampleBd]);
    await expect(
      getRotaStats(mockDb, crossBranchAuth, branchDeptId, {}),
    ).rejects.toThrow(/your branch/);
  });

  it('admin can view stats for any department', async () => {
    setupSelectSequence(
      [sampleBd],
      [{ status: 'Published', c: 1 }],
    );
    const result = await getRotaStats(mockDb, adminAuth, branchDeptId, {});
    expect(result.publishedCount).toBe(1);
  });
});

// admin can do anything - silence "unused" lint
void adminAuth;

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
// The one deliberate omission is `listMyUpcomingRota`, which takes no
// department and reads only `auth.memberId` — personal scope, correctly
// unguarded.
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
  ['listTemplates', 'branch', (a) => listTemplates(mockDb, a, branchDeptId)],
  ['createTemplate', 'lead', (a) => createTemplate(mockDb, a, branchDeptId, { name: 'T', weekday: 0 })],
  ['updateTemplate', 'lead', (a) => updateTemplate(mockDb, a, branchDeptId, templateId, { name: 'T2' })],
  ['deactivateTemplate', 'lead', (a) => deactivateTemplate(mockDb, a, branchDeptId, templateId)],
  ['listSlots', 'branch', (a) => listSlots(mockDb, a, branchDeptId, templateId)],
  ['createSlot', 'lead', (a) => createSlot(mockDb, a, branchDeptId, templateId, { roleName: 'Alto' })],
  ['updateSlot', 'lead', (a) => updateSlot(mockDb, a, branchDeptId, templateId, slotId, { roleName: 'Alto' })],
  ['deleteSlot', 'lead', (a) => deleteSlot(mockDb, a, branchDeptId, templateId, slotId)],
  ['listPool', 'branch', (a) => listPool(mockDb, a, branchDeptId, templateId)],
  ['addPoolMember', 'lead', (a) => addPoolMember(mockDb, a, branchDeptId, templateId, { memberId: memberId1 })],
  ['removePoolMember', 'lead', (a) => removePoolMember(mockDb, a, branchDeptId, templateId, poolMemberId)],
  ['generateRota', 'lead', (a) => generateRota(mockDb, a, branchDeptId, templateId, { weeks: 1, startDate: '2026-01-04' })],
  ['listInstances', 'branch', (a) => listInstances(mockDb, a, branchDeptId, PAGE_1)],
  ['getInstance', 'branch', (a) => getInstance(mockDb, a, branchDeptId, instanceId)],
  ['regenerateInstance', 'lead', (a) => regenerateInstance(mockDb, a, branchDeptId, instanceId)],
  ['updateInstanceStatus', 'lead', (a) => updateInstanceStatus(mockDb, a, branchDeptId, instanceId, { status: 'Published' })],
  ['updateAssignment', 'lead', (a) => updateAssignment(mockDb, a, branchDeptId, instanceId, assignmentId, { status: 'Confirmed' })],
  ['createSwapRequest', 'branch', (a) => createSwapRequest(mockDb, a, branchDeptId, instanceId, assignmentId, {})],
  ['listSwapRequests', 'branch', (a) => listSwapRequests(mockDb, a, branchDeptId, PAGE_1)],
  ['reviewSwapRequest', 'lead', (a) => reviewSwapRequest(mockDb, a, branchDeptId, swapRequestId, { decision: 'approved' })],
  ['getRotaStats', 'branch', (a) => getRotaStats(mockDb, a, branchDeptId, {})],
];

describe('department rotas: cross-branch scoping', () => {
  it.each(SCOPE_ENTRY_POINTS)(
    '%s refuses a department in a branch the caller holds no grant over (%s guard)',
    async (_name, guard, call) => {
      setupSelectSequence([bdIn(FOREIGN_BRANCH)], []);
      setupInsertSequence([{ id: 'x' }]);
      setupUpdateSequence([{ id: 'x' }]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(
        guard === 'branch' ? BRANCH_REFUSAL : LEAD_REFUSAL,
      );
    },
  );

  it("refuses a write on a department in the caller's OWN branch when the grant is elsewhere", async () => {
    setupSelectSequence([bdIn(HOME_BRANCH)], []);
    setupInsertSequence([{ id: 'x' }]);
    await expect(
      createTemplate(mockDb, grantElsewhereAuth, branchDeptId, { name: 'T', weekday: 0 }),
    ).rejects.toThrow(LEAD_REFUSAL);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it("allows the branch the grant names, and still allows the department's own lead", async () => {
    setupSelectSequence([bdIn(GRANTED_BRANCH)], []);
    await expect(listTemplates(mockDb, grantElsewhereAuth, branchDeptId)).resolves.toBeDefined();

    const leadInHome = testAuth({
      memberId: '000-lead-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('department', branchDeptId, HOME_BRANCH)],
    });
    setupSelectSequence(
      [{ ...bdIn(HOME_BRANCH), leadMemberId: leadInHome.memberId }],
      [{ ...sampleTemplate, branchDepartmentId: branchDeptId }],
      [],
    );
    setupUpdateSequence([{ ...sampleTemplate }]);
    await expect(
      updateTemplate(mockDb, leadInHome, branchDeptId, templateId, { name: 'T2' }),
    ).resolves.toBeDefined();
  });
});

// ── Group B: getRotaStats scoped to the department's own branch ────────────
//
// `enforceBranchScope` above it already refuses a department in a branch the
// caller cannot read, so what scoping this adds is the caller's OWN branch: a
// grant over somewhere else used to open the rota stats of a department at
// home that they lead nothing in.

describe('getRotaStats: a grant held elsewhere is not branch authority at home', () => {
  it('refuses a department in the caller\'s own branch', async () => {
    setupSelectSequence([bdIn(HOME_BRANCH)], []);
    await expect(
      getRotaStats(mockDb, grantElsewhereAuth, branchDeptId, {}),
    ).rejects.toThrow('Only the department lead/deputy or branch admin can view this');
  });

  it('allows a department in the branch the grant names', async () => {
    setupSelectSequence([bdIn(GRANTED_BRANCH)], []);
    await expect(
      getRotaStats(mockDb, grantElsewhereAuth, branchDeptId, {}),
    ).resolves.toBeDefined();
  });
});

// ── Group D: the "or a branch lead" arm of a swap request ──────────────────
//
// `createSwapRequest` admits the assigned member OR a lead. The lead arm read
// `authHasCapability(auth, 'branch:write')` with no scope, so a grant over one
// branch made the holder a "lead" of every department in the church.
//
// `enforceBranchScope` at the top of the function already refuses a department
// in a branch the caller cannot read, so what this arm adds is the caller's
// OWN branch: a grant elsewhere used to let them act on a swap at home, in a
// department they lead nothing in. That is the only observable case, which is
// why a single-grant test passes before and after.

describe('createSwapRequest: a grant elsewhere is not department leadership at home', () => {
  const SWAP_ASSIGNMENT = '770e8400-0000-0000-0000-0000000000f1';
  const SWAP_INSTANCE = '770e8400-0000-0000-0000-0000000000f2';

  function swapBdIn(branch: string) {
    return {
      ...sampleBd,
      branchId: branch,
      leadMemberId: NOT_THE_CALLER,
      deputyMemberId: null,
    };
  }

  it('refuses a department in the caller home branch, where the grant does not reach', async () => {
    setupSelectSequence(
      [swapBdIn(HOME_BRANCH)],
      [{ id: SWAP_ASSIGNMENT, instanceId: SWAP_INSTANCE, memberId: NOT_THE_CALLER }],
      [],
    );
    await expect(
      createSwapRequest(
        mockDb,
        grantElsewhereAuth,
        branchDeptId,
        SWAP_INSTANCE,
        SWAP_ASSIGNMENT,
        {},
      ),
    ).rejects.toThrow('Only the assigned member or a department lead');
  });

  it('allows a department in the branch the grant names', async () => {
    // Non-vacuity: the same caller, the same assignment, a different branch.
    // Without this the test above would also pass if the arm simply refused
    // everyone.
    setupSelectSequence(
      [swapBdIn(GRANTED_BRANCH)],
      [{ id: SWAP_ASSIGNMENT, instanceId: SWAP_INSTANCE, memberId: NOT_THE_CALLER }],
      [],
    );
    setupInsertSequence([{ id: swapRequestId, status: 'pending' }]);
    await expect(
      createSwapRequest(
        mockDb,
        grantElsewhereAuth,
        branchDeptId,
        SWAP_INSTANCE,
        SWAP_ASSIGNMENT,
        {},
      ),
    ).resolves.toBeDefined();
  });

  it('still lets the assigned member swap their own shift with no grant anywhere', async () => {
    // The owner arm must stay independent of branch authority.
    setupSelectSequence(
      [swapBdIn(HOME_BRANCH)],
      [{ id: SWAP_ASSIGNMENT, instanceId: SWAP_INSTANCE, memberId: grantElsewhereAuth.memberId }],
      [],
    );
    setupInsertSequence([{ id: swapRequestId, status: 'pending' }]);
    await expect(
      createSwapRequest(
        mockDb,
        grantElsewhereAuth,
        branchDeptId,
        SWAP_INSTANCE,
        SWAP_ASSIGNMENT,
        {},
      ),
    ).resolves.toBeDefined();
  });
});

// ── listSwapRequests ──────────────────────────────────────

describe('listSwapRequests pagination', () => {
  it('asks for one page rather than every swap ever requested', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }]);
    await listSwapRequests(mockDb, leaderAuth, branchDeptId, { page: 2, limit: 25 });
    expect(selectChain(1)['limit']!.mock.calls[0]![0]).toBe(25);
    expect(selectChain(1)['offset']!.mock.calls[0]![0]).toBe(25);
  });

  /**
   * The filter is on `rota_instances.branch_department_id`, which is two
   * joins away from `rota_swap_requests`. A count taken straight off the
   * swap table would count every branch's requests, so the total would be
   * larger than the list and offer pages that come back empty.
   */
  it('counts through the same two joins the page reads', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 7 }]);
    const res = await listSwapRequests(mockDb, leaderAuth, branchDeptId, PAGE_1);
    expect(selectChain(2)['innerJoin']).toHaveBeenCalledTimes(2);
    expect(selectChain(2)['where']!.mock.calls[0]![0]).toBe(
      selectChain(1)['where']!.mock.calls[0]![0],
    );
    expect(res.meta.total).toBe(7);
  });

  it('returns a well-formed empty page when nothing is pending', async () => {
    setupSelectSequence([sampleBd], [], [{ value: 0 }]);
    const res = await listSwapRequests(mockDb, leaderAuth, branchDeptId, {
      ...PAGE_1,
      status: 'pending',
    });
    expect(res).toEqual({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });
});

describe('the rota page ceilings', () => {
  it('both schemas default to the first page at the house size', async () => {
    const { listInstancesQuerySchema, listSwapRequestsQuerySchema } = await import('./schemas');
    expect(listInstancesQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
    expect(listSwapRequestsQuerySchema.parse({})).toMatchObject({ page: 1, limit: 50 });
  });

  it('both refuse a limit above the house cap', async () => {
    const { listInstancesQuerySchema, listSwapRequestsQuerySchema } = await import('./schemas');
    expect(listInstancesQuerySchema.safeParse({ limit: 5000 }).success).toBe(false);
    expect(listSwapRequestsQuerySchema.safeParse({ limit: 5000 }).success).toBe(false);
  });
});
