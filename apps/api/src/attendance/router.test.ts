import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signTestToken, TEST_IDS } from '../test-helpers';
import { FunctionalRole, type Grant } from '@kairos/types';

// RBAC Phase 1: authMiddleware now calls resolveGrants on every request.
// Hoisted helper so tests can stage a per-request grant list.
const { resolveGrantsMock } = vi.hoisted(() => ({
  resolveGrantsMock: vi.fn(async (): Promise<Grant[]> => []),
}));
vi.mock('../lib/grants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/grants')>();
  return {
    ...actual,
    resolveGrants: resolveGrantsMock,
  };
});

// ── Mock the service layer ─────────────────────────────────
const svc = {
  createService: vi.fn(),
  listServices: vi.fn(),
  getService: vi.fn(),
  updateService: vi.fn(),
  deleteService: vi.fn(),
  getServiceRoster: vi.fn(),
  recordAttendance: vi.fn(),
  listAttendance: vi.fn(),
  getAttendanceTrends: vi.fn(),
  getMissingMembers: vi.fn(),
  getAttendanceByBranch: vi.fn(),
  getAttendanceSummary: vi.fn(),
  canRecordAttendance: vi.fn(),
  getCohortDiff: vi.fn(),
  getMyAttendance: vi.fn(),
  getDepartmentAttendance: vi.fn(),
  getFellowshipAttendance: vi.fn(),
  getAttendanceHeatmap: vi.fn(),
  getFrequencyBuckets: vi.fn(),
  getFirstTimeReturning: vi.fn(),
};

vi.mock('./service', () => svc);
vi.mock('../db', () => ({ db: {} }));

const { createApp } = await import('../app');
const app = createApp();

const adminToken = await signTestToken({ systemRole: 'admin' });
const leaderToken = await signTestToken({ systemRole: 'member', memberId: TEST_IDS.memberId, branchId: TEST_IDS.branchId });
const memberToken = await signTestToken({ systemRole: 'member', memberId: TEST_IDS.memberId, branchId: TEST_IDS.branchId });

const serviceId = '770e8400-e29b-41d4-a716-446655440010';
const branchId = TEST_IDS.branchId;

const sampleService = {
  id: serviceId,
  branchId,
  serviceDate: new Date('2026-05-24T09:00:00Z'),
  serviceType: 'Sunday',
  serviceTitle: null,
  topic: 'Faith',
  preacherId: null,
  expectedAttendance: 200,
  createdBy: TEST_IDS.adminId,
  isActive: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

beforeEach(() => {
  vi.clearAllMocks();
});

// ── Auth gating ────────────────────────────────────────────

describe('auth', () => {
  it('returns 401 without a token', async () => {
    const res = await app.request('/api/attendance/services');
    expect(res.status).toBe(401);
  });
});

// ── GET /api/attendance/services ───────────────────────────

describe('GET /api/attendance/services', () => {
  it('returns 200 with a paginated envelope for admin', async () => {
    svc.listServices.mockResolvedValue({
      data: [sampleService],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const res = await app.request('/api/attendance/services?page=1&limit=20', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
    expect(body.data.data).toHaveLength(1);
  });
});

// ── POST /api/attendance/services ──────────────────────────

describe('POST /api/attendance/services', () => {
  it('creates a service for admin (201)', async () => {
    svc.createService.mockResolvedValue(sampleService);
    const res = await app.request('/api/attendance/services', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceDate: '2026-05-24T09:00:00Z', serviceType: 'Sunday' }),
    });
    expect(res.status).toBe(201);
    const body = (await res.json()) as any;
    expect(body.data.id).toBe(serviceId);
  });

  it('allows a leader to create a service', async () => {
    svc.createService.mockResolvedValue(sampleService);
    const res = await app.request('/api/attendance/services', {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceDate: '2026-05-24T09:00:00Z', serviceType: 'Sunday' }),
    });
    expect(res.status).toBe(201);
  });

  it('delegates persona gating to the service layer (no requireRole at router)', async () => {
    // The router no longer gates by systemRole — the service-level enforceServiceWriter
    // checks Admin-dept membership. Here we verify the request reaches the service.
    svc.createService.mockResolvedValue(sampleService);
    const res = await app.request('/api/attendance/services', {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceDate: '2026-05-24T09:00:00Z', serviceType: 'Sunday' }),
    });
    expect(res.status).toBe(201);
    expect(svc.createService).toHaveBeenCalled();
  });

  it('rejects a Special service with no title (422 validation)', async () => {
    const res = await app.request('/api/attendance/services', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ serviceDate: '2026-05-24T09:00:00Z', serviceType: 'Special' }),
    });
    expect(res.status).toBe(400);
    expect(svc.createService).not.toHaveBeenCalled();
  });
});

// ── GET /api/attendance/services/:id ───────────────────────

describe('GET /api/attendance/services/:id', () => {
  it('returns a single service with detail', async () => {
    svc.getService.mockResolvedValue({ ...sampleService, preacherName: null, recordedCount: 5 });
    const res = await app.request(`/api/attendance/services/${serviceId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.data.recordedCount).toBe(5);
  });
});

// ── PATCH / DELETE ─────────────────────────────────────────

describe('PATCH /api/attendance/services/:id', () => {
  it('updates a service for a leader', async () => {
    svc.updateService.mockResolvedValue({ ...sampleService, topic: 'Hope' });
    const res = await app.request(`/api/attendance/services/${serviceId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'Hope' }),
    });
    expect(res.status).toBe(200);
  });

  it('delegates persona gating to the service layer (no requireRole at router)', async () => {
    svc.updateService.mockResolvedValue({ ...sampleService, topic: 'Hope' });
    const res = await app.request(`/api/attendance/services/${serviceId}`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ topic: 'Hope' }),
    });
    expect(res.status).toBe(200);
    expect(svc.updateService).toHaveBeenCalled();
  });
});

describe('DELETE /api/attendance/services/:id', () => {
  it('soft-deletes for admin', async () => {
    svc.deleteService.mockResolvedValue({ ...sampleService, isActive: false });
    const res = await app.request(`/api/attendance/services/${serviceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('delegates persona gating to the service layer (no requireRole at router)', async () => {
    svc.deleteService.mockResolvedValue({ ...sampleService, isActive: false });
    const res = await app.request(`/api/attendance/services/${serviceId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(200);
    expect(svc.deleteService).toHaveBeenCalled();
  });
});

// ── Roster + records ───────────────────────────────────────

describe('GET /api/attendance/services/:id/roster', () => {
  /**
   * Reading the roll is a leadership read.
   *
   * This test used to be called "returns the roster (any authed user)" and that
   * was the literal truth: the route carried no capability gate, and
   * `getServiceRoster` only asks `enforceBranchScope` whether the service sits
   * in the caller's branch. So any signed-in member could page a SEARCHABLE
   * list of every active member of their branch with name, photo and status —
   * the directory gate on `GET /api/members` bypassed by another route.
   */
  it('returns the roster for a leader', async () => {
    resolveGrantsMock.mockResolvedValueOnce([
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-1' },
        branchId: TEST_IDS.branchId,
      },
    ]);
    svc.getServiceRoster.mockResolvedValue({
      data: [{ memberId: TEST_IDS.memberId, firstName: 'Ada', lastName: 'Obi', photoUrl: null, status: 'Present' }],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    const res = await app.request(`/api/attendance/services/${serviceId}/roster?search=Ada`, {
      headers: { Authorization: `Bearer ${leaderToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.data.data[0].status).toBe('Present');
  });

  it('refuses a member holding no leadership capability', async () => {
    const res = await app.request(`/api/attendance/services/${serviceId}/roster`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
    expect(svc.getServiceRoster).not.toHaveBeenCalled();
  });
});

describe('GET /api/attendance/services/:id/records', () => {
  it('refuses a member holding no leadership capability', async () => {
    // Who attended a given service, with arrival times and the first-time
    // visitor flag. Same missing gate as the roster above.
    const res = await app.request(`/api/attendance/services/${serviceId}/records`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
    expect(svc.listAttendance).not.toHaveBeenCalled();
  });
});

describe('POST /api/attendance/services/:id/records', () => {
  it('records attendance for a leader (201)', async () => {
    svc.recordAttendance.mockResolvedValue({ recorded: 1 });
    const res = await app.request(`/api/attendance/services/${serviceId}/records`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ memberId: TEST_IDS.memberId, status: 'Present' }] }),
    });
    expect(res.status).toBe(201);
  });

  it('delegates persona gating to the service layer (no requireRole at router)', async () => {
    svc.recordAttendance.mockResolvedValue({ recorded: 1 });
    const res = await app.request(`/api/attendance/services/${serviceId}/records`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ memberId: TEST_IDS.memberId, status: 'Present' }] }),
    });
    expect(res.status).toBe(201);
    expect(svc.recordAttendance).toHaveBeenCalled();
  });

  it('accepts a visitor entry shape', async () => {
    svc.recordAttendance.mockResolvedValue({ recorded: 1 });
    const res = await app.request(`/api/attendance/services/${serviceId}/records`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${leaderToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ entries: [{ visitor: { firstName: 'V', lastName: 'Guest' }, status: 'Present' }] }),
    });
    expect(res.status).toBe(201);
  });
});

describe('GET /api/attendance/services/:id/records', () => {
  const page = {
    data: [
      { memberId: TEST_IDS.memberId, memberFirstName: 'Ada', memberLastName: 'Obi', attendanceStatus: 'Present' },
    ],
    meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    summary: { Present: 1, Late: 0, Virtual: 0 },
  };

  it('lists recorded attendance', async () => {
    svc.listAttendance.mockResolvedValue(page);
    const res = await app.request(`/api/attendance/services/${serviceId}/records`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.data.summary.Present).toBe(1);
  });

  it('defaults to the first page when the caller asks for none', async () => {
    svc.listAttendance.mockResolvedValue(page);
    await app.request(`/api/attendance/services/${serviceId}/records`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(svc.listAttendance).toHaveBeenCalledWith(expect.anything(), expect.anything(), serviceId, {
      page: 1,
      limit: 50,
    });
  });

  it('refuses a limit above the house cap rather than serving the register whole', async () => {
    const res = await app.request(`/api/attendance/services/${serviceId}/records?limit=5000`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(400);
    expect(svc.listAttendance).not.toHaveBeenCalled();
  });
});

// ── Reports ────────────────────────────────────────────────

describe('reports', () => {
  it('GET /reports/trends returns 200 for a leader', async () => {
    // Post-Phase-4b: aggregate reports require ANY leader-tier capability.
    // The token alone (systemRole: 'leader') carries no grants, so we
    // stage a FellowshipLeader grant for this call.
    resolveGrantsMock.mockResolvedValueOnce([
      {
        role: FunctionalRole.FellowshipLeader,
        scope: { kind: 'fellowship', id: 'F-1' },
        branchId: TEST_IDS.branchId,
      },
    ]);
    svc.getAttendanceTrends.mockResolvedValue([{ weekStart: '2026-05-18', attendees: 120, serviceCount: 2 }]);
    const res = await app.request('/api/attendance/reports/trends?weeks=4', {
      headers: { Authorization: `Bearer ${leaderToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('GET /reports/missing-members rejects a plain member', async () => {
    const res = await app.request('/api/attendance/reports/missing-members', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
  });

  it('GET /reports/by-branch returns 200 for admin', async () => {
    svc.getAttendanceByBranch.mockResolvedValue([
      {
        branchId,
        branchName: 'London',
        activeMembers: 100,
        engagedMembers: 60,
        distinctAttendees: 48,
        attendanceRate: 0.8,
      },
    ]);
    const res = await app.request('/api/attendance/reports/by-branch', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('GET /reports/heatmap returns 200 for admin with an explicit branchId', async () => {
    svc.getAttendanceHeatmap.mockResolvedValue({ services: [], members: [] });
    const res = await app.request(`/api/attendance/reports/heatmap?branchId=${branchId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('GET /reports/heatmap 400s without a branchId (single-branch by design)', async () => {
    const res = await app.request('/api/attendance/reports/heatmap', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(400);
  });

  it('GET /reports/frequency-buckets returns 200 for admin', async () => {
    svc.getFrequencyBuckets.mockResolvedValue({
      windowMonths: 3,
      servicesConsidered: 12,
      engagedMembers: 40,
      buckets: [],
    });
    const res = await app.request('/api/attendance/reports/frequency-buckets', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('GET /reports/first-time-returning returns 200 for admin', async () => {
    svc.getFirstTimeReturning.mockResolvedValue([]);
    const res = await app.request('/api/attendance/reports/first-time-returning?weeks=12', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(200);
  });

  it('GET /reports/summary is allowed for a plain member (dashboard donuts)', async () => {
    svc.getAttendanceSummary.mockResolvedValue({
      statusBreakdown: { present: 8, late: 1, virtual: 1, total: 10 },
      rate: { distinctAttendees: 8, activeMembers: 12, rate: 0.667 },
    });
    const res = await app.request('/api/attendance/reports/summary?weeks=4', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.statusBreakdown.total).toBe(10);
  });
});
