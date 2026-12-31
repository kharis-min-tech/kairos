import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signTestToken, TEST_IDS } from '../test-helpers';

// RBAC Phase 1: authMiddleware now calls resolveGrants on every request.
// Router tests use partial-mock DBs, so the resolver is stubbed — but
// configurably, because GET /api/members is gated on a real capability now and
// a test has to be able to hand a caller the grant that carries it.
const { resolveGrantsMock } = vi.hoisted(() => ({
  resolveGrantsMock: vi.fn(async (): Promise<unknown[]> => []),
}));

vi.mock('../lib/grants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/grants')>();
  return {
    ...actual,
    resolveGrants: resolveGrantsMock,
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
  for (const m of ['select', 'from', 'where', 'limit', 'offset', 'orderBy', 'innerJoin', 'leftJoin', 'set', 'values', 'returning']) {
    self[m] = vi.fn(() => self);
  }
  self.then = (resolve: (v: unknown) => unknown) => resolve(data);
  return self;
}

/** Special chainTo that returns parallel promises (for Promise.all in listMembers) */
function chainToParallel(listData: unknown[]) {
  const makeSelf = (data: unknown) => {
    const self: Record<string, unknown> = {};
    for (const m of ['select', 'from', 'where', 'limit', 'offset', 'orderBy', 'innerJoin', 'leftJoin', 'set', 'values', 'returning']) {
      self[m] = vi.fn(() => self);
    }
    self.then = (resolve: (v: unknown) => unknown) => resolve(data);
    return self;
  };

  // The listMembers service calls db.select() twice in Promise.all
  // First call returns paginated results, second returns count
  mockDb.select
    .mockReturnValueOnce(makeSelf(listData))
    .mockReturnValueOnce(makeSelf([{ count: listData.length }]));
}

const { createApp } = await import('../app');
const app = createApp();

const adminToken = await signTestToken({ systemRole: 'admin' });
const memberToken = await signTestToken({ systemRole: 'member', memberId: TEST_IDS.memberId, branchId: TEST_IDS.branchId });

const sampleMember = {
  id: TEST_IDS.memberId,
  firstName: 'Emma',
  lastName: 'Thompson',
  middleName: null,
  dateOfBirth: null,
  gender: 'Female',
  email: 'emma@kairos.local',
  phone: '+441234567891',
  address: null,
  city: 'London',
  postalCode: null,
  homeBranchId: TEST_IDS.branchId,
  branchName: 'Kharis London Central',
  membershipDate: '2024-01-01',
  isActive: true,
  photoUrl: null,
  emergencyContactName: null,
  emergencyContactPhone: null,
  emergencyContactRelationship: null,
  approvalStatus: 'approved',
  systemRole: 'member',
  // The directory query always selects memberType; the projection keys off it.
  memberType: 'member',
  emailVerified: true,
  createdAt: new Date(),
  updatedAt: new Date(),
};

const pendingMember = {
  ...sampleMember,
  id: 'pending-member-id',
  approvalStatus: 'pending',
  isActive: true,
};

/** Hand the next request a single grant. */
function grant(role: string, kind: 'branch' | 'fellowship' | 'department' | 'church', id: string) {
  resolveGrantsMock.mockResolvedValueOnce([
    { role, scope: { kind, id }, branchId: TEST_IDS.branchId },
  ]);
}

beforeEach(() => {
  vi.resetAllMocks();
  resolveGrantsMock.mockResolvedValue([]);
});

// ── GET /api/members/me ────────────────────────────────────

describe('GET /api/members/me', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/members/me');
    expect(res.status).toBe(401);
  });

  it('should return own profile', async () => {
    const chain = chainTo([sampleMember]);
    mockDb.select.mockReturnValueOnce(chain);

    const res = await app.request('/api/members/me', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.email).toBe('emma@kairos.local');
  });
});

// ── GET /api/members ───────────────────────────────────────

describe('GET /api/members', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/members?page=1&limit=20');
    expect(res.status).toBe(401);
  });

  /** Selects for a non-admin caller: guardianships, then rows, then count. */
  function mockDirectoryRows(rows: unknown[]) {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo(rows))
      .mockReturnValue(chainTo([{ count: rows.length }]));
  }

  // The contact fields the directory must never hand to a caller with no
  // directory capability. Asserted as ABSENT KEYS rather than undefined
  // values, so a future `...row` spread cannot quietly put them back.
  const WITHHELD = [
    'email', 'phone', 'address', 'city', 'postalCode', 'dateOfBirth',
    'emergencyContactName', 'emergencyContactPhone', 'emergencyContactRelationship',
    'systemRole',
  ];

  it('serves a plain member with no grant, but WITHOUT the contact fields', async () => {
    // The route carried authMiddleware and nothing else, so any authenticated
    // account — including a brand-new self-registered member — paged the roll
    // with every row's email, phone, address, date of birth and all three
    // emergency contact fields. It still answers them, because the mobile
    // Community tab is an ordinary member-facing browse; it answers with less.
    mockDirectoryRows([sampleMember]);

    const res = await app.request('/api/members?page=1&limit=20', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    const row = body.data.data[0];

    for (const field of WITHHELD) {
      expect(Object.keys(row)).not.toContain(field);
    }
    // And what the browse surfaces actually display is all there.
    expect(row.id).toBe(sampleMember.id);
    expect(row.firstName).toBe('Emma');
    expect(row.lastName).toBe('Thompson');
    expect(row.branchName).toBe('Kharis London Central');
    expect(row).toHaveProperty('photoUrl');
    expect(row).toHaveProperty('memberType');
    expect(row).toHaveProperty('isMinor');
    expect(row).toHaveProperty('redacted');
  });

  /**
   * A fellowship leader reads the roll, but gets the core row for anyone who
   * is not in one of their groups.
   *
   * This asserted the full row before — email and phone — on the reasoning
   * that "the projection must not over-tighten to branch admins". That was
   * half right: group leaders do read the roll legitimately, and they do need
   * the whole record for their OWN people. What they do not need is the home
   * address and emergency contacts of every other adult in the branch, which
   * is what holding `fellowship:read` used to buy.
   *
   * The full-row case for a led member is covered in service.test.ts, where
   * the group-membership lookup can be driven directly.
   */
  it('serves a fellowship leader the core row for a member outside their groups', async () => {
    grant('FellowshipLeader', 'fellowship', TEST_IDS.fellowshipId);
    mockDirectoryRows([sampleMember]);

    const res = await app.request('/api/members?page=1&limit=20', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    const row = body.data.data[0];
    expect(row.firstName).toBe(sampleMember.firstName);
    expect(row).not.toHaveProperty('email');
    expect(row).not.toHaveProperty('phone');
  });

  it('serves a branch admin of the subject branch the full row', async () => {
    grant('BranchAdmin', 'branch', TEST_IDS.branchId);
    mockDirectoryRows([sampleMember]);

    const res = await app.request('/api/members?page=1&limit=20', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    const row = body.data.data[0];
    for (const field of WITHHELD) {
      expect(Object.keys(row)).toContain(field);
    }
    expect(row.emergencyContactName).toBeDefined();
  });

  it('should return paginated members for admin', async () => {
    chainToParallel([sampleMember]);

    const res = await app.request('/api/members?page=1&limit=20', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.data).toBeDefined();
    expect(body.data.meta).toBeDefined();
  });
});

// ── POST /api/members/import ───────────────────────────────

describe('POST /api/members/import', () => {
  it('should return 401 without auth', async () => {
    const res = await app.request('/api/members/import', { method: 'POST' });
    expect(res.status).toBe(401);
  });

  it('rejects a request with no file at the validator', async () => {
    // This route carried no zValidator at all — the handler hand-rolled the
    // only check there was and the service trusted every CSV cell.
    const res = await app.request('/api/members/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: new FormData(),
    });

    expect(res.status).toBe(400);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('rejects an empty file at the validator', async () => {
    const form = new FormData();
    form.append('file', new File([''], 'members.csv', { type: 'text/csv' }));

    const res = await app.request('/api/members/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });

    expect(res.status).toBe(400);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });

  it('rejects an oversized upload before parsing a single row', async () => {
    // Nothing bounded the upload: the handler read the whole body into a
    // string and split it on newlines, however large it was.
    const form = new FormData();
    const row = 'Jane,Doe,jane@test.com\n';
    form.append(
      'file',
      new File(['firstName,lastName,email\n' + row.repeat(250_000)], 'members.csv', {
        type: 'text/csv',
      }),
    );

    const res = await app.request('/api/members/import', {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form,
    });

    expect(res.status).toBe(400);
    expect(mockDb.insert).not.toHaveBeenCalled();
  });
});

// ── GET /api/members/:id ───────────────────────────────────

describe('GET /api/members/:id', () => {
  it('should return member for admin', async () => {
    const chain = chainTo([sampleMember]);
    mockDb.select.mockReturnValueOnce(chain);

    const res = await app.request(`/api/members/${TEST_IDS.memberId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.firstName).toBe('Emma');
  });

  it('should allow member to view own profile', async () => {
    const chain = chainTo([sampleMember]);
    mockDb.select.mockReturnValueOnce(chain);

    const res = await app.request(`/api/members/${TEST_IDS.memberId}`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(200);
  });

  it('should return 403 when member views a profile in another branch', async () => {
    // Target member lives in a different branch from the requesting member.
    const otherBranchMember = { ...sampleMember, id: TEST_IDS.pastorId, homeBranchId: 'some-other-branch' };
    // Two selects for a non-admin viewer: the member row, then the members
    // this viewer is a guardian of (none).
    mockDb.select
      .mockReturnValueOnce(chainTo([otherBranchMember]))
      .mockReturnValue(chainTo([]));

    const res = await app.request(`/api/members/${TEST_IDS.pastorId}`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    // Branch-scope gate in getMember rejects cross-branch reads.
    expect(res.status).toBe(403);
  });

  it('should return 404 for non-existent member', async () => {
    const chain = chainTo([]);
    mockDb.select.mockReturnValueOnce(chain);

    const res = await app.request(`/api/members/${TEST_IDS.adminId}`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(404);
  });
});

// ── PATCH /api/members/:id ─────────────────────────────────

describe('PATCH /api/members/:id', () => {
  it('should update own profile', async () => {
    // Check exists
    const existCheck = chainTo([{ id: TEST_IDS.memberId }]);
    mockDb.select.mockReturnValueOnce(existCheck);

    // Update
    const updated = { ...sampleMember, city: 'Manchester' };
    const updateChain = chainTo([updated]);
    mockDb.update.mockReturnValueOnce(updateChain);

    const res = await app.request(`/api/members/${TEST_IDS.memberId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ city: 'Manchester' }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
  });
});

// ── DELETE /api/members/:id ────────────────────────────────

describe('DELETE /api/members/:id', () => {
  it('should return 403 for non-admin', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });
});

// ── POST /api/members/:id/approve ──────────────────────────

describe('POST /api/members/:id/approve', () => {
  it('should approve a pending member as admin', async () => {
    // Find member
    const findChain = chainTo([pendingMember]);
    mockDb.select.mockReturnValueOnce(findChain);

    // Update member
    const approved = { ...pendingMember, approvalStatus: 'approved' };
    const updateChain = chainTo([approved]);
    mockDb.update.mockReturnValueOnce(updateChain);

    const res = await app.request(`/api/members/pending-member-id/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ approved: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
  });

  it('should return 403 for regular member', async () => {
    const res = await app.request(`/api/members/pending-member-id/approve`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ approved: true }),
    });

    expect(res.status).toBe(403);
  });
});

// ── POST /api/members/:id/membership-class (Task #33 P1) ──

describe('POST /api/members/:id/membership-class', () => {
  it('certifies the class for an admin', async () => {
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId }]),
    );
    mockDb.update.mockReturnValueOnce(
      chainTo([{ ...sampleMember, membershipClassCompletedAt: '2026-06-01T00:00:00.000Z' }]),
    );

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ completed: true, completedAt: '2026-06-01T00:00:00.000Z' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.success).toBe(true);
  });

  it('certifies with no date, for a branch that does not know it', async () => {
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId }]),
    );
    mockDb.update.mockReturnValueOnce(
      chainTo([{ ...sampleMember, membershipClassCompleted: true, membershipClassCompletedAt: null }]),
    );

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ completed: true }),
    });

    expect(res.status).toBe(200);
  });

  it('clears the certification when completed is false', async () => {
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId }]),
    );
    mockDb.update.mockReturnValueOnce(
      chainTo([{ ...sampleMember, membershipClassCompleted: false, membershipClassCompletedAt: null }]),
    );

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ completed: false, completedAt: null }),
    });

    expect(res.status).toBe(200);
  });

  it('rejects a body that omits `completed`', async () => {
    // A date alone used to mean "certify" and its absence meant "clear", so a
    // client that dropped the field silently un-certified somebody. The
    // signal is now required and its absence is a 400.
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ completedAt: '2026-06-01T00:00:00.000Z' }),
    });

    expect(res.status).toBe(400);
  });

  it('returns 403 for a regular member', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${memberToken}` },
      body: JSON.stringify({ completed: true, completedAt: '2026-06-01T00:00:00.000Z' }),
    });

    expect(res.status).toBe(403);
  });

  it('rejects a malformed body', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/membership-class`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ completed: true, completedAt: 'not-a-date' }),
    });

    expect(res.status).toBe(400);
  });
});

// ── Health Records ─────────────────────────────────────────

describe('GET /api/members/:id/health-record', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/health-record`);
    expect(res.status).toBe(401);
  });

  it('returns the record for an admin', async () => {
    // select 1: member lookup (admin → no SG prefetch); select 2: record
    mockDb.select
      .mockReturnValueOnce(chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId, memberType: 'member', dateOfBirth: '2016-01-01' }]))
      .mockReturnValueOnce(chainTo([{ id: 'hr-1', memberId: TEST_IDS.memberId, medicalConditions: 'Asthma' }]));

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/health-record`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.medicalConditions).toBe('Asthma');
  });

  it('returns 403 when an unrelated in-branch member lacks safeguarding access', async () => {
    // select 1: member lookup; 2: SG-Lead branches → none; 3: members this
    // viewer guards → none. Guardianship is a row now, so it costs a query.
    mockDb.select
      .mockReturnValueOnce(chainTo([{ id: 'someone-else', homeBranchId: TEST_IDS.branchId, memberType: 'member', dateOfBirth: '2016-01-01' }]))
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([]));

    const res = await app.request(`/api/members/someone-else/health-record`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });
});

describe('PUT /api/members/:id/health-record', () => {
  it('upserts a record as admin and stamps consent', async () => {
    // select 1: member lookup; select 2: existing record → none
    mockDb.select
      .mockReturnValueOnce(chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId, memberType: 'member', dateOfBirth: '2016-01-01' }]))
      .mockReturnValueOnce(chainTo([]));
    mockDb.insert.mockReturnValueOnce(chainTo([{ id: 'hr-1', memberId: TEST_IDS.memberId, photoMediaConsent: true }]));

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/health-record`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ medicalConditions: 'Asthma', photoMediaConsent: true }),
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.photoMediaConsent).toBe(true);
  });
});

describe('guardian links', () => {
  /*
   * The whole route block had no router test. The service is covered in depth,
   * but nothing proved these three paths were MOUNTED, which is the half that
   * matters here: `/:id/guardians` sits directly after `/:id`, and the detach
   * route carries two parameters in one path.
   */
  const childId = TEST_IDS.memberId;
  const guardianMemberId = '440e8400-0000-0000-0000-00000000dddd';

  it('returns 401 without auth', async () => {
    const res = await app.request(`/api/members/${childId}/guardians`);
    expect(res.status).toBe(401);
  });

  it('returns the links for an admin, not the member row', async () => {
    mockDb.select
      // select 1: the child, as loadMemberForSafeguarding reads it
      .mockReturnValueOnce(chainTo([
        { id: childId, homeBranchId: TEST_IDS.branchId, memberType: 'child', dateOfBirth: '2016-01-01' },
      ]))
      // select 2: the links
      .mockReturnValueOnce(chainTo([
        {
          id: 'link-mother',
          memberId: childId,
          guardianMemberId,
          guardianFirstName: 'Emma',
          guardianLastName: 'Thompson',
          guardianPhotoUrl: null,
          guardianBranchName: 'London',
          guardianIsActive: true,
          relationship: 'Mother',
          isPrimary: true,
        },
      ]));

    const res = await app.request(`/api/members/${childId}/guardians`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data[0].guardianMemberId).toBe(guardianMemberId);
    expect(body.data[0].relationship).toBe('Mother');
  });

  it('returns 403 for a member with no safeguarding standing', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([
        { id: childId, homeBranchId: TEST_IDS.branchId, memberType: 'child', dateOfBirth: '2016-01-01' },
      ]))
      // the caller guards nobody
      .mockReturnValueOnce(chainTo([]));

    const res = await app.request(`/api/members/${childId}/guardians`, {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
  });

  /**
   * The detach route is keyed by the GUARDIAN's member id, so this pins that
   * the second parameter reaches the service rather than the first being read
   * twice. Both ids appear in the audit metadata, which is the only place the
   * two are distinguishable from outside.
   */
  it('detach reads the guardian id from the path, not the subject id', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([
        { id: childId, homeBranchId: TEST_IDS.branchId, memberType: 'child', dateOfBirth: '2016-01-01', isActive: true },
      ]))
      .mockReturnValueOnce(chainTo([{ id: 'link-mother', isPrimary: true }]));
    mockDb.update.mockReturnValue(chainTo([{ id: 'link-mother', isActive: false }]));
    const auditRows: unknown[] = [];
    mockDb.insert.mockImplementation(() => {
      const chain = chainTo([]) as Record<string, unknown>;
      chain['values'] = vi.fn((arg: unknown) => {
        auditRows.push(arg);
        return chain;
      });
      return chain;
    });

    const res = await app.request(
      `/api/members/${childId}/guardians/${guardianMemberId}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${adminToken}` } },
    );

    expect(res.status).toBe(200);
    const audit = auditRows.find(
      (r): r is Record<string, any> => typeof r === 'object' && r !== null && 'action' in r,
    );
    expect(audit!['metadata'].guardedMemberId).toBe(childId);
    expect(audit!['metadata'].guardianMemberId).toBe(guardianMemberId);
  });
});

describe('GET /api/members/safeguarding/unguarded-minors', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request('/api/members/safeguarding/unguarded-minors');
    expect(res.status).toBe(401);
  });

  it('returns the list for an admin (not captured by /:id)', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([
        { id: 'minor-1', firstName: 'Lily', lastName: 'Thompson', dateOfBirth: '2016-01-01', branchName: 'London', linkedGuardianCount: 0, guardianNames: null, emergencyContactName: null },
      ]))
      // The queue's count, for the paging line.
      .mockReturnValueOnce(chainTo([{ value: 73 }]));

    const res = await app.request('/api/members/safeguarding/unguarded-minors', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data.data[0].guardianStatus).toBe('none');
    // The total is what makes a safeguarding queue readable: one row on
    // screen out of seventy-three has to say so.
    expect(body.data.meta).toEqual({ page: 1, limit: 50, total: 73, totalPages: 2 });
  });

  it('refuses a page size past the house cap rather than serving it', async () => {
    const res = await app.request('/api/members/safeguarding/unguarded-minors?limit=5000', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(res.status).toBe(400);
  });

  it('returns 403 for a member without safeguarding access', async () => {
    mockDb.select.mockReturnValueOnce(chainTo([])); // SG-Lead branches → none
    const res = await app.request('/api/members/safeguarding/unguarded-minors', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
  });
});

// ── GET /api/members/:id/roles ─────────────────────────────

describe('GET /api/members/:id/roles', () => {
  it('should return roles for admin', async () => {
    const rolesData = [{ id: TEST_IDS.roleId, roleName: 'Worship Leader', branchId: TEST_IDS.branchId, isActive: true }];
    const chain = chainTo(rolesData);
    mockDb.select.mockReturnValueOnce(chain);

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/roles`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
  });
});

// ── The roles routes ───────────────────────────────────────

/**
 * Three of the four roles routes had no router test at all, which is how
 * `GET /roles` came to be mounted correctly by luck: it is declared above
 * `/:id` in router.ts, and nothing held that in place.
 */

describe('GET /api/members/roles', () => {
  it('returns the catalogue to an admin, and is not captured by /:id', async () => {
    // "roles" is a valid-looking path segment. If this route were declared
    // after `/:id`, Hono would route it to the member detail handler with
    // id="roles", and the picker would get a member-shaped 404 instead of the
    // catalogue. The assertion that matters is the shape, not the status.
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.roleId, roleName: 'Gift Aid Admin', description: null }]),
    );

    const res = await app.request('/api/members/roles', {
      headers: { Authorization: `Bearer ${adminToken}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as any;
    expect(body.data[0].roleName).toBe('Gift Aid Admin');
    // Derived in the service, so a picker can stop asking for a branch the
    // grant would ignore.
    expect(body.data[0].scopeKind).toBe('church');
  });

  it('returns 403 to a plain member', async () => {
    const res = await app.request('/api/members/roles', {
      headers: { Authorization: `Bearer ${memberToken}` },
    });
    expect(res.status).toBe(403);
  });
});

describe('POST /api/members/:id/roles', () => {
  it('accepts a body with no branchId, for a church-scoped role', async () => {
    // The schema required `branchId` until church scopes existed. A client
    // that correctly omits it for Gift Aid Admin got a 400 from Zod before
    // the service could file the row under the member home branch, so the
    // only way to grant a church role through the API was to send a branch
    // the grant then ignored.
    mockDb.select
      .mockReturnValueOnce(chainTo([{ id: TEST_IDS.memberId, homeBranchId: TEST_IDS.branchId }]))
      .mockReturnValueOnce(chainTo([{ id: TEST_IDS.roleId, roleName: 'Gift Aid Admin' }]))
      .mockReturnValueOnce(chainTo([{ id: TEST_IDS.branchId }]))
      .mockReturnValueOnce(chainTo([]))
      // dispatchRoleNotification's role lookup, then whatever the notification
      // layer reads.
      .mockReturnValue(chainTo([]));
    mockDb.insert.mockReturnValue(chainTo([{ id: TEST_IDS.roleId }]));

    const res = await app.request(`/api/members/${TEST_IDS.memberId}/roles`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ roleId: TEST_IDS.roleId }),
    });

    expect(res.status).toBe(201);
  });

  it('still rejects a malformed branchId rather than ignoring it', async () => {
    // Optional, not unvalidated.
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/roles`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ roleId: TEST_IDS.roleId, branchId: 'not-a-uuid' }),
    });

    expect(res.status).toBe(400);
  });

  it('returns 403 to a plain member', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/roles`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ roleId: TEST_IDS.roleId, branchId: TEST_IDS.branchId }),
    });

    expect(res.status).toBe(403);
  });
});

describe('DELETE /api/members/:id/roles/:roleAssignmentId', () => {
  it('returns 403 to a plain member', async () => {
    const res = await app.request(
      `/api/members/${TEST_IDS.memberId}/roles/${TEST_IDS.roleId}`,
      { method: 'DELETE', headers: { Authorization: `Bearer ${memberToken}` } },
    );
    expect(res.status).toBe(403);
    // The gate runs before anything is read, so a refused revoke cannot leak
    // whether the assignment exists.
    expect(mockDb.select).not.toHaveBeenCalled();
  });
});

// ── POST /api/members/:id/mfa-reset ────────────────────────

/**
 * The gate, not the behaviour - the service test covers what the reset does.
 *
 * Removing someone else's second factor is a sharper power than granting them
 * a role, so it is gated on systemRole rather than a branch capability. These
 * assert that the gate rejects before any of that runs.
 */
describe('POST /api/members/:id/mfa-reset', () => {
  it('returns 403 for a member without the admin role', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/mfa-reset`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${memberToken}` },
    });

    expect(res.status).toBe(403);
  });

  it('returns 401 without a token at all', async () => {
    const res = await app.request(`/api/members/${TEST_IDS.memberId}/mfa-reset`, {
      method: 'POST',
    });

    expect(res.status).toBe(401);
  });
});
