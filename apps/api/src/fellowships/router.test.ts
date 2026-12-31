import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signTestToken, TEST_IDS } from '../test-helpers';

// `authMiddleware` calls `resolveGrants` on every request, and these suites
// run on partial-mock DBs, so the resolver is stubbed to return no grants.
//
// That is a default, NOT a limitation: a test that needs a grant overrides it
// with `vi.mocked(resolveGrants).mockResolvedValue([branchGrant(someBranch)])`
// (the builders live in ../test-helpers). The comment this replaces read as
// "routers can't exercise capabilities here", which is why none of them did.
//
// TODO: one router-level cross-branch case per module — an explicit
// `?branchId=<a branch the caller holds no grant over>` must come back 403,
// not 401, so the api-client does not mistake it for an expired token and
// bounce the user to /login. The service-level cases are in service.test.ts.
vi.mock('../lib/grants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/grants')>();
  return {
    ...actual,
    resolveGrants: vi.fn(async () => []),
  };
});

// RBAC Phase 3c: stub the leader-grant sync — fellowship-service tests
// don't drive its DB calls, and the helper is covered separately.
vi.mock('../lib/role-sync', () => ({
  syncFellowshipLeaderGrants: vi.fn(async () => undefined),
}));

// ── Mock db ────────────────────────────────────────────────
const mockDb = {
  select: vi.fn(),
  insert: vi.fn(),
  update: vi.fn(),
  delete: vi.fn(),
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

const { createApp } = await import('../app');
const app = createApp();

const adminToken = await signTestToken({ systemRole: 'admin' });
const memberToken = await signTestToken({ systemRole: 'member', memberId: TEST_IDS.memberId, branchId: TEST_IDS.branchId });

const sampleFellowship = {
  id: TEST_IDS.fellowshipId,
  fellowshipName: 'K-Group Alpha',
  fellowshipType: 'K-Groups',
  branchId: TEST_IDS.branchId,
  branchName: 'Kharis London Central',
  leaderId: TEST_IDS.pastorId,
  leaderFirstName: 'James',
  leaderLastName: 'Okonkwo',
  coLeaderId: null,
  meetingDay: 'Wednesday',
  meetingTime: '18:30',
  meetingLocation: 'Church Hall A',
  description: 'Young adults fellowship',
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const sampleMeeting = {
  id: 'meeting-001',
  fellowshipId: TEST_IDS.fellowshipId,
  meetingDate: '2024-06-15',
  topic: 'Prayer and Fasting',
  notes: null,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.resetAllMocks();
});

// ── GET /api/fellowships ───────────────────────────────────

describe('GET /api/fellowships', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/fellowships');
    expect(res.status).toBe(401);
  });

  it('should return fellowships for admin', async () => {
    // listFellowships uses Promise.all: list query + count query
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))
      .mockReturnValueOnce(chainTo([{ value: 1 }]));

    const res = await app.request('/api/fellowships?page=1&limit=20', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
  });
});

// ── GET /api/fellowships/:id ───────────────────────────────

describe('GET /api/fellowships/:id', () => {
  it('should return fellowship details, with member count and roster access', async () => {
    // 1) the fellowship row, 2) the member tally, 3) roster access. The last
    // two let the client distinguish an empty fellowship from one whose roster
    // it may not read — the roster endpoint answers `[]` to both.
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))
      .mockReturnValueOnce(chainTo([{ value: 7 }]));

    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.fellowshipName).toBe('K-Group Alpha');
    expect(body.data.memberCount).toBe(7);
    expect(body.data.rosterAccess).toBe('full');
  });

  it('should return 404 for non-existent fellowship', async () => {
    mockDb.select.mockReturnValueOnce(chainTo([]));

    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(404);
  });
});

// ── POST /api/fellowships ──────────────────────────────────

describe('POST /api/fellowships', () => {
  it('should return 403 for regular member', async () => {
    const res = await app.request('/api/fellowships', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({
        fellowshipName: 'Test',
        fellowshipType: 'K-Groups',
        branchId: TEST_IDS.branchId,
        leaderId: TEST_IDS.pastorId,
      }),
    });

    expect(res.status).toBe(403);
  });
});

// ── DELETE /api/fellowships/:id ────────────────────────────

describe('DELETE /api/fellowships/:id', () => {
  it('should return 403 for regular member', async () => {
    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });
});

// ── GET /api/fellowships/:id/members ───────────────────────

describe('GET /api/fellowships/:id/members', () => {
  it('should return fellowship members', async () => {
    // listFellowshipMembers: first calls getFellowship (select), then its own select
    const membersData = [
      { id: TEST_IDS.memberId, firstName: 'Emma', lastName: 'Thompson', joinDate: '2024-01-15', isActive: true },
    ];
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))  // getFellowship lookup
      .mockReturnValueOnce(chainTo(membersData));          // actual members query

    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}/members`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data).toHaveLength(1);
  });
});

// ── GET /api/fellowships/:id/meetings ──────────────────────

describe('GET /api/fellowships/:id/meetings', () => {
  it('should return a page of meetings', async () => {
    // listMeetings: getFellowship, then the page, then the count beside it.
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))  // getFellowship lookup
      .mockReturnValueOnce(chainTo([sampleMeeting]))     // the page
      .mockReturnValueOnce(chainTo([{ value: 1 }]));     // the total

    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}/meetings`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.meta).toEqual({ page: 1, limit: 50, total: 1, totalPages: 1 });
  });

  /** The ceiling is the schema's job, so a caller cannot ask for the lot. */
  it('rejects a limit above the house cap', async () => {
    const res = await app.request(
      `/api/fellowships/${TEST_IDS.fellowshipId}/meetings?limit=5000`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );
    expect(res.status).toBe(400);
  });
});

// ── GET /api/fellowships/:id/meetings/:meetingId ───────────

describe('GET /api/fellowships/:id/meetings/:meetingId', () => {
  it('returns one meeting', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))
      .mockReturnValueOnce(chainTo([sampleMeeting]));

    const res = await app.request(
      `/api/fellowships/${TEST_IDS.fellowshipId}/meetings/${sampleMeeting.id}`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.id).toBe(sampleMeeting.id);
  });

  it('404s for a meeting the fellowship does not have', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))
      .mockReturnValueOnce(chainTo([]));

    const res = await app.request(
      `/api/fellowships/${TEST_IDS.fellowshipId}/meetings/${sampleMeeting.id}`,
      { headers: { Authorization: `Bearer ${adminToken}` } },
    );

    expect(res.status).toBe(404);
  });
});

// ── POST /api/fellowships/:id/meetings ─────────────────────

describe('POST /api/fellowships/:id/meetings', () => {
  it('should return 403 for regular member', async () => {
    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}/meetings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ meetingDate: '2024-06-20', topic: 'Worship' }),
    });

    expect(res.status).toBe(403);
  });
});

// ── GET /api/fellowships/:id/attendance/summary ────────────

describe('GET /api/fellowships/:id/attendance/summary', () => {
  it('should return attendance summary', async () => {
    // getAttendanceSummary: first calls getFellowship (select), then its own select
    const summaryData = [
      { meetingId: 'meeting-001', meetingDate: '2024-06-15', total: 10, present: 8, absent: 1, excused: 1, late: 0 },
    ];
    mockDb.select
      .mockReturnValueOnce(chainTo([sampleFellowship]))  // getFellowship lookup
      .mockReturnValueOnce(chainTo(summaryData));          // actual attendance query

    const res = await app.request(`/api/fellowships/${TEST_IDS.fellowshipId}/attendance/summary`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
  });
});
