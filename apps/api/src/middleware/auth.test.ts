import { describe, it, expect, vi } from 'vitest';
import type { Context } from 'hono';
import { SignJWT } from 'jose';
import { UnauthorizedError, ForbiddenError } from '@kairos/utils';
import type { AuthContext } from '@kairos/types';
import { FunctionalRole } from '@kairos/types';

async function signTestJwt(
  payload: Record<string, unknown>,
  secret: string,
  expiresIn: string,
): Promise<string> {
  const key = new TextEncoder().encode(secret);
  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256' })
    .setExpirationTime(expiresIn)
    .sign(key);
}

// Stub the db singleton — middleware/auth.ts imports it for resolveGrants,
// and the real db.ts module throws at import-time when DATABASE_URL is unset.
vi.mock('../db', () => ({ db: {} }));
// Stub the grant RESOLVER — middleware calls it on every request and these
// tests drive the middleware directly, so there is no DB to resolve against.
//
// `authHasCapability` is NOT stubbed off. It used to be `vi.fn(() => false)`,
// which made the capability arm of `requireBranchAdmin` unreachable: every
// test here drove the legacy branch-id arrays instead, and a test asserting
// the capability arm REFUSES would have passed whatever the arm did. It now
// delegates to the real matcher, so the grants in an `AuthContext` fixture
// mean what they mean everywhere else.
//
// Everything else comes through unchanged, by spreading the real module. The
// mock used to re-implement `authHasCapability` by hand, which worked until
// the module grew a value the middleware depends on: `ANY_SCOPE`. A hand-built
// mock without it leaves `ANY_SCOPE` undefined inside the middleware, so
// `scope === ANY_SCOPE` and `target ?? ANY_SCOPE` both silently take the old
// unscoped path and every gate test below passes for the wrong reason. Partial
// mocks of a module that exports constants as well as functions decay like
// this on their own schedule.
vi.mock('../lib/grants', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../lib/grants')>();
  return { ...actual, resolveGrants: vi.fn(async () => []) };
});

const {
  authMiddleware,
  requireBranchAdmin,
  requireBranchSystemAdmin,
  requireRole,
  requireCapability,
  requireAnyCapability,
  ANY_SCOPE,
} = await import('./auth');

// ── Fixtures ────────────────────────────────────────────────

const branchA = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
const branchB = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

function makeAuth(over: Partial<AuthContext> = {}): AuthContext {
  return {
    memberId: '11111111-1111-1111-1111-111111111111',
    email: 'user@kairos.local',
    systemRole: 'member',
    branchId: branchA,
    homeBranchId: branchA,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    grants: [],
    ...over,
  };
}

/** Build a tiny fake Hono context exposing only what the middleware uses. */
function makeCtx(auth: AuthContext, params: Record<string, string> = {}): Context {
  return {
    get: (key: string) => (key === 'auth' ? auth : undefined),
    req: { param: (k: string) => params[k] },
  } as unknown as Context;
}

// ── authMiddleware ──────────────────────────────────────────

/**
 * Build a minimal Hono context that captures `set('auth', ...)` payloads
 * and exposes Authorization-header lookup. Just enough surface for
 * authMiddleware to do its work.
 */
function makeAuthCtx(authHeader?: string): { ctx: Context; getAuthPayload: () => AuthContext | undefined } {
  let stored: AuthContext | undefined;
  const ctx = {
    req: { header: (k: string) => (k === 'Authorization' ? authHeader : undefined) },
    set: (k: string, v: unknown) => {
      if (k === 'auth') stored = v as AuthContext;
    },
  } as unknown as Context;
  return { ctx, getAuthPayload: () => stored };
}

describe('authMiddleware', () => {
  const JWT_SECRET = 'dev-secret-change-me';

  it('rejects requests without a Bearer header', async () => {
    const next = vi.fn();
    const { ctx } = makeAuthCtx(undefined);
    await expect(authMiddleware(ctx, next)).rejects.toThrow(UnauthorizedError);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects a session token used as an access token', async () => {
    // A holder of the short-lived role-selection sessionToken must NEVER
    // be able to access protected endpoints. If this guard regresses, an
    // attacker who intercepts a sessionToken could effectively pin a
    // pending-role session as their access credential.
    const sessionToken = await signTestJwt(
      { kind: 'role-selection', memberId: '11111111-1111-1111-1111-111111111111' },
      JWT_SECRET,
      '5m',
    );
    const next = vi.fn();
    const { ctx } = makeAuthCtx(`Bearer ${sessionToken}`);
    await expect(authMiddleware(ctx, next)).rejects.toThrow(
      /cannot be used as an access token/,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('accepts a normal access token and stores the auth payload', async () => {
    const accessToken = await signTestJwt(
      {
        memberId: '11111111-1111-1111-1111-111111111111',
        email: 'user@kairos.local',
        systemRole: 'member',
        activeRole: 'member',
        branchId: branchA,
      },
      JWT_SECRET,
      '15m',
    );
    const next = vi.fn();
    const { ctx, getAuthPayload } = makeAuthCtx(`Bearer ${accessToken}`);
    await authMiddleware(ctx, next);
    expect(next).toHaveBeenCalledOnce();
    expect(getAuthPayload()?.memberId).toBe('11111111-1111-1111-1111-111111111111');
    expect(getAuthPayload()?.activeRole).toBe('member');
  });

  it('fills the home branch from the active branch on a token minted without it', async () => {
    // Every token already in circulation when `homeBranchId` was added lacks
    // the field. Reading it as `undefined` would put `undefined` into the
    // branch set `branchIdsVisibleFor` builds, so the fallback is not a
    // nicety. It is also exact rather than approximate: for everyone who is
    // not mid-visit the two ids are the same value, and a member who WAS
    // visiting keeps the old behaviour until their token refreshes.
    const legacyToken = await signTestJwt(
      {
        memberId: '11111111-1111-1111-1111-111111111111',
        email: 'user@kairos.local',
        systemRole: 'member',
        activeRole: 'member',
        branchId: branchA,
      },
      JWT_SECRET,
      '15m',
    );
    const next = vi.fn();
    const { ctx, getAuthPayload } = makeAuthCtx(`Bearer ${legacyToken}`);
    await authMiddleware(ctx, next);
    expect(getAuthPayload()?.homeBranchId).toBe(branchA);
  });

  it('keeps both branches from a token that carries them', async () => {
    const visitingToken = await signTestJwt(
      {
        memberId: '11111111-1111-1111-1111-111111111111',
        email: 'user@kairos.local',
        systemRole: 'member',
        activeRole: 'member',
        branchId: branchB,
        homeBranchId: branchA,
      },
      JWT_SECRET,
      '15m',
    );
    const next = vi.fn();
    const { ctx, getAuthPayload } = makeAuthCtx(`Bearer ${visitingToken}`);
    await authMiddleware(ctx, next);
    expect(getAuthPayload()?.branchId).toBe(branchB);
    expect(getAuthPayload()?.homeBranchId).toBe(branchA);
  });
});

// ── requireRole ─────────────────────────────────────────────

describe('requireRole', () => {
  it('passes through when systemRole matches', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'admin' }));
    await requireRole('admin')(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('throws Forbidden when systemRole does not match', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'member' }));
    await expect(requireRole('admin')(ctx, next)).rejects.toThrow(ForbiddenError);
    expect(next).not.toHaveBeenCalled();
  });
});

// ── requireBranchAdmin ──────────────────────────────────────

describe('requireBranchAdmin', () => {
  it('allows system admins regardless of branch arrays', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'admin' }), { id: branchA });
    await requireBranchAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('allows Branch System Admin of the requested branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchSystemAdminBranchIds: [branchA] }),
      { id: branchA },
    );
    await requireBranchAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('allows Branch Data Admin of the requested branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchDataAdminBranchIds: [branchA] }),
      { id: branchA },
    );
    await requireBranchAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejects Branch System Admin of a different branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchSystemAdminBranchIds: [branchB] }),
      { id: branchA },
    );
    await expect(requireBranchAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
    expect(next).not.toHaveBeenCalled();
  });

  it('rejects plain member with neither role', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth(), { id: branchA });
    await expect(requireBranchAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
  });

  it('throws when branch param is missing', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'admin' }));
    await expect(requireBranchAdmin()(ctx, next)).rejects.toThrow(UnauthorizedError);
  });

  it('honours a non-default branchIdParam name', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchSystemAdminBranchIds: [branchA] }),
      { branchId: branchA },
    );
    await requireBranchAdmin('branchId')(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  // ── The grants arm ──────────────────────────────────────
  //
  // Every test above drives the LEGACY `branchSystemAdminBranchIds` /
  // `branchDataAdminBranchIds` arrays. None drives the capability arm, which
  // is how that arm stayed scope-less: it read
  // `authHasCapability(auth, 'branch:read') && auth.branchId === branchId`,
  // so a grant over branch B admitted the holder to branch A (their home) and
  // refused them branch B. Both halves below, because the fix inverts both.

  it('allows a grant over the branch in the URL', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({
        branchId: branchA,
        homeBranchId: branchA,
        grants: [
          {
            role: FunctionalRole.BranchDataAdmin,
            scope: { kind: 'branch', id: branchB },
            branchId: branchB,
          },
        ],
      }),
      { id: branchB },
    );
    await requireBranchAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejects a grant held elsewhere, even for the caller own home branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({
        branchId: branchA,
        grants: [
          {
            role: FunctionalRole.BranchDataAdmin,
            scope: { kind: 'branch', id: branchB },
            branchId: branchB,
          },
        ],
      }),
      { id: branchA },
    );
    await expect(requireBranchAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
    expect(next).not.toHaveBeenCalled();
  });

  it('tolerates legacy tokens missing the branch-admin arrays', async () => {
    const next = vi.fn();
    const legacyAuth = {
      memberId: 'x',
      email: 'x@x',
      systemRole: 'admin' as const,
      branchId: branchA,
    } as AuthContext;
    const ctx = makeCtx(legacyAuth, { id: branchA });
    await requireBranchAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });
});

// ── requireBranchSystemAdmin ────────────────────────────────

describe('requireBranchSystemAdmin', () => {
  it('allows system admins', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'admin' }), { id: branchA });
    await requireBranchSystemAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('allows Branch System Admin of the requested branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchSystemAdminBranchIds: [branchA] }),
      { id: branchA },
    );
    await requireBranchSystemAdmin()(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('rejects Branch Data Admin (data admin alone is not enough)', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchDataAdminBranchIds: [branchA] }),
      { id: branchA },
    );
    await expect(requireBranchSystemAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
  });

  it('rejects Branch System Admin of a different branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({ branchSystemAdminBranchIds: [branchB] }),
      { id: branchA },
    );
    await expect(requireBranchSystemAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
  });

  it('rejects plain member', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth(), { id: branchA });
    await expect(requireBranchSystemAdmin()(ctx, next)).rejects.toThrow(ForbiddenError);
  });

  it('throws when branch param is missing', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ systemRole: 'admin' }));
    await expect(requireBranchSystemAdmin()(ctx, next)).rejects.toThrow(UnauthorizedError);
  });
});

// ── requireCapability / requireAnyCapability ────────────────
//
// Neither gate had a test before this. They are the two most-mounted pieces
// of middleware in the app — 35 routes and 8 — and the thing that kept them
// honest was the service behind each one.
//
// The scope argument used to be optional on both, so `requireCapability('x')`
// was a gate that read like a gate and asked "do you hold this anywhere?".
// These cases pin the three answers apart: a named target narrows, ANY_SCOPE
// deliberately does not, and neither one lets a grantless caller through.

describe('requireCapability', () => {
  const grantOver = (branchId: string) => [
    {
      role: FunctionalRole.BranchAdmin,
      scope: { kind: 'branch' as const, id: branchId },
      branchId,
    },
  ];

  /** The scope closure shape every route uses: read the target off the URL. */
  const branchFromParam = (c: Context) => {
    const id = c.req.param('id');
    return id ? ({ kind: 'branch' as const, id }) : null;
  };

  it('admits a grant over the branch the closure names', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ branchId: branchA, grants: grantOver(branchB) }), {
      id: branchB,
    });
    await requireCapability('branch:write', branchFromParam)(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('refuses a grant held elsewhere, including over the caller own branch', async () => {
    // The inversion the sweep exists to remove, at the route boundary this
    // time: holding Chatham does not admit you to Bristol, even when Bristol
    // is where you live.
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ branchId: branchA, grants: grantOver(branchB) }), {
      id: branchA,
    });
    await expect(requireCapability('branch:write', branchFromParam)(ctx, next)).rejects.toThrow(
      ForbiddenError,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('ANY_SCOPE admits a holder of the capability over any branch', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ branchId: branchA, grants: grantOver(branchB) }));
    await requireCapability('branch:write', ANY_SCOPE)(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('ANY_SCOPE is still a gate: a grantless caller is refused', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ branchId: branchA, grants: [] }));
    await expect(requireCapability('branch:write', ANY_SCOPE)(ctx, next)).rejects.toThrow(
      ForbiddenError,
    );
    expect(next).not.toHaveBeenCalled();
  });

  it('a closure returning null degrades to the coarse check, unchanged', async () => {
    // `branchIdFromBody` does exactly this when the body names no branch, and
    // the service behind the route holds the authoritative check. Pinned
    // because it is the one unscoped path left that is not spelled ANY_SCOPE,
    // so a future reader should find it deliberate rather than discover it.
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ branchId: branchA, grants: grantOver(branchB) }), {});
    await requireCapability('branch:write', branchFromParam)(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('refuses a scope-bound token aimed at another entity of the same kind', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({
        branchId: branchA,
        grants: grantOver(branchB),
        scope: { kind: 'branch', id: branchA },
      }),
      { id: branchB },
    );
    await expect(requireCapability('branch:write', branchFromParam)(ctx, next)).rejects.toThrow(
      ForbiddenError,
    );
  });
});

describe('requireAnyCapability', () => {
  it('admits on the second capability when the first is not held', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({
        grants: [
          {
            role: FunctionalRole.FellowshipLeader,
            scope: { kind: 'fellowship', id: 'f-1' },
            branchId: branchA,
          },
        ],
      }),
    );
    await requireAnyCapability(ANY_SCOPE, 'branch:read', 'fellowship:read')(ctx, next);
    expect(next).toHaveBeenCalledOnce();
  });

  it('refuses a caller holding none of them', async () => {
    const next = vi.fn();
    const ctx = makeCtx(makeAuth({ grants: [] }));
    await expect(
      requireAnyCapability(ANY_SCOPE, 'branch:read', 'fellowship:read')(ctx, next),
    ).rejects.toThrow(ForbiddenError);
    expect(next).not.toHaveBeenCalled();
  });

  it('narrows when given a real scope rather than ANY_SCOPE', async () => {
    const next = vi.fn();
    const ctx = makeCtx(
      makeAuth({
        grants: [
          {
            role: FunctionalRole.FellowshipLeader,
            scope: { kind: 'fellowship', id: 'f-1' },
            branchId: branchA,
          },
        ],
      }),
    );
    await expect(
      requireAnyCapability({ kind: 'fellowship', id: 'f-2' }, 'branch:read', 'fellowship:read')(
        ctx,
        next,
      ),
    ).rejects.toThrow(ForbiddenError);
  });
});
