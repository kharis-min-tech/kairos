import { describe, it, expect, vi, beforeEach } from 'vitest';
import { signTestToken, TEST_IDS } from '../test-helpers';
import type { Grant } from '@kairos/types';

// RBAC Phase 1: authMiddleware now calls resolveGrants on every request.
// Router tests use partial-mock DBs, so we stub the resolver to return [].
// Service-level capability behavior is covered by grants.test.ts.
/**
 * `/api/me/leadership` used to echo `branchSystemAdminBranchIds` and
 * `branchDataAdminBranchIds` straight out of the JWT, and these tests set
 * them on the token to prove it. Those claims are minted at login and never
 * re-resolved, so the endpoint could report authority that had been revoked
 * — or, the way it actually bit, fail to report authority just granted, which
 * is what left a new branch admin with no Reports tab on web.
 *
 * The endpoint now derives both from `auth.grants`, which `authMiddleware`
 * re-resolves from the database on every request. So these tests stage a
 * GRANT rather than a claim, and the token's arrays are irrelevant — which is
 * the behaviour worth pinning.
 */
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
  delete: vi.fn(),
};

vi.mock('../db', () => ({ db: mockDb }));

const { resolveGrants } = await import('../lib/grants');

/** Stage the grants `authMiddleware` will resolve for the next request. */
function withGrants(...grants: Grant[]) {
  vi.mocked(resolveGrants).mockResolvedValueOnce(grants);
}

// Delete-account verifies the caller's password via @kairos/utils. Stub only
// verifyPassword so the rest of the utils surface (successResponse, errors,
// randomTokenHex) keeps working.
vi.mock('@kairos/utils', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@kairos/utils')>();
  return {
    ...actual,
    verifyPassword: vi.fn(async () => true),
  };
});
const utils = await import('@kairos/utils');
const mockVerifyPassword = utils.verifyPassword as unknown as ReturnType<typeof vi.fn>;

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

// ── Fixtures ───────────────────────────────────────────────

const fellowshipId = 'f1f1f1f1-0000-0000-0000-000000000001';
const coLeadFellowshipId = 'f2f2f2f2-0000-0000-0000-000000000002';
const leadDeptId = 'd1d1d1d1-0000-0000-0000-000000000003';
const deputyDeptId = 'd2d2d2d2-0000-0000-0000-000000000004';
const branchA = TEST_IDS.branchId;
const branchB = TEST_IDS.branch2Id;

const fellowshipLeaderRow = {
  id: fellowshipId,
  fellowshipName: 'K-Group: Hackney',
  branchId: branchA,
  leaderId: TEST_IDS.memberId,
  coLeaderId: null as string | null,
};
const fellowshipCoLeadRow = {
  id: coLeadFellowshipId,
  fellowshipName: 'K-Group: Bow',
  branchId: branchA,
  leaderId: 'someone-else',
  coLeaderId: TEST_IDS.memberId,
};
const leadDeptRow = {
  id: leadDeptId,
  departmentName: 'Choir',
  branchId: branchA,
  leadMemberId: TEST_IDS.memberId,
  deputyMemberId: null as string | null,
};
const deputyDeptRow = {
  id: deputyDeptId,
  departmentName: 'Ushers',
  branchId: branchA,
  leadMemberId: 'someone-else',
  deputyMemberId: TEST_IDS.memberId,
};

beforeEach(() => {
  vi.resetAllMocks();
});

// ── GET /api/me/leadership ─────────────────────────────────

describe('GET /api/me/leadership', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request('/api/me/leadership');
    expect(res.status).toBe(401);
  });

  it('returns empty arrays for a plain member', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([])) // fellowships
      .mockReturnValueOnce(chainTo([])); // branch_departments

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.success).toBe(true);
    expect(body.data).toEqual({
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      leadFellowships: [],
      coLeadFellowships: [],
      leadDepartments: [],
      deputyDepartments: [],
    });
  });

  it('reports branch-admin authority from grants, not from the token', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([]));

    withGrants(
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
      { role: 'BranchDataAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
    );

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([branchA]);
    expect(body.data.branchDataAdminBranchIds).toEqual([branchA]);
  });

  /**
   * The point of the change, stated directly: a token can claim whatever it
   * likes and the endpoint answers from the grants.
   */
  it('ignores stale branch-admin claims on the token', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([]));

    // No grants staged — this authority was revoked since the token was minted.
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA],
      branchDataAdminBranchIds: [branchA],
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([]);
    expect(body.data.branchDataAdminBranchIds).toEqual([]);
  });

  it('splits fellowships into lead vs co-lead based on memberId match', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow, fellowshipCoLeadRow]))
      .mockReturnValueOnce(chainTo([]));

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.leadFellowships).toEqual([
      { id: fellowshipId, fellowshipName: 'K-Group: Hackney', branchId: branchA },
    ]);
    expect(body.data.coLeadFellowships).toEqual([
      { id: coLeadFellowshipId, fellowshipName: 'K-Group: Bow', branchId: branchA },
    ]);
  });

  it('splits branch_departments into lead vs deputy based on memberId match', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([leadDeptRow, deputyDeptRow]));

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.leadDepartments).toEqual([
      { id: leadDeptId, departmentName: 'Choir', branchId: branchA },
    ]);
    expect(body.data.deputyDepartments).toEqual([
      { id: deputyDeptId, departmentName: 'Ushers', branchId: branchA },
    ]);
  });

  it('returns echoed arrays even for a system admin (their authority comes from systemRole)', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([]));

    const token = await signTestToken({ systemRole: 'admin' });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([]);
    expect(body.data.branchDataAdminBranchIds).toEqual([]);
  });

  it('returns full shape with all four categories populated', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow, fellowshipCoLeadRow]))
      .mockReturnValueOnce(chainTo([leadDeptRow, deputyDeptRow]));

    withGrants(
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchB }, branchId: branchB },
      { role: 'BranchDataAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
    );

    // The token still carries the old claims. They are ignored — the arrays
    // below come from the grants above.
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA, branchB],
      branchDataAdminBranchIds: [branchA],
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([branchA, branchB]);
    expect(body.data.branchDataAdminBranchIds).toEqual([branchA]);
    expect(body.data.leadFellowships).toHaveLength(1);
    expect(body.data.coLeadFellowships).toHaveLength(1);
    expect(body.data.leadDepartments).toHaveLength(1);
    expect(body.data.deputyDepartments).toHaveLength(1);
  });

  // ── Phase 4: scope-aware narrowing ───────────────────────
  //
  // When auth.scope is set, the response is narrowed to that one entity. The
  // dashboard + reports surfaces consume getMyLeadership as their source of
  // truth, so narrowing here is what produces a single-fellowship view for a
  // scope-bound leader without touching the UI.

  it('scope=fellowship:F filters to just that fellowship + empties other arrays', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow, fellowshipCoLeadRow]))
      .mockReturnValueOnce(chainTo([leadDeptRow, deputyDeptRow]));

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA],
      branchDataAdminBranchIds: [branchA],
      scope: { kind: 'fellowship', id: fellowshipId },
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.leadFellowships).toEqual([
      { id: fellowshipId, fellowshipName: 'K-Group: Hackney', branchId: branchA },
    ]);
    expect(body.data.coLeadFellowships).toEqual([]);
    expect(body.data.leadDepartments).toEqual([]);
    expect(body.data.deputyDepartments).toEqual([]);
    expect(body.data.branchSystemAdminBranchIds).toEqual([]);
    expect(body.data.branchDataAdminBranchIds).toEqual([]);
  });

  it('scope=department:D filters to just that department + empties other arrays', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow, fellowshipCoLeadRow]))
      .mockReturnValueOnce(chainTo([leadDeptRow, deputyDeptRow]));

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA],
      branchDataAdminBranchIds: [branchA],
      scope: { kind: 'department', id: deputyDeptId },
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.leadFellowships).toEqual([]);
    expect(body.data.coLeadFellowships).toEqual([]);
    expect(body.data.leadDepartments).toEqual([]);
    expect(body.data.deputyDepartments).toEqual([
      { id: deputyDeptId, departmentName: 'Ushers', branchId: branchA },
    ]);
    expect(body.data.branchSystemAdminBranchIds).toEqual([]);
    expect(body.data.branchDataAdminBranchIds).toEqual([]);
  });

  it('scope=branch:B narrows admin arrays to that branch + empties leadership arrays', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow]))
      .mockReturnValueOnce(chainTo([leadDeptRow]));

    withGrants(
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchB }, branchId: branchB },
      { role: 'BranchDataAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
      { role: 'BranchDataAdmin', scope: { kind: 'branch', id: branchB }, branchId: branchB },
    );

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA, branchB],
      branchDataAdminBranchIds: [branchA, branchB],
      scope: { kind: 'branch', id: branchA },
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([branchA]);
    expect(body.data.branchDataAdminBranchIds).toEqual([branchA]);
    expect(body.data.leadFellowships).toEqual([]);
    expect(body.data.coLeadFellowships).toEqual([]);
    expect(body.data.leadDepartments).toEqual([]);
    expect(body.data.deputyDepartments).toEqual([]);
  });

  it('scope=branch:B drops admin assignments the user does not hold', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([]))
      .mockReturnValueOnce(chainTo([]));

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      // User holds BSA only on branchA — scope=branchB would yield nothing
      branchSystemAdminBranchIds: [branchA],
      branchDataAdminBranchIds: [], grants: [],
      scope: { kind: 'branch', id: branchB },
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([]);
    expect(body.data.branchDataAdminBranchIds).toEqual([]);
  });

  it('scope=undefined preserves legacy unfiltered behavior (regression)', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([fellowshipLeaderRow, fellowshipCoLeadRow]))
      .mockReturnValueOnce(chainTo([leadDeptRow, deputyDeptRow]));

    withGrants(
      { role: 'BranchAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
      { role: 'BranchDataAdmin', scope: { kind: 'branch', id: branchA }, branchId: branchA },
    );

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
      branchSystemAdminBranchIds: [branchA],
      branchDataAdminBranchIds: [branchA],
      // explicitly no `scope`
    });

    const res = await app.request('/api/me/leadership', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = await res.json() as any;
    expect(body.data.branchSystemAdminBranchIds).toEqual([branchA]);
    expect(body.data.branchDataAdminBranchIds).toEqual([branchA]);
    expect(body.data.leadFellowships).toHaveLength(1);
    expect(body.data.coLeadFellowships).toHaveLength(1);
    expect(body.data.leadDepartments).toHaveLength(1);
    expect(body.data.deputyDepartments).toHaveLength(1);
  });
});

// ── POST /api/me/delete-account ────────────────────────────

describe('POST /api/me/delete-account', () => {
  beforeEach(() => {
    mockVerifyPassword.mockReset();
    mockVerifyPassword.mockResolvedValue(true);
  });

  it('returns 401 without an auth header', async () => {
    const res = await app.request('/api/me/delete-account', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ currentPassword: 'x' }),
    });
    expect(res.status).toBe(401);
  });

  it('returns 400 when currentPassword is missing', async () => {
    const token = await signTestToken({ memberId: TEST_IDS.memberId });
    const res = await app.request('/api/me/delete-account', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({}),
    });
    expect(res.status).toBe(400);
  });

  it('returns 401 when the password is wrong', async () => {
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.memberId, passwordHash: '$2b$10$stub', isActive: true }]),
    );
    mockVerifyPassword.mockResolvedValueOnce(false);
    const token = await signTestToken({ memberId: TEST_IDS.memberId });
    const res = await app.request('/api/me/delete-account', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ currentPassword: 'nope' }),
    });
    expect(res.status).toBe(401);
  });

  // ── DPIA risk R5 ──
  //
  // Scrubbing `photo_url` is not erasure: the photograph lives in Cloudflare
  // Images and survived, permanently retrievable by anyone who had ever seen
  // the URL and unfindable from our side. These assert that the image is now
  // destroyed, and that an erasure which could NOT destroy it is recorded as
  // incomplete rather than reported as success.
  describe('destroys the profile photograph, not just the reference', () => {
    const PHOTO = 'https://imagedelivery.net/hash-1/img-abc/public';

    function arrangeErasure(photoUrl: string | null) {
      mockDb.select.mockReturnValueOnce(
        chainTo([
          { id: TEST_IDS.memberId, passwordHash: '$2b$10$stub', isActive: true, photoUrl },
        ]),
      );
      mockDb.update.mockReturnValueOnce(chainTo([]));
      mockDb.delete.mockReturnValueOnce(chainTo([]));
      // The audit insert.
      const insertChain = chainTo([{ id: 'audit-1' }]);
      mockDb.insert.mockReturnValueOnce(insertChain);
      return insertChain;
    }

    async function erase() {
      const token = await signTestToken({ memberId: TEST_IDS.memberId });
      return app.request('/api/me/delete-account', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${token}` },
        body: JSON.stringify({ currentPassword: 'right' }),
      });
    }

    it('calls Cloudflare to delete the image when credentials are present', async () => {
      process.env['CF_IMAGES_ACCOUNT_ID'] = 'acct-1';
      process.env['CF_IMAGES_ACCOUNT_HASH'] = 'hash-1';
      process.env['CF_IMAGES_TOKEN'] = 'tok-1';
      const fetchSpy = vi.fn(async () => ({ ok: true, status: 200 }) as unknown as Response);
      vi.stubGlobal('fetch', fetchSpy);
      try {
        arrangeErasure(PHOTO);
        const res = await erase();
        expect(res.status).toBe(200);
        const calls = fetchSpy.mock.calls as unknown as Array<[string, RequestInit]>;
        const deleteCall = calls.find(
          (call) => typeof call[0] === 'string' && call[0].includes('/images/v1/img-abc'),
        );
        expect(deleteCall, 'no DELETE was issued for the stored image').toBeDefined();
        expect(deleteCall![1].method).toBe('DELETE');
      } finally {
        vi.unstubAllGlobals();
        delete process.env['CF_IMAGES_ACCOUNT_ID'];
        delete process.env['CF_IMAGES_ACCOUNT_HASH'];
        delete process.env['CF_IMAGES_TOKEN'];
      }
    });

    it('records the erasure as a FAILURE when the image could not be destroyed', async () => {
      // No credentials configured, so the image survives. The member row is
      // still scrubbed — erasure must not be blocked by a storage problem —
      // but the audit row has to say the erasure was incomplete, or nobody can
      // discover that a child's photograph is still out there.
      const insertChain = arrangeErasure(PHOTO);
      const res = await erase();
      expect(res.status).toBe(200);

      const row = (insertChain.values as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<string, unknown>;
      expect(row['action']).toBe('member_erased');
      expect(row['outcome']).toBe('failure');
      expect((row['metadata'] as Record<string, unknown>)['photoDeletion']).toBe('failed');
    });

    it('records success when there was no remote image to destroy', async () => {
      const insertChain = arrangeErasure(null);
      const res = await erase();
      expect(res.status).toBe(200);

      const row = (insertChain.values as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<string, unknown>;
      expect(row['action']).toBe('member_erased');
      expect(row['outcome']).toBe('success');
      expect((row['metadata'] as Record<string, unknown>)['photoDeletion']).toBe('nothing-to-delete');
    });

    it('never records the erased data in the audit row', async () => {
      const insertChain = arrangeErasure(PHOTO);
      await erase();
      const row = (insertChain.values as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<string, unknown>;
      const serialised = JSON.stringify(row['metadata']);
      expect(serialised).not.toContain('img-abc');
      expect(serialised).not.toContain('imagedelivery');
    });
  });

  it('scrubs PII and returns 200 on success', async () => {
    mockDb.select.mockReturnValueOnce(
      chainTo([{ id: TEST_IDS.memberId, passwordHash: '$2b$10$stub', isActive: true }]),
    );
    const updateChain = chainTo([]);
    mockDb.update.mockReturnValueOnce(updateChain);
    mockDb.delete.mockReturnValueOnce(chainTo([]));

    const token = await signTestToken({ memberId: TEST_IDS.memberId });
    const res = await app.request('/api/me/delete-account', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ currentPassword: 'right' }),
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { deleted: boolean } };
    expect(body.data.deleted).toBe(true);
    // The scrub call ran with the anonymising fields.
    const setCall = (updateChain.set as ReturnType<typeof vi.fn>).mock.calls[0]![0] as Record<string, unknown>;
    expect(setCall['firstName']).toBe('Deleted');
    expect(setCall['lastName']).toBe('User');
    expect(setCall['isActive']).toBe(false);
    expect(setCall['email']).toMatch(/^deleted-.*@deleted\.kairos\.local$/);
    expect(setCall['photoUrl']).toBeNull();
    expect(setCall['phone']).toBeNull();
    // And notification preferences were purged.
    expect(mockDb.delete).toHaveBeenCalled();
  });
});

// ── GET /api/me/consent ────────────────────────────────────
//
// The consent endpoint routes through hasPrivilegedRole → listConsentStatuses.
// We assert the two branches that matter for the confidentiality gate:
//   • plain member → admin_confidentiality.required=false
//   • privileged (systemRole=admin) → admin_confidentiality.required=true

describe('GET /api/me/consent', () => {
  beforeEach(() => {
    delete process.env['CONSENT_VERSION_ADMIN_CONFIDENTIALITY'];
  });

  it('returns 401 without an auth header', async () => {
    const res = await app.request('/api/me/consent');
    expect(res.status).toBe(401);
  });

  it('marks admin_confidentiality as NOT required for a plain member', async () => {
    // hasPrivilegedRole checks fellowships + branch_departments (both empty)
    // then listConsentStatuses reads consent rows (also empty).
    mockDb.select
      .mockReturnValueOnce(chainTo([])) // fellowships leader query
      .mockReturnValueOnce(chainTo([])) // branch_departments lead query
      .mockReturnValueOnce(chainTo([])); // consent_records rows

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
    });
    const res = await app.request('/api/me/consent', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { statuses: Array<{ consentType: string; required: boolean; needsAccept: boolean }> };
    };
    const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
    expect(conf.required).toBe(false);
    expect(conf.needsAccept).toBe(false);
    // But acceptable_use IS required for everyone
    const aup = body.data.statuses.find((s) => s.consentType === 'acceptable_use')!;
    expect(aup.required).toBe(true);
    expect(aup.needsAccept).toBe(true);
  });

  it('marks admin_confidentiality as REQUIRED for a system admin', async () => {
    // systemRole=admin short-circuits hasPrivilegedRole — no DB check needed
    // for privilege. So only listConsentStatuses's select runs.
    mockDb.select.mockReturnValueOnce(chainTo([])); // consent_records rows

    const token = await signTestToken({ systemRole: 'admin' });
    const res = await app.request('/api/me/consent', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { statuses: Array<{ consentType: string; required: boolean; needsAccept: boolean }> };
    };
    const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
    expect(conf.required).toBe(true);
    expect(conf.needsAccept).toBe(true);
  });

  it('marks admin_confidentiality as REQUIRED for a BranchAdmin', async () => {
    mockDb.select.mockReturnValueOnce(chainTo([])); // consent_records rows

    // Staged as a grant, not as a token claim. `hasPrivilegedRole` decides who
    // owes the confidentiality undertaking, and it used to short-circuit on
    // `branchSystemAdminBranchIds` from the JWT — which is minted at login and
    // never refreshed, so a freshly-promoted branch admin was not asked to
    // sign until their token happened to roll over.
    withGrants({
      role: 'BranchAdmin',
      scope: { kind: 'branch', id: TEST_IDS.branchId },
      branchId: TEST_IDS.branchId,
    });

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
    });
    const res = await app.request('/api/me/consent', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { statuses: Array<{ consentType: string; required: boolean }> };
    };
    const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
    expect(conf.required).toBe(true);
  });

  it('marks admin_confidentiality as REQUIRED when the caller leads a fellowship', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([{ id: 'fellowship-1' }])) // fellowships leader query returns a row
      .mockReturnValueOnce(chainTo([])) // branch_departments empty
      .mockReturnValueOnce(chainTo([])); // consent_records rows

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
    });
    const res = await app.request('/api/me/consent', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { statuses: Array<{ consentType: string; required: boolean }> };
    };
    const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
    expect(conf.required).toBe(true);
  });

  /**
   * The roles that were missed until 22/12/2026.
   *
   * `hasPrivilegedRole` named BranchAdmin and BranchDataAdmin and checked the
   * two leadership tables, and the undertaking's own prose named the same
   * four. Every role below plainly reads other people's personal data and was
   * never once asked to sign the Article 32(4) undertaking.
   *
   * BranchPastor is the sharpest of them. Main Pastor is not a role row: it is
   * a `branch_leadership` appointment that `resolveGrants` turns into a
   * BranchPastor grant carrying safeguarding:read/write. It implies no
   * BranchAdmin grant, so a Main Pastor holding nothing else read their
   * branch's safeguarding records and owed nothing.
   */
  it.each([
    ['a Gift Aid Admin', "donors' names, addresses and declarations", 'GiftAidAdmin'],
    ['a Safeguarding Head', 'safeguarding records church-wide', 'SafeguardingHead'],
    ['a Safeguarding Lead', "a branch's safeguarding records", 'SafeguardingLead'],
    ['a Membership Admin', 'membership cohorts church-wide', 'MembershipAdmin'],
    ['a Membership Champion', 'branch membership records', 'MembershipChampion'],
    ['a New Believers Mentor', 'new convert contact records', 'NewBelieversMentor'],
    ['a New Believers Teacher', 'new convert contact records', 'NewBelieversTeacher'],
    ['a Main Pastor', "a branch's safeguarding records", 'BranchPastor'],
  ])(
    'marks admin_confidentiality as REQUIRED for %s, who sees %s',
    async (_label, _sees, role) => {
      // Every query this request can make returns no rows, whichever path the
      // code takes. Staged persistently rather than once-each so that a check
      // which fell back to the fellowship and branch_department lookups still
      // completes and answers `required: false`. Without that, breaking the
      // grant check makes these tests fail with a 500 from an unstubbed query
      // instead of on the permission outcome, which is not the same proof.
      mockDb.select.mockReturnValue(chainTo([]));

      withGrants({
        role,
        scope: { kind: 'branch', id: TEST_IDS.branchId },
        branchId: TEST_IDS.branchId,
      } as unknown as Grant);

      const token = await signTestToken({
        systemRole: 'member',
        memberId: TEST_IDS.memberId,
      });
      const res = await app.request('/api/me/consent', {
        headers: { authorization: `Bearer ${token}` },
      });

      expect(res.status).toBe(200);
      const body = (await res.json()) as {
        data: { statuses: Array<{ consentType: string; required: boolean }> };
      };
      const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
      expect(conf.required).toBe(true);
    },
  );

  /**
   * The converse, so the widened check has not simply become "everyone". A
   * member with no grant and no leadership owes the undertaking nothing, and
   * asking them to sign one would be its own fault: it would tell them they
   * hold access they do not have.
   */
  it('still does NOT require it of a member with no grant and no leadership', async () => {
    mockDb.select
      .mockReturnValueOnce(chainTo([])) // fellowships leader query
      .mockReturnValueOnce(chainTo([])) // branch_departments lead query
      .mockReturnValueOnce(chainTo([])); // consent_records rows

    withGrants();

    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
    });
    const res = await app.request('/api/me/consent', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: { statuses: Array<{ consentType: string; required: boolean }> };
    };
    const conf = body.data.statuses.find((s) => s.consentType === 'admin_confidentiality')!;
    expect(conf.required).toBe(false);
  });
});

// ── GET /api/me/export ─────────────────────────────────────

describe('GET /api/me/export', () => {
  it('returns 401 without an auth header', async () => {
    const res = await app.request('/api/me/export');
    expect(res.status).toBe(401);
  });

  it('returns the caller data blob and never leaks the password hash', async () => {
    const memberRow = {
      id: TEST_IDS.memberId,
      firstName: 'Ada',
      lastName: 'Lovelace',
      email: 'ada@example.com',
      passwordHash: '$2b$10$SECRET_HASH_DO_NOT_LEAK',
      passwordResetToken: 'reset-token-secret',
      isActive: true,
    };
    mockDb.select.mockReturnValueOnce(chainTo([memberRow]));
    // The remaining 8 selects in Promise.all get empty defaults.
    mockDb.select.mockReturnValue(chainTo([]));

    const token = await signTestToken({ memberId: TEST_IDS.memberId });
    const res = await app.request('/api/me/export', {
      headers: { authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: { exportedAt: string; member: Record<string, unknown> } };
    expect(body.data.exportedAt).toBeTruthy();
    expect(body.data.member['firstName']).toBe('Ada');
    expect(body.data.member['passwordHash']).toBeUndefined();
    expect(body.data.member['passwordResetToken']).toBeUndefined();
  });
});

// ── GET /api/me/approvals ──────────────────────────────────

describe('GET /api/me/approvals', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request('/api/me/approvals');
    expect(res.status).toBe(401);
  });

  it('returns an empty list for a plain member with no scope grants', async () => {
    // fellowshipIdsCallerCanApprove + branchDeptIdsCallerCanApprove each hit
    // the DB once; both return [] which short-circuits the join-request
    // queries. Signup query is gated on branchWide capability which a plain
    // member lacks, so we never hit it.
    mockDb.select.mockReturnValue(chainTo([]));
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
    const res = await app.request('/api/me/approvals', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(body.data).toEqual([]);
  });
});

// ── GET /api/me/followups ──────────────────────────────────

describe('GET /api/me/followups', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request('/api/me/followups');
    expect(res.status).toBe(401);
  });

  it('returns an empty list for a plain member', async () => {
    mockDb.select.mockReturnValue(chainTo([]));
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
    const res = await app.request('/api/me/followups', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as { data: unknown[] };
    expect(body.data).toEqual([]);
  });

  // Regression, 2026-10-04: `max(contacted_at)` rides a raw sql<> fragment, so
  // drizzle hands it back as a STRING, not a Date. Calling .toISOString() on it
  // threw `r.lastContactedAt.toISOString is not a function`, which 500'd this
  // route and GET /api/me/home with it for any caller holding mentor
  // enrolments in scope — i.e. every admin.
  it('normalises a string lastContactedAt from the SQL aggregate', async () => {
    mockDb.select.mockReturnValue(
      chainTo([
        {
          id: 'e1e1e1e1-0000-0000-0000-000000000001',
          memberId: TEST_IDS.memberId,
          firstName: 'Ada',
          lastName: 'Okoro',
          status: 'Following Up',
          // The shared chain mock feeds this one row to every query in
          // listMyFollowups, so it carries the fields each branch reads.
          // `createdAt` / `contactedAt` are real columns (drizzle hands back
          // Dates); `lastContactedAt` is the raw aggregate under test and is
          // deliberately a string, as Postgres actually returns it.
          createdAt: new Date('2026-09-20T09:00:00.000Z'),
          contactedAt: new Date('2026-09-25T09:00:00.000Z'),
          nextFollowUpDate: '2026-09-30',
          lastContactedAt: '2026-09-28 19:00:00+00',
          // The assigned-member branch reads these two. `assignedAt` is a real
          // column, so drizzle hands back a Date.
          contextKind: 'branch',
          assignedAt: new Date('2026-09-18T09:00:00.000Z'),
        },
      ]),
    );
    const token = await signTestToken({
      systemRole: 'admin',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
    const res = await app.request('/api/me/followups', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ kind: string; lastContactedAt?: string | null }>;
    };
    const dated = body.data.filter((i) => i.lastContactedAt);
    expect(dated.length).toBeGreaterThan(0);
    for (const item of dated) {
      expect(item.lastContactedAt).toBe('2026-09-28T19:00:00.000Z');
    }
  });

  it('carries people assigned to the caller, with the number they need to ring', async () => {
    mockDb.select.mockReturnValue(
      chainTo([
        {
          id: 'a1a1a1a1-0000-0000-0000-000000000001',
          memberId: TEST_IDS.memberId,
          firstName: 'Grace',
          lastName: 'Mensah',
          photoUrl: null,
          phone: '07700 900123',
          email: 'grace@example.org',
          contextKind: 'branch',
          fellowshipName: null,
          departmentName: null,
          assignedAt: new Date('2026-09-18T09:00:00.000Z'),
          createdAt: new Date('2026-09-18T09:00:00.000Z'),
          contactedAt: new Date('2026-09-18T09:00:00.000Z'),
        },
      ]),
    );
    // A plain member with no grants. Before the assignment model there was
    // nothing this caller could see here at all.
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
    const res = await app.request('/api/me/followups', {
      headers: { Authorization: `Bearer ${token}` },
    });

    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      data: Array<{ kind: string; phone?: string | null; subjectName?: string }>;
    };
    const assigned = body.data.filter((i) => i.kind === 'assigned_member');
    expect(assigned.length).toBeGreaterThan(0);
    // The contact details are the point: an active assignment widens the
    // directory for that one person, because somebody who cannot see the
    // number cannot make the call.
    expect(assigned[0]!.phone).toBe('07700 900123');
    expect(assigned[0]!.subjectName).toBe('Grace Mensah');
  });
});

// ── My children ────────────────────────────────────────────
//
// The route exists because under-16s cannot sign in and `POST /api/members`
// needs `branch:write`, so a parent had no way to put their own children on
// the record. These tests pin the two guardrails that make self-service safe:
// the record must actually be a minor's, and a plain member must be able to
// do it without any grant.

describe('GET /api/me/children', () => {
  it('returns 401 without auth', async () => {
    const res = await app.request('/api/me/children');
    expect(res.status).toBe(401);
  });

  it('needs no capability — a plain member reads their own children', async () => {
    mockDb.select.mockReturnValue(chainTo([]));
    const token = await signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
    const res = await app.request('/api/me/children', {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(res.status).toBe(200);
  });
});

describe('POST /api/me/children', () => {
  const body = (over: Record<string, unknown> = {}) =>
    JSON.stringify({
      firstName: 'Ada',
      lastName: 'Bolu',
      dateOfBirth: '2020-04-02',
      ...over,
    });

  async function memberToken() {
    return signTestToken({
      systemRole: 'member',
      memberId: TEST_IDS.memberId,
      branchId: branchA,
    });
  }

  it('returns 401 without auth', async () => {
    const res = await app.request('/api/me/children', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body(),
    });
    expect(res.status).toBe(401);
  });

  it('rejects a date of birth that is not a minor', async () => {
    // The record is typed `child` and every U16 protection hangs off that, so
    // an adult filed as one would be a minor the system cannot see.
    const res = await app.request('/api/me/children', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await memberToken()}`,
      },
      body: body({ dateOfBirth: '1990-01-01' }),
    });
    expect(res.status).toBe(400);
    const parsed = (await res.json()) as { message: string };
    expect(parsed.message).toMatch(/under 16/i);
  });

  it('requires a date of birth at all', async () => {
    const res = await app.request('/api/me/children', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await memberToken()}`,
      },
      body: JSON.stringify({ firstName: 'Ada', lastName: 'Bolu' }),
    });
    expect(res.status).toBe(400);
  });

  it('rejects a relationship outside the allowed set', async () => {
    const res = await app.request('/api/me/children', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${await memberToken()}`,
      },
      body: body({ relationship: 'Stepmother' }),
    });
    expect(res.status).toBe(400);
  });

  it('offers no way to claim a child who already exists', async () => {
    // The dangerous operation is linking yourself as guardian to an existing
    // child record. It is not exposed here on purpose — only creation is —
    // so there is no route to assert against beyond its absence.
    const res = await app.request(
      `/api/me/children/${TEST_IDS.memberId}/guardian`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${await memberToken()}`,
        },
        body: JSON.stringify({}),
      },
    );
    expect(res.status).toBe(404);
  });
});
