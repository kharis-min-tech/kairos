import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signTestToken, TEST_IDS } from '../test-helpers';
import { FunctionalRole, type Grant } from '@kairos/types';

// RBAC Phase 1: authMiddleware now calls resolveGrants on every request.
// Router tests use partial-mock DBs, so we stub the resolver to return [].
// Service-level capability behavior is covered by grants.test.ts.
vi.mock('../lib/grants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/grants')>();
  return {
    ...actual,
    resolveGrants: vi.fn(async () => []),
  };
});

// ── Mock db ────────────────────────────────────────────────
const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
};

vi.mock('../db', () => ({ db: mockDb }));

function chainTo(data: unknown) {
  const self: Record<string, unknown> = {};
  for (const m of ['select', 'from', 'where', 'limit', 'offset', 'orderBy', 'innerJoin', 'leftJoin', 'set', 'values', 'returning', 'groupBy']) {
    self[m] = vi.fn(() => self);
  }
  self.then = (resolve: (v: unknown) => unknown) => resolve(data);
  return self;
}

const { resolveGrants } = await import('../lib/grants');

/**
 * Give the next request a set of grants. `resolveGrants` is mocked to `[]` for
 * the file, which is right for most router tests — but the branch-stats
 * endpoint is now capability-gated, so the happy path needs a caller who
 * actually holds `branch:read`.
 */
function withGrants(...grants: Grant[]) {
  vi.mocked(resolveGrants).mockResolvedValueOnce(grants);
}

const branchReadGrant: Grant = {
  role: FunctionalRole.BranchDataAdmin,
  scope: { kind: 'branch', id: TEST_IDS.branchId },
  branchId: TEST_IDS.branchId,
};

const { createApp } = await import('../app');
const app = createApp();

const adminToken = await signTestToken({ systemRole: 'admin' });
const memberToken = await signTestToken({ systemRole: 'member', memberId: TEST_IDS.memberId, branchId: TEST_IDS.branchId });

beforeEach(() => {
  vi.clearAllMocks();
});

// ── GET /api/analytics/admin ───────────────────────────────

describe('GET /api/analytics/admin', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/analytics/admin');
    expect(res.status).toBe(401);
  });

  it('should return 403 for non-admin', async () => {
    const res = await app.request('/api/analytics/admin', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });

  it('should return admin stats', async () => {
    // Promise.all: branchCount, loadMemberBreakdown (5 selects), fellowshipCount
    mockDb.select
      .mockReturnValueOnce(chainTo([{ value: 5 }]))     // branches
      .mockReturnValueOnce(chainTo([{ value: 120 }]))   // breakdown.members
      .mockReturnValueOnce(chainTo([{ value: 25 }]))    // breakdown.returners
      .mockReturnValueOnce(chainTo([{ value: 10 }]))    // breakdown.visitors
      .mockReturnValueOnce(chainTo([{ value: 3 }]))     // breakdown.children
      .mockReturnValueOnce(chainTo([{ value: 158 }]))   // breakdown.total
      .mockReturnValueOnce(chainTo([{ value: 15 }]))    // fellowships
      .mockReturnValueOnce(chainTo([{ value: 22 }]));   // pendingApprovals

    // approvalStats
    mockDb.select.mockReturnValueOnce(
      chainTo([
        { status: 'approved', count: 100 },
        { status: 'pending', count: 20 },
      ]),
    );

    // fellowshipsByType
    mockDb.select.mockReturnValueOnce(
      chainTo([
        { type: 'K-Groups', count: 8 },
        { type: 'New Breeds', count: 7 },
      ]),
    );

    const res = await app.request('/api/analytics/admin', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.totalBranches).toBe(5);
    expect(body.data.totalRoll).toBe(158);
    expect(body.data.memberBreakdown).toEqual({ members: 120, returners: 25, visitors: 10, children: 3 });
    expect(body.data.totalMembers).toBe(120);
    expect(body.data.totalFellowships).toBe(15);
    expect(body.data.pendingApprovals).toBe(22);
  });
});

// ── GET /api/analytics/branch ──────────────────────────────

describe('GET /api/analytics/branch', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/analytics/branch');
    expect(res.status).toBe(401);
  });

  /**
   * The gate this endpoint spent a long time without.
   *
   * `getBranchStats` reads a branch id off the auth context and returns that
   * branch's roll breakdown, fellowship and meeting counts, PENDING-APPROVAL
   * count and an 8-week attendance trend. There was no capability check
   * anywhere on the path, and the happy-path test below used a plain member
   * token and asserted 200 — so the test encoded the hole rather than catching
   * it. A plain member must be refused.
   */
  it('refuses a member holding no branch grant', async () => {
    const res = await app.request('/api/analytics/branch', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });

  it('should return branch stats', async () => {
    withGrants(branchReadGrant);
    // Promise.all: loadMemberBreakdown (5 selects), fellowshipCount, recentMeetingCount
    mockDb.select
      .mockReturnValueOnce(chainTo([{ value: 35 }]))    // breakdown.members
      .mockReturnValueOnce(chainTo([{ value: 8 }]))     // breakdown.returners
      .mockReturnValueOnce(chainTo([{ value: 5 }]))     // breakdown.visitors
      .mockReturnValueOnce(chainTo([{ value: 2 }]))     // breakdown.children
      .mockReturnValueOnce(chainTo([{ value: 50 }]))    // breakdown.total
      .mockReturnValueOnce(chainTo([{ value: 4 }]))     // fellowships
      .mockReturnValueOnce(chainTo([{ value: 12 }]));   // recent meetings

    // pendingCount
    mockDb.select.mockReturnValueOnce(chainTo([{ value: 3 }]));

    // attendanceTrend (weekly stats, last 8 weeks)
    mockDb.select.mockReturnValueOnce(
      chainTo([{ week: '2024-06-03', total: 20, present: 17 }]),
    );

    const res = await app.request('/api/analytics/branch', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.totalMembers).toBe(35);
    expect(body.data.totalFellowships).toBe(4);
    expect(body.data.pendingApprovals).toBe(3);
    expect(body.data.attendanceTrend).toHaveLength(1);
    expect(body.data.attendanceTrend[0].rate).toBe(85);
  });
});

// ── GET /api/analytics/member ──────────────────────────────

describe('GET /api/analytics/member', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/analytics/member');
    expect(res.status).toBe(401);
  });

  it('should return member stats', async () => {
    // myFellowships
    mockDb.select.mockReturnValueOnce(
      chainTo([
        { fellowshipId: TEST_IDS.fellowshipId, fellowshipName: 'K-Group A', fellowshipType: 'K-Groups' },
      ]),
    );

    // memberRecord (home + secondary branch)
    mockDb.select.mockReturnValueOnce(
      chainTo([{ homeBranchId: TEST_IDS.branchId, secondaryBranchId: null }]),
    );

    // myBranches
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.branchId, branchName: 'London' }]),
    );

    // attendanceRecords
    mockDb.select.mockReturnValueOnce(
      chainTo([
        { status: 'Present', count: 8 },
        { status: 'Absent', count: 2 },
      ]),
    );

    const res = await app.request('/api/analytics/member', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.fellowshipsJoined).toBe(1);
    expect(body.data.recentAttendance.total).toBe(10);
    expect(body.data.recentAttendance.present).toBe(8);
    expect(body.data.recentAttendance.rate).toBe(80);
  });
});
