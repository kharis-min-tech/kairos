import { describe, it, expect, vi, beforeEach } from 'vitest';
import type { AuthContext } from '@kairos/types';
import { boundValues, grantedElsewhere, groupGrant, sqlChunks, testAuth } from '../test-helpers';
import { FunctionalRole } from '@kairos/types';

// RBAC Phase 3c: stub the leader-grant sync so service tests don't need to
// wire up additional DB calls. Sync behavior is tested in role-sync.test.ts.
vi.mock('../lib/role-sync', () => ({
  syncFellowshipLeaderGrants: vi.fn(async () => undefined),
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

/** The nth select's chain, so a test can read the argument a method got. */
function selectChain(i: number): Record<string, ReturnType<typeof vi.fn>> {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[i]?.value;
  if (!chain) throw new Error(`no select at index ${i}`);
  return chain as Record<string, ReturnType<typeof vi.fn>>;
}

function setupInsert(result: unknown) {
  (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

function setupUpdate(result: unknown = undefined) {
  (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => createChain(result));
}

// ── Fixtures ──────────────────────────────────────────────

const branchId = '220e8400-0000-0000-0000-000000000002';
const fellowshipId = '440e8400-0000-0000-0000-000000000004';
const memberId = '330e8400-0000-0000-0000-000000000003';
const meetingId = '550e8400-0000-0000-0000-000000000005';

const adminAuth = { memberId: '000-admin', email: 'admin@test.com', systemRole: 'admin' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const memberAuth = { memberId, email: 'member@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
const otherAuth = { memberId: '000-other', email: 'other@test.com', systemRole: 'member' as const, branchId: 'other-branch', homeBranchId: 'other-branch', branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };

const sampleFellowship = {
  id: fellowshipId,
  fellowshipName: 'Grace K-Group',
  branchId,
  branchName: 'Lagos Branch',
  fellowshipType: 'K-Groups',
  description: 'A fellowship group',
  leaderId: memberId,
  coLeaderId: null,
  meetingSchedule: 'Wednesdays 6pm',
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sampleMeeting = {
  id: meetingId,
  fellowshipId,
  meetingDate: new Date('2024-06-15'),
  meetingTitle: 'Weekly Study',
  meetingTopic: 'Faith',
  meetingNotes: null,
  location: 'Church Hall',
  durationMinutes: 90,
  createdBy: adminAuth.memberId,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.resetModules();
});

import {
  listFellowships,
  getFellowship,
  createFellowship,
  updateFellowship,
  deactivateFellowship,
  listFellowshipMembers,
  addFellowshipMember,
  removeFellowshipMember,
  listMeetings,
  getMeeting,
  createMeeting,
  updateMeeting,
  recordAttendance,
  getMeetingAttendance,
  getAttendanceSummary,
  getFellowshipStats,
  resolveFellowshipRosterAccess,
  createJoinRequest,
  listJoinRequests,
  listMyJoinRequests,
  reviewJoinRequest,
} from './service';

// ── listFellowships ───────────────────────────────────────

describe('listFellowships', () => {
  it('returns paginated list for admin', async () => {
    setupSelectSequence([sampleFellowship], [{ value: 1 }]);
    const result = await listFellowships(mockDb, adminAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([sampleFellowship]);
    expect(result.meta.total).toBe(1);
  });

  it('scopes to branch for regular members', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    const result = await listFellowships(mockDb, memberAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([]);
    expect(mockDb.select).toHaveBeenCalled();
  });

  it('scopes leaders to fellowships they lead or co-lead', async () => {
    const leaderAuth = { memberId: 'leader-1', email: 'leader@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
    const ledFellowship = { ...sampleFellowship, leaderId: 'leader-1' };
    setupSelectSequence([ledFellowship], [{ value: 1 }]);
    const result = await listFellowships(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([ledFellowship]);
  });

  it('returns empty list for a leader who does not lead any fellowship (e.g. department-only leader)', async () => {
    const leaderAuth = { memberId: 'leader-1', email: 'leader@test.com', systemRole: 'member' as const, branchId, homeBranchId: branchId, branchSystemAdminBranchIds: [], branchDataAdminBranchIds: [], grants: [] };
    setupSelectSequence([], [{ value: 0 }]);
    const result = await listFellowships(mockDb, leaderAuth, { page: 1, limit: 20 });
    expect(result.data).toEqual([]);
  });
});

// ── getFellowship ─────────────────────────────────────────

describe('getFellowship', () => {
  it('returns fellowship for admin', async () => {
    setupSelect([sampleFellowship]);
    const result = await getFellowship(mockDb, adminAuth, fellowshipId);
    expect(result.fellowshipName).toBe('Grace K-Group');
  });

  it('throws NotFoundError if not found', async () => {
    setupSelect([]);
    await expect(getFellowship(mockDb, adminAuth, 'bad-id')).rejects.toThrow('Fellowship not found');
  });

  it('throws ForbiddenError for member in different branch', async () => {
    setupSelect([sampleFellowship]);
    await expect(getFellowship(mockDb, otherAuth, fellowshipId)).rejects.toThrow('You can only access fellowships in your branch');
  });
});

// ── createFellowship ──────────────────────────────────────

describe('createFellowship', () => {
  const createData = {
    fellowshipName: 'New Group',
    branchId,
    fellowshipType: 'K-Groups',
    leaderId: memberId,
  };

  it('creates fellowship and auto-joins leader', async () => {
    // select branch, select leader, insert fellowship, insert fellowshipMember
    setupSelectSequence([{ id: branchId }], [{ id: memberId }]);
    const insertedFellowship = { id: fellowshipId, ...createData };
    let insertCount = 0;
    (mockDb.insert as ReturnType<typeof vi.fn>).mockImplementation(() => {
      insertCount++;
      return createChain(insertCount === 1 ? [insertedFellowship] : [{ id: 'fm-1' }]);
    });

    // The leader is in a group now, so the branch follow-up queue hands them
    // on: `endBranchAssignmentsOnGroupJoin` ends any active branch assignment.
    // No rows come back here, so nobody is notified.
    setupUpdate([]);

    const result = await createFellowship(mockDb, adminAuth, createData);
    expect(result.id).toBe(fellowshipId);
    expect(mockDb.insert).toHaveBeenCalledTimes(2); // fellowship + leader auto-join
  });

  it('throws ForbiddenError for regular member', async () => {
    await expect(createFellowship(mockDb, memberAuth, createData)).rejects.toThrow(
      'You can only create fellowships in a branch you administer',
    );
    // Refused before the branch is looked up, so the error cannot be used to
    // learn whether the named branch exists.
    expect(mockDb.select).not.toHaveBeenCalled();
  });

  it('throws ValidationError if branch not found', async () => {
    setupSelect([]);
    await expect(createFellowship(mockDb, adminAuth, createData)).rejects.toThrow('Branch not found');
  });

  it('throws ValidationError if leader not found', async () => {
    setupSelectSequence([{ id: branchId }], []);
    await expect(createFellowship(mockDb, adminAuth, createData)).rejects.toThrow('Leader member not found');
  });
});

// ── updateFellowship ──────────────────────────────────────

describe('updateFellowship', () => {
  it('updates fellowship for admin', async () => {
    setupSelect([sampleFellowship]);
    setupUpdate([{ ...sampleFellowship, description: 'Updated' }]);
    const result = await updateFellowship(mockDb, adminAuth, fellowshipId, { description: 'Updated' });
    expect(result.description).toBe('Updated');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(updateFellowship(mockDb, memberAuth, fellowshipId, {})).rejects.toThrow(
      'You can only manage fellowships in a branch you administer',
    );
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});

// ── deactivateFellowship ──────────────────────────────────

describe('deactivateFellowship', () => {
  it('soft-deletes fellowship and cascade members', async () => {
    setupSelect([sampleFellowship]);
    let updateCount = 0;
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      updateCount++;
      return createChain(updateCount === 2 ? [{ ...sampleFellowship, isActive: false }] : undefined);
    });

    const result = await deactivateFellowship(mockDb, adminAuth, fellowshipId);
    expect(result.isActive).toBe(false);
    expect(mockDb.update).toHaveBeenCalledTimes(2); // members cascade + fellowship
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(deactivateFellowship(mockDb, memberAuth, fellowshipId)).rejects.toThrow(
      'You can only manage fellowships in a branch you administer',
    );
    expect(mockDb.update).not.toHaveBeenCalled();
  });
});

// ── listFellowshipMembers ─────────────────────────────────

describe('listFellowshipMembers', () => {
  it('returns fellowship members', async () => {
    const members = [{ id: 'fm-1', memberFirstName: 'John', memberLastName: 'Doe' }];
    // First select: getFellowship check, second: actual member list
    setupSelectSequence([sampleFellowship], members);
    const result = await listFellowshipMembers(mockDb, adminAuth, fellowshipId);
    expect(result).toEqual(members);
  });
});

// ── addFellowshipMember ───────────────────────────────────

describe('addFellowshipMember', () => {
  it('adds member to fellowship', async () => {
    // getFellowship, validate member, check duplicate
    setupSelectSequence(
      [sampleFellowship],
      [{ id: memberId, homeBranchId: branchId }],
      [],
    );
    setupInsert([{ id: 'fm-new', fellowshipId, memberId }]);
    const result = await addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId });
    expect(result.memberId).toBe(memberId);
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(addFellowshipMember(mockDb, memberAuth, fellowshipId, { memberId })).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError if member not found', async () => {
    setupSelectSequence([sampleFellowship], []);
    await expect(addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId: 'bad' })).rejects.toThrow('Member not found');
  });

  it('throws ValidationError if different branch', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: memberId, homeBranchId: 'other-branch-id' }],
    );
    await expect(addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId })).rejects.toThrow('same branch');
  });

  it('throws ConflictError if already a member', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ id: memberId, homeBranchId: branchId }],
      [{ id: 'existing' }],
    );
    await expect(addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId })).rejects.toThrow('already in this fellowship');
  });

  it('succeeds when member is at secondary branch matching fellowship branch', async () => {
    // Member's home branch differs but secondary branch matches the fellowship
    setupSelectSequence(
      [sampleFellowship],
      [{ id: memberId, homeBranchId: 'other-branch-id', secondaryBranchId: branchId, isAtSecondaryBranch: true }],
      [], // no duplicate
      [], // no cross-type conflict
    );
    setupInsert([{ id: 'fm-new', fellowshipId, memberId }]);
    const result = await addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId });
    expect(result.memberId).toBe(memberId);
  });

  it('throws ValidationError when member at secondary branch does not match fellowship branch', async () => {
    // Member is at secondary branch, but secondary != fellowship.branchId
    setupSelectSequence(
      [sampleFellowship],
      [{ id: memberId, homeBranchId: 'home-branch-id', secondaryBranchId: 'yet-another-branch', isAtSecondaryBranch: true }],
    );
    await expect(addFellowshipMember(mockDb, adminAuth, fellowshipId, { memberId })).rejects.toThrow('same branch');
  });
});

// ── removeFellowshipMember ────────────────────────────────

describe('removeFellowshipMember', () => {
  it('soft-removes member', async () => {
    setupSelect([sampleFellowship]);
    setupUpdate([{ id: 'fm-1', isActive: false }]);
    const result = await removeFellowshipMember(mockDb, adminAuth, fellowshipId, memberId);
    expect(result.isActive).toBe(false);
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(removeFellowshipMember(mockDb, memberAuth, fellowshipId, memberId)).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError if not active member', async () => {
    setupSelect([sampleFellowship]);
    setupUpdate([]);
    await expect(removeFellowshipMember(mockDb, adminAuth, fellowshipId, memberId)).rejects.toThrow('Fellowship member not found');
  });
});

// ── listMeetings ──────────────────────────────────────────

describe('listMeetings', () => {
  const PAGE_1 = { page: 1, limit: 50 };

  it('returns meetings ordered by date', async () => {
    setupSelectSequence([sampleFellowship], [sampleMeeting], [{ value: 1 }]);
    const result = await listMeetings(mockDb, adminAuth, fellowshipId, PAGE_1);
    expect(result.data).toEqual([sampleMeeting]);
  });

  /**
   * Meetings accrue per week and are never trimmed, so a fellowship running
   * for three years returns 150 rows and a ten-year-old one returns 500.
   */
  it('asks for one page rather than every meeting ever held', async () => {
    setupSelectSequence([sampleFellowship], [sampleMeeting], [{ value: 412 }]);
    const result = await listMeetings(mockDb, adminAuth, fellowshipId, { page: 3, limit: 25 });
    // select 0 is the fellowship load, select 1 is the page, select 2 the count.
    expect(selectChain(1)['limit']!.mock.calls[0]![0]).toBe(25);
    expect(selectChain(1)['offset']!.mock.calls[0]![0]).toBe(50);
    expect(result.meta).toEqual({ page: 3, limit: 25, total: 412, totalPages: 17 });
  });

  /**
   * The web register has a calendar filter over the meeting list. It filtered
   * client-side, which was correct only while the list was the whole history:
   * once it pages, picking a date outside the loaded page finds nothing and
   * the register looks empty for a week that did happen.
   */
  it('filters by date range on the server, so the calendar can reach older meetings', async () => {
    setupSelectSequence([sampleFellowship], [sampleMeeting], [{ value: 1 }]);
    await listMeetings(mockDb, adminAuth, fellowshipId, {
      ...PAGE_1,
      from: '2026-01-01',
      to: '2026-01-31',
    });
    const chunks = sqlChunks(selectChain(1)['where']!.mock.calls[0]![0]);
    expect(chunks.join('')).toContain('>=');
    expect(chunks.join('')).toContain('<=');
  });

  it('counts the filtered range, not the whole history', async () => {
    setupSelectSequence([sampleFellowship], [sampleMeeting], [{ value: 4 }]);
    const res = await listMeetings(mockDb, adminAuth, fellowshipId, {
      ...PAGE_1,
      from: '2026-01-01',
    });
    expect(selectChain(2)['where']!.mock.calls[0]![0]).toBe(
      selectChain(1)['where']!.mock.calls[0]![0],
    );
    expect(res.meta.total).toBe(4);
  });

  it('reports a well-formed empty page for a fellowship that has never met', async () => {
    setupSelectSequence([sampleFellowship], [], [{ value: 0 }]);
    const result = await listMeetings(mockDb, adminAuth, fellowshipId, PAGE_1);
    expect(result).toEqual({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });
  });
});

// ── getMeeting ────────────────────────────────────────────
//
// Added because `listMeetings` is now paged and the roll-call screen was
// using the list as a lookup: it fetched every meeting of the fellowship and
// `.find()`-ed the one in the route. Taking the roll call for a meeting
// further back than one page would have silently shown "not found".

describe('getMeeting', () => {
  const meetingId = '880e8400-0000-0000-0000-0000000000b1';

  it('reads one meeting by id rather than making the caller scan a list', async () => {
    setupSelectSequence([sampleFellowship], [{ ...sampleMeeting, id: meetingId }]);
    const result = await getMeeting(mockDb, adminAuth, fellowshipId, meetingId);
    expect(result.id).toBe(meetingId);
  });

  it('throws NotFound for a meeting id the fellowship does not have', async () => {
    setupSelectSequence([sampleFellowship], []);
    await expect(getMeeting(mockDb, adminAuth, fellowshipId, meetingId)).rejects.toThrow(
      /Meeting not found/,
    );
  });

  /**
   * The fellowship is loaded through `getFellowship`, which carries the
   * access check, and the meeting is then matched on BOTH ids. A meeting id
   * from another fellowship must not resolve just because the caller can
   * read this one.
   */
  it('binds the fellowship as well as the meeting', async () => {
    setupSelectSequence([sampleFellowship], [{ ...sampleMeeting, id: meetingId }]);
    await getMeeting(mockDb, adminAuth, fellowshipId, meetingId);
    const bound = boundValues(selectChain(1)['where']!.mock.calls[0]![0]);
    expect(bound).toContain(meetingId);
    expect(bound).toContain(fellowshipId);
  });
});

// ── createMeeting ─────────────────────────────────────────

describe('createMeeting', () => {
  it('creates a meeting', async () => {
    setupSelect([sampleFellowship]);
    setupInsert([sampleMeeting]);
    const result = await createMeeting(mockDb, adminAuth, fellowshipId, {
      meetingDate: '2024-06-15T18:00:00Z',
      meetingTitle: 'Weekly Study',
    });
    expect(result.meetingTitle).toBe('Weekly Study');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(
      createMeeting(mockDb, memberAuth, fellowshipId, { meetingDate: '2024-06-15T18:00:00Z' }),
    ).rejects.toThrow('Only fellowship leaders or above');
  });
});

// ── updateMeeting ─────────────────────────────────────────

describe('updateMeeting', () => {
  it('updates a meeting', async () => {
    setupSelect([sampleFellowship]);
    setupUpdate([{ ...sampleMeeting, meetingTitle: 'Updated' }]);
    const result = await updateMeeting(mockDb, adminAuth, fellowshipId, meetingId, { meetingTitle: 'Updated' });
    expect(result.meetingTitle).toBe('Updated');
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(
      updateMeeting(mockDb, memberAuth, fellowshipId, meetingId, {}),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError if meeting not found', async () => {
    setupSelect([sampleFellowship]);
    setupUpdate([]);
    await expect(
      updateMeeting(mockDb, adminAuth, fellowshipId, 'bad-id', {}),
    ).rejects.toThrow('Meeting not found');
  });
});

// ── recordAttendance ──────────────────────────────────────

describe('recordAttendance', () => {
  it('records attendance for meeting', async () => {
    // getFellowship, check meeting
    setupSelectSequence([sampleFellowship], [{ id: meetingId }]);
    setupInsert(undefined);
    await expect(
      recordAttendance(mockDb, adminAuth, fellowshipId, meetingId, [
        { memberId, attendanceStatus: 'Present' },
      ]),
    ).resolves.toBeUndefined();
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(
      recordAttendance(mockDb, memberAuth, fellowshipId, meetingId, []),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it('throws NotFoundError if meeting not found', async () => {
    setupSelectSequence([sampleFellowship], []);
    await expect(
      recordAttendance(mockDb, adminAuth, fellowshipId, 'bad-id', [
        { memberId, attendanceStatus: 'Present' },
      ]),
    ).rejects.toThrow('Meeting not found');
  });
});

// ── getMeetingAttendance ──────────────────────────────────

describe('getMeetingAttendance', () => {
  it('returns attendance records', async () => {
    const records = [{ meetingId, memberId, attendanceStatus: 'Present' }];
    setupSelectSequence([sampleFellowship], records);
    const result = await getMeetingAttendance(mockDb, adminAuth, fellowshipId, meetingId);
    expect(result).toEqual(records);
  });
});

// ── getAttendanceSummary ──────────────────────────────────

describe('getAttendanceSummary', () => {
  it('returns attendance stats per meeting', async () => {
    const stats = [{ meetingId, meetingDate: new Date(), total: 10, present: 7, absent: 2, excused: 1, late: 0 }];
    setupSelectSequence([sampleFellowship], stats);
    const result = await getAttendanceSummary(mockDb, adminAuth, fellowshipId);
    expect(result[0]!.present).toBe(7);
  });
});

// ── createJoinRequest ─────────────────────────────────────

const requestId = '660e8400-0000-0000-0000-000000000006';

const sampleJoinRequest = {
  id: requestId,
  fellowshipId,
  memberId: memberAuth.memberId,
  status: 'pending',
  notes: 'I would like to join',
  reviewedBy: null,
  reviewedAt: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

// RBAC Phase 4c: leader is just a 'member' with a FellowshipLeader grant.
const leaderAuth = {
  memberId: '000-leader',
  email: 'leader@test.com',
  systemRole: 'member' as const,
  branchId,
  homeBranchId: branchId,
  branchSystemAdminBranchIds: [],
  branchDataAdminBranchIds: [],
  grants: [
    { role: FunctionalRole.FellowshipLeader, scope: { kind: 'fellowship' as const, id: fellowshipId }, branchId },
  ],
};

describe('createJoinRequest', () => {
  it('creates a join request for a member', async () => {
    // 1) getFellowship, 2) active membership check, 3) pending request check, 4) cross-fellowship check
    setupSelectSequence([sampleFellowship], [], [], []);
    setupInsert([sampleJoinRequest]);
    const result = await createJoinRequest(mockDb, memberAuth, fellowshipId, { notes: 'I would like to join' });
    expect(result).toEqual(sampleJoinRequest);
  });

  it('throws ConflictError when already a member', async () => {
    // 1) getFellowship, 2) active membership check → found
    setupSelectSequence([sampleFellowship], [{ id: 'existing-membership' }]);
    await expect(
      createJoinRequest(mockDb, memberAuth, fellowshipId, {}),
    ).rejects.toThrow('You are already a member of this fellowship');
  });

  it('throws ConflictError when pending request already exists', async () => {
    // 1) getFellowship, 2) active membership check → empty, 3) pending request check → found
    setupSelectSequence([sampleFellowship], [], [sampleJoinRequest]);
    await expect(
      createJoinRequest(mockDb, memberAuth, fellowshipId, {}),
    ).rejects.toThrow('You cannot request to join this fellowship at this time, please contact Admin');
  });

  it('throws ConflictError when already in same-type fellowship', async () => {
    // 1) getFellowship, 2) active membership → empty, 3) pending request → empty, 4) cross-fellowship → found
    setupSelectSequence([sampleFellowship], [], [], [{ id: 'some-existing' }]);
    await expect(
      createJoinRequest(mockDb, memberAuth, fellowshipId, {}),
    ).rejects.toThrow('You already have a pending join request for this fellowship');
  });
});

// ── listMyJoinRequests ────────────────────────────────────

describe('listMyJoinRequests', () => {
  it('returns the caller\'s own requests without any leader check', async () => {
    // The point of this function: `listJoinRequests` enforces
    // leader-or-above, so an ordinary member could not read back a request
    // they had just made. Here a plain member with no grants succeeds, and
    // crucially there is no getFellowship call to gate on — one select only.
    const rows = [
      { ...sampleJoinRequest, fellowshipName: 'Hope K-Group', branchName: 'Main' },
    ];
    setupSelectSequence(rows);
    const result = await listMyJoinRequests(mockDb, memberAuth);
    expect(result).toEqual(rows);
    expect((mockDb.select as ReturnType<typeof vi.fn>)).toHaveBeenCalledTimes(1);
  });

  it('filters on the caller, so it cannot leak another member\'s applications', async () => {
    setupSelectSequence([]);
    await listMyJoinRequests(mockDb, memberAuth);
    const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[0]!.value;
    // The where clause is built from auth.memberId, never from an argument —
    // there is no parameter a caller could pass to widen it.
    expect(chain.where).toHaveBeenCalledTimes(1);
    expect(listMyJoinRequests.length).toBe(2);
  });
});

// ── listJoinRequests ──────────────────────────────────────

describe('listJoinRequests', () => {
  it('returns pending join requests for leader', async () => {
    const requests = [{ ...sampleJoinRequest, memberFirstName: 'John', memberLastName: 'Doe' }];
    // 1) getFellowship, 2) list query
    setupSelectSequence([{ ...sampleFellowship, leaderId: leaderAuth.memberId }], requests);
    const result = await listJoinRequests(mockDb, leaderAuth, fellowshipId);
    expect(result).toEqual(requests);
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(
      listJoinRequests(mockDb, memberAuth, fellowshipId),
    ).rejects.toThrow('Only fellowship leaders or above can perform this action');
  });
});

// ── reviewJoinRequest ─────────────────────────────────────

describe('reviewJoinRequest', () => {
  it('approves a join request and inserts new fellowship member', async () => {
    // 1) getFellowship, 2) select pending request, 3) update request (returning),
    // 4) check existing membership, 5) insert member
    setupSelectSequence(
      [sampleFellowship],
      [sampleJoinRequest],
      [],
    );
    const updatedRequest = { ...sampleJoinRequest, status: 'approved', reviewedBy: adminAuth.memberId, reviewedAt: new Date() };
    setupUpdate([updatedRequest]);
    setupInsert([{ fellowshipId, memberId: sampleJoinRequest.memberId }]);

    const result = await reviewJoinRequest(mockDb, adminAuth, fellowshipId, requestId, { status: 'approved' });
    expect(result.status).toBe('approved');
    expect(mockDb.insert).toHaveBeenCalled();
  });

  it('approves and re-activates existing membership record', async () => {
    // 1) getFellowship, 2) select pending request, 3) check existing membership → found
    setupSelectSequence(
      [sampleFellowship],
      [sampleJoinRequest],
      [{ id: 'existing-membership-id' }],
    );
    const updatedRequest = { ...sampleJoinRequest, status: 'approved', reviewedBy: adminAuth.memberId };
    setupUpdate([updatedRequest]);

    const result = await reviewJoinRequest(mockDb, adminAuth, fellowshipId, requestId, { status: 'approved' });
    expect(result.status).toBe('approved');
    // update called three times: the request status, re-activating the
    // membership, and the branch follow-up queue handing them on now that they
    // are in a group.
    expect(mockDb.update).toHaveBeenCalledTimes(3);
  });

  it('rejects a join request without modifying membership', async () => {
    // 1) getFellowship, 2) select pending request
    setupSelectSequence(
      [sampleFellowship],
      [sampleJoinRequest],
    );
    const updatedRequest = { ...sampleJoinRequest, status: 'rejected', reviewedBy: adminAuth.memberId };
    setupUpdate([updatedRequest]);

    const result = await reviewJoinRequest(mockDb, adminAuth, fellowshipId, requestId, { status: 'rejected', notes: 'Not eligible' });
    expect(result.status).toBe('rejected');
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('throws ForbiddenError for regular member', async () => {
    setupSelect([sampleFellowship]);
    await expect(
      reviewJoinRequest(mockDb, memberAuth, fellowshipId, requestId, { status: 'approved' }),
    ).rejects.toThrow('Only fellowship leaders or above can perform this action');
  });

  it('throws NotFoundError when request not found or already reviewed', async () => {
    // 1) getFellowship, 2) select pending request → empty
    setupSelectSequence([sampleFellowship], []);
    await expect(
      reviewJoinRequest(mockDb, adminAuth, fellowshipId, requestId, { status: 'approved' }),
    ).rejects.toThrow('Join request not found or already reviewed');
  });
});

// ── Phase 4: scope-aware leader writes ────────────────────
//
// A `leader` who technically leads multiple fellowships but logs in with
// scope=fellowship:F1 should ONLY be able to act on F1, not on any other
// fellowship they lead. The system role + lead arm grants entry; the new
// `enforceScopeAllows` inside `enforceLeaderOrAbove` narrows it.

describe('scope-aware leader writes', () => {
  const otherFellowshipId = '440e8400-0000-0000-0000-000000000099';

  it('allows a fellowship-scoped leader to update their scoped fellowship', async () => {
    // sampleFellowship.leaderId === memberId — so this leader is genuinely a
    // fellowship leader; their scope matches, so the write goes through.
    const scopedLeaderAuth = {
      memberId,
      email: 'lead@test.com',
      systemRole: 'member' as const,
      branchId,
      homeBranchId: branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [
        { role: FunctionalRole.FellowshipLeader, scope: { kind: 'fellowship' as const, id: fellowshipId }, branchId },
      ],
      scope: { kind: 'fellowship' as const, id: fellowshipId },
    };
    // updateFellowship currently restricts to admin/pastor — so this case
    // verifies enforceLeaderOrAbove via a leader-write surface that DOES
    // allow leads, e.g. createMeeting.
    setupSelect([sampleFellowship]);
    setupInsert([sampleMeeting]);
    const meeting = await createMeeting(mockDb, scopedLeaderAuth, fellowshipId, {
      meetingDate: '2024-06-15T18:00:00Z',
    });
    expect(meeting).toBeDefined();
  });

  it('rejects a fellowship-scoped leader writing to a DIFFERENT fellowship they lead', async () => {
    // Pretend the leader also leads `otherFellowshipId` — the row returned
    // by getFellowship says so — but their scope is locked to fellowshipId.
    // The scope narrowing must reject the cross-fellowship write.
    const scopedLeaderAuth = {
      memberId,
      email: 'lead@test.com',
      systemRole: 'member' as const,
      branchId,
      homeBranchId: branchId,
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      grants: [
        { role: FunctionalRole.FellowshipLeader, scope: { kind: 'fellowship' as const, id: fellowshipId }, branchId },
        { role: FunctionalRole.FellowshipLeader, scope: { kind: 'fellowship' as const, id: otherFellowshipId }, branchId },
      ],
      scope: { kind: 'fellowship' as const, id: fellowshipId },
    };
    const otherFellowship = { ...sampleFellowship, id: otherFellowshipId };
    setupSelect([otherFellowship]);

    await expect(
      createMeeting(mockDb, scopedLeaderAuth, otherFellowshipId, {
        meetingDate: '2024-06-15T18:00:00Z',
      }),
    ).rejects.toThrow(/outside your current fellowship scope/);
  });

  it('admins are NOT narrowed by scope (system role overrides scope)', async () => {
    // A scope on an admin/pastor token is an UI hint, not a security boundary —
    // higher-tier authority still trumps the per-entity narrowing. Verifies the
    // helper's early-return arm for admins.
    const scopedAdminAuth = {
      ...adminAuth,
      scope: { kind: 'fellowship' as const, id: otherFellowshipId },
    };
    setupSelect([sampleFellowship]);
    setupInsert([sampleMeeting]);
    const meeting = await createMeeting(mockDb, scopedAdminAuth, fellowshipId, {
      meetingDate: '2024-06-15T18:00:00Z',
    });
    expect(meeting).toBeDefined();
  });
});

// ── getFellowshipStats ────────────────────────────────────

describe('getFellowshipStats', () => {
  const leaderAuth = {
    memberId,
    email: 'leader@test.com',
    systemRole: 'member' as const,
    branchId,
    homeBranchId: branchId,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [], grants: [],
  };

  it('aggregates members / meetings / followups / joinRequests for the leader', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ total: 12, active: 10 }],
      [
        { week: new Date('2024-06-03T00:00:00Z'), c: 2 },
        { week: new Date('2024-06-10T00:00:00Z'), c: 1 },
      ],
      [{ total: 8, closed: 5 }],
      [{ recent: 4, pending: 2 }],
    );
    const stats = await getFellowshipStats(mockDb, leaderAuth, fellowshipId);
    expect(stats.fellowship.id).toBe(fellowshipId);
    expect(stats.members).toEqual({ total: 12, active: 10, inactive: 2 });
    expect(stats.meetings.last90d).toBe(3);
    expect(stats.meetings.byWeek).toHaveLength(2);
    expect(stats.meetings.byWeek[0]).toMatchObject({ count: 2 });
    expect(stats.followups).toEqual({ total: 8, open: 3, closed: 5 });
    expect(stats.joinRequests).toEqual({ recent30d: 4, pending: 2 });
  });

  it('returns zero counts cleanly when the fellowship has no activity', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ total: 0, active: 0 }],
      [],
      [{ total: 0, closed: 0 }],
      [{ recent: 0, pending: 0 }],
    );
    const stats = await getFellowshipStats(mockDb, leaderAuth, fellowshipId);
    expect(stats.members.total).toBe(0);
    expect(stats.meetings.last90d).toBe(0);
    expect(stats.meetings.byWeek).toEqual([]);
    expect(stats.followups.total).toBe(0);
    expect(stats.joinRequests.recent30d).toBe(0);
  });

  it('forbids access to a non-leader member', async () => {
    setupSelect([{ ...sampleFellowship, leaderId: 'someone-else', coLeaderId: null }]);
    await expect(
      getFellowshipStats(mockDb, memberAuth, fellowshipId),
    ).rejects.toThrow(/lead\/co-lead/);
  });

  it('admin can view any fellowship stats', async () => {
    setupSelectSequence(
      [sampleFellowship],
      [{ total: 5, active: 5 }],
      [],
      [{ total: 0, closed: 0 }],
      [{ recent: 0, pending: 0 }],
    );
    const stats = await getFellowshipStats(mockDb, adminAuth, fellowshipId);
    expect(stats.members.total).toBe(5);
  });
});

// ── Branch scoping: a grant is effective only where it was granted ─────────
//
// `getFellowship` is this module's load-and-authorize helper; eight service
// functions call it before `enforceLeaderOrAbove`. The two guards change on
// different targets: `enforceBranchScope` starts refusing a FOREIGN branch,
// `enforceLeaderOrAbove` starts refusing the caller's OWN branch when the
// grant they hold is over somewhere else.

const HOME_BRANCH = '220e8400-0000-0000-0000-0000000000a1';
const GRANTED_BRANCH = '220e8400-0000-0000-0000-0000000000a2';
const FOREIGN_BRANCH = '220e8400-0000-0000-0000-0000000000a3';
const NOT_THE_CALLER = '000-somebody-else';

const grantElsewhereAuth = grantedElsewhere({
  home: HOME_BRANCH,
  granted: GRANTED_BRANCH,
});

function fellowshipIn(branch: string, overrides: Record<string, unknown> = {}) {
  return {
    ...sampleFellowship,
    branchId: branch,
    leaderId: NOT_THE_CALLER,
    coLeaderId: null,
    ...overrides,
  };
}

describe('fellowships: a grant is effective only where it was granted', () => {
  it('getFellowship refuses a fellowship in a branch the caller holds no grant over', async () => {
    setupSelect([fellowshipIn(FOREIGN_BRANCH)]);
    await expect(getFellowship(mockDb, grantElsewhereAuth, fellowshipId)).rejects.toThrow(
      'You can only access fellowships in your branch',
    );
  });

  it('getFellowship allows the branch the grant names', async () => {
    setupSelect([fellowshipIn(GRANTED_BRANCH)]);
    await expect(getFellowship(mockDb, grantElsewhereAuth, fellowshipId)).resolves.toMatchObject({
      branchId: GRANTED_BRANCH,
    });
  });

  it("listJoinRequests refuses a fellowship in the caller's OWN branch when the grant is elsewhere", async () => {
    setupSelect([fellowshipIn(HOME_BRANCH)]);
    await expect(
      listJoinRequests(mockDb, grantElsewhereAuth, fellowshipId),
    ).rejects.toThrow('Only fellowship leaders or above');
  });

  it("listJoinRequests still allows the fellowship's own leader", async () => {
    const leaderInHome = testAuth({
      memberId: '000-leader-home',
      branchId: HOME_BRANCH,
      grants: [groupGrant('fellowship', fellowshipId, HOME_BRANCH)],
    });
    setupSelectSequence(
      [fellowshipIn(HOME_BRANCH, { leaderId: leaderInHome.memberId })],
      [],
    );
    await expect(
      listJoinRequests(mockDb, leaderInHome, fellowshipId),
    ).resolves.toBeDefined();
  });
});

// ── Group C: cross-branch writes ───────────────────────────────────────────
//
// The three fellowship writes gated on a scope-less `branch:read`, so anyone
// who could read ANY branch could create a fellowship in EVERY branch, and
// edit or deactivate one anywhere they could read. The capability is now
// `branch:write` and it is checked against the branch the write targets.
//
// The table records WHICH guard catches each case, because the two sit in
// sequence and the answer is not the same: a FOREIGN target never reaches the
// write check — PR 1's `enforceBranchScope` inside `getFellowship` stops it
// first — while the caller's OWN branch sails past that guard and is stopped
// by the write check. Both were allowed before.

const groupCCreateData = {
  fellowshipName: 'New Group',
  branchId: HOME_BRANCH,
  fellowshipType: 'K-Groups',
  leaderId: memberId,
};

const CREATE_REFUSAL = 'You can only create fellowships in a branch you administer';
const MANAGE_REFUSAL = 'You can only manage fellowships in a branch you administer';
const READ_REFUSAL = 'You can only access fellowships in your branch';

type WriteCase = [string, 'HOME' | 'FOREIGN', string, (auth: AuthContext) => Promise<unknown>];

const GROUP_C_CASES: WriteCase[] = [
  ['createFellowship', 'HOME', CREATE_REFUSAL, (a) =>
    createFellowship(mockDb, a, { ...groupCCreateData, branchId: HOME_BRANCH })],
  ['createFellowship', 'FOREIGN', CREATE_REFUSAL, (a) =>
    createFellowship(mockDb, a, { ...groupCCreateData, branchId: FOREIGN_BRANCH })],
  ['updateFellowship', 'HOME', MANAGE_REFUSAL, (a) =>
    updateFellowship(mockDb, a, fellowshipId, { description: 'x' })],
  ['updateFellowship', 'FOREIGN', READ_REFUSAL, (a) =>
    updateFellowship(mockDb, a, fellowshipId, { description: 'x' })],
  ['deactivateFellowship', 'HOME', MANAGE_REFUSAL, (a) => deactivateFellowship(mockDb, a, fellowshipId)],
  ['deactivateFellowship', 'FOREIGN', READ_REFUSAL, (a) => deactivateFellowship(mockDb, a, fellowshipId)],
];

describe('fellowships: a branch-tier write is checked against the branch it targets', () => {
  it.each(GROUP_C_CASES)(
    '%s refuses a target in %s for a caller whose grant is over another branch',
    async (_name, target, message, call) => {
      const branch = target === 'HOME' ? HOME_BRANCH : FOREIGN_BRANCH;
      setupSelect([fellowshipIn(branch)]);
      setupUpdate([fellowshipIn(branch)]);
      await expect(call(grantElsewhereAuth)).rejects.toThrow(message);
      expect(mockDb.update).not.toHaveBeenCalled();
      expect(mockDb.insert).not.toHaveBeenCalled();
    },
  );

  it('allows all three in the branch the grant names', async () => {
    setupSelectSequence([{ id: GRANTED_BRANCH }], [{ id: memberId }]);
    setupInsert([{ id: fellowshipId, branchId: GRANTED_BRANCH }]);
    await expect(
      createFellowship(mockDb, grantElsewhereAuth, { ...groupCCreateData, branchId: GRANTED_BRANCH }),
    ).resolves.toBeDefined();

    setupSelect([fellowshipIn(GRANTED_BRANCH)]);
    setupUpdate([fellowshipIn(GRANTED_BRANCH)]);
    await expect(
      updateFellowship(mockDb, grantElsewhereAuth, fellowshipId, { description: 'x' }),
    ).resolves.toBeDefined();

    setupSelect([fellowshipIn(GRANTED_BRANCH)]);
    let updates = 0;
    (mockDb.update as ReturnType<typeof vi.fn>).mockImplementation(() => {
      updates++;
      return createChain(updates === 2 ? [fellowshipIn(GRANTED_BRANCH)] : undefined);
    });
    await expect(
      deactivateFellowship(mockDb, grantElsewhereAuth, fellowshipId),
    ).resolves.toBeDefined();
  });

  // A fellowship cannot change branch at all. Not "needs authority over both
  // ends" — not possible. A fellowship is a group of people who meet in one
  // place, so the same fellowship in a different branch names nothing real.
  //
  // The request still carries `branchId`, because the update schema is the
  // create schema partialled and both edit forms send the whole object back.
  // So these three cases are the whole contract: an identical value passes
  // through, a different one is refused, and the column is never written.
  describe('a fellowship cannot be moved between branches', () => {
    it('refuses a different branchId, whoever is asking', async () => {
      setupSelect([fellowshipIn(GRANTED_BRANCH)]);
      setupUpdate([fellowshipIn(FOREIGN_BRANCH)]);
      await expect(
        updateFellowship(mockDb, grantElsewhereAuth, fellowshipId, { branchId: FOREIGN_BRANCH }),
      ).rejects.toThrow('A fellowship cannot be moved to another branch');
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('refuses a platform admin too, because this is not a permissions question', async () => {
      // The one case that proves the rule is structural rather than RBAC: a
      // system admin can write anything anywhere and still cannot do this.
      setupSelect([fellowshipIn(HOME_BRANCH)]);
      setupUpdate([fellowshipIn(FOREIGN_BRANCH)]);
      await expect(
        updateFellowship(
          mockDb,
          testAuth({ systemRole: 'admin', branchId: HOME_BRANCH }),
          fellowshipId,
          { branchId: FOREIGN_BRANCH },
        ),
      ).rejects.toThrow('A fellowship cannot be moved to another branch');
      expect(mockDb.update).not.toHaveBeenCalled();
    });

    it('lets the current branchId through as a no-op, because both edit forms send it', async () => {
      setupSelect([fellowshipIn(GRANTED_BRANCH)]);
      setupUpdate([fellowshipIn(GRANTED_BRANCH)]);
      await expect(
        updateFellowship(mockDb, grantElsewhereAuth, fellowshipId, {
          branchId: GRANTED_BRANCH,
          fellowshipName: 'Renamed',
        }),
      ).resolves.toBeDefined();
    });

    it('never writes branchId, even when it matches', async () => {
      // Belt and braces: the check above is the gate, this pins that the
      // column is stripped from the write regardless, so a future caller that
      // slips past the gate still cannot move anything.
      setupSelect([fellowshipIn(GRANTED_BRANCH)]);
      setupUpdate([fellowshipIn(GRANTED_BRANCH)]);
      await updateFellowship(mockDb, grantElsewhereAuth, fellowshipId, {
        branchId: GRANTED_BRANCH,
        fellowshipName: 'Renamed',
      });
      const setArg = (mockDb.update as ReturnType<typeof vi.fn>).mock.results[0]?.value.set.mock
        .calls[0][0] as Record<string, unknown>;
      expect(setArg).not.toHaveProperty('branchId');
      expect(setArg).toHaveProperty('fellowshipName', 'Renamed');
    });
  });
});

// ── Group B: read widening ─────────────────────────────────────────────────
//
// `listFellowships` asked "may I read any branch?" and then answered a
// different question: it dropped the branch filter entirely, so one branch's
// Data Admin saw every fellowship in the church, and honoured `?branchId=` for
// a branch they held nothing over. The question a list has to ask is "WHICH
// branches may I see", and the answer is a set.
//
// The set is `branchIdsVisibleFor`, not `branchIdsWithCapability`: this is a
// directory members browse to find somewhere to join, so a grant has to ADD
// branches without taking the caller's own away.

/** The condition the Nth `db.select(...)` of a call was handed. */
function whereArgOfSelect(index = 0): unknown {
  const chain = (mockDb.select as ReturnType<typeof vi.fn>).mock.results[index]?.value as
    | { where: ReturnType<typeof vi.fn> }
    | undefined;
  return chain?.where.mock.calls[0]?.[0];
}

/**
 * One branch at a time, and the caller chooses which.
 *
 * This block has been wrong twice, in opposite directions, which is why each
 * case now names the person it is about.
 *
 * It first asserted that a grant held elsewhere ADDED that branch, so a read
 * with no `branchId` bound the home branch and the granted one together. That
 * pooled two branches into one unlabelled list.
 *
 * The fix over-corrected to "your own branch, whatever you ask for", which
 * took Chatham away from the Branch Data Admin for Chatham and left her
 * reading Bristol. `branchIdsVisibleFor`'s own doc comment warns against
 * exactly that: a grant widens what you can reach, it never relocates you.
 */
describe('listFellowships: one branch at a time, chosen by the caller', () => {
  it('gives a grant-holder their own branch when they name none', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, grantElsewhereAuth, { page: 1, limit: 20 });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    // Not both at once. Pooling them was the leak.
    expect(bound).not.toContain(GRANTED_BRANCH);
  });

  it('gives a grant-holder the granted branch when they name it', async () => {
    // Esther administers Chatham's data and lives in Bristol. This is the
    // case the whole grant exists for, and the one the over-correction broke.
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, grantElsewhereAuth, {
      page: 1,
      limit: 20,
      branchId: GRANTED_BRANCH,
    });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(GRANTED_BRANCH);
    expect(bound).not.toContain(HOME_BRANCH);
  });

  it('binds the branch a visiting member is AT, not the one they belong to', async () => {
    // The regression this block exists to stop coming back. `auth.branchId`
    // is the SECONDARY branch while a member is visiting it, because that is
    // what `getActiveBranchId` puts in the token. Both clients used to
    // default this filter to the profile's `homeBranchId` instead, which
    // asked for a branch the token had never reached and 403'd the directory
    // for every visiting member. The clients now send the active branch, and
    // `activeBranchIdOf` in `@kairos/types` is the one rule all three share.
    //
    // Both ids spelled out, because that is what makes this a visitor. A
    // fixture that sets only `branchId` is a member who LIVES there, and the
    // assertion below passes for them without exercising the visit at all.
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, visiting, {
      page: 1,
      limit: 20,
      branchId: GRANTED_BRANCH,
    });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(GRANTED_BRANCH);
    expect(bound).not.toContain(HOME_BRANCH);
  });

  it('builds a fixture who lives where they stand, unless the test says otherwise', () => {
    // Guarding the fixture, not the product. Every bug in this block has
    // been a green suite proving nothing because the caller it described was
    // not the caller it claimed to be. If `homeBranchId` stopped tracking
    // `branchId` here, `testAuth({ branchId: X })` would quietly carry a
    // THIRD branch in its visible set, and a test asserting that a member at
    // X cannot reach Y would pass for the wrong reason.
    expect(testAuth({ branchId: GRANTED_BRANCH }).homeBranchId).toBe(GRANTED_BRANCH);
    expect(
      testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH }).homeBranchId,
    ).toBe(HOME_BRANCH);
  });

  it('lets a visiting member read their own branch while they are away', async () => {
    // Ruled 13/12/2026. A student whose home branch is Bristol and who is at
    // Chatham through term time keeps Bristol's directory: a visit adds a
    // branch rather than swapping one out. Before this, standing anywhere
    // else cost an ungranted member their own branch entirely, while a
    // grant-holder in the same spot kept theirs, because a grant names its
    // branch and does not travel. That asymmetry was the bug.
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, visiting, {
      page: 1,
      limit: 20,
      branchId: HOME_BRANCH,
    });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    expect(bound).not.toContain(GRANTED_BRANCH);
  });

  it('still refuses a visiting member a third branch they hold nothing over', async () => {
    // The widening is two branches, not "anywhere you ask from".
    const visiting = testAuth({ branchId: GRANTED_BRANCH, homeBranchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await expect(
      listFellowships(mockDb, visiting, { page: 1, limit: 20, branchId: FOREIGN_BRANCH }),
    ).rejects.toThrow(/own branch or one you administer/i);
  });

  it('refuses a branch the caller holds nothing over', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await expect(
      listFellowships(mockDb, grantElsewhereAuth, {
        page: 1,
        limit: 20,
        branchId: FOREIGN_BRANCH,
      }),
    ).rejects.toThrow('You can only browse fellowships in your own branch or one you administer');
  });

  it('gives a member with no grants their own branch and nothing to widen it with', async () => {
    const plainAuth = testAuth({ branchId: HOME_BRANCH });
    setupSelectSequence([], [{ value: 0 }]);
    await expect(
      listFellowships(mockDb, plainAuth, { page: 1, limit: 20, branchId: GRANTED_BRANCH }),
    ).rejects.toThrow('You can only browse fellowships in your own branch or one you administer');
  });

  it('gives a branch grant-holder who also leads a fellowship the whole branch', async () => {
    // Both reads apply, and the branch one is the wider. Narrowing her to
    // "only the fellowship I lead" would be a downgrade dressed up as a
    // security fix, which is what dropping the `holdsBranchGrant` guard does.
    const bothAuth = grantedElsewhere({
      home: HOME_BRANCH,
      granted: GRANTED_BRANCH,
      alsoHolding: [groupGrant('fellowship', fellowshipId, HOME_BRANCH)],
    });
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, bothAuth, { page: 1, limit: 20 });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    // Her own member id would be bound only by the lead/co-lead narrowing.
    expect(bound).not.toContain(bothAuth.memberId);
  });

  it('still narrows a leader who holds no branch grant to what they lead', async () => {
    const leaderAuth = testAuth({
      branchId: HOME_BRANCH,
      grants: [groupGrant('fellowship', fellowshipId, HOME_BRANCH)],
    });
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, leaderAuth, { page: 1, limit: 20 });

    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).toContain(HOME_BRANCH);
    expect(bound).toContain(leaderAuth.memberId);
  });

  it('still binds no branch at all for a platform admin', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, adminAuth, { page: 1, limit: 20 });
    const bound = boundValues(whereArgOfSelect(0));
    expect(bound).not.toContain(HOME_BRANCH);
    expect(bound).not.toContain(GRANTED_BRANCH);
  });

  it('honours any branch for a platform admin, including one nobody granted', async () => {
    setupSelectSequence([], [{ value: 0 }]);
    await listFellowships(mockDb, adminAuth, {
      page: 1,
      limit: 20,
      branchId: FOREIGN_BRANCH,
    });
    expect(boundValues(whereArgOfSelect(0))).toContain(FOREIGN_BRANCH);
  });
});

describe('fellowship reads scoped to the fellowship\'s own branch', () => {
  it('resolveFellowshipRosterAccess gives a grant held elsewhere no roster', async () => {
    // Names, phone numbers and membership status. Scope-less, a grant over one
    // branch opened every roster in the church.
    setupSelect([]);
    await expect(
      resolveFellowshipRosterAccess(mockDb, grantElsewhereAuth, {
        id: fellowshipId,
        branchId: FOREIGN_BRANCH,
      }),
    ).resolves.toBe('none');
  });

  it('resolveFellowshipRosterAccess gives the granted branch the full roster', async () => {
    await expect(
      resolveFellowshipRosterAccess(mockDb, grantElsewhereAuth, {
        id: fellowshipId,
        branchId: GRANTED_BRANCH,
      }),
    ).resolves.toBe('full');
  });

  it('getFellowshipStats refuses a fellowship in the caller\'s own branch', async () => {
    setupSelect([fellowshipIn(HOME_BRANCH)]);
    await expect(
      getFellowshipStats(mockDb, grantElsewhereAuth, fellowshipId),
    ).rejects.toThrow('Only the fellowship lead/co-lead or branch admin can view this');
  });
});
