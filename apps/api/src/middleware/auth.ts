import type { Context, Next } from 'hono';
import { patchLoggerContext } from '@kairos/utils';
import { jwtVerify } from 'jose';
import type { AuthContext, Capability, RoleScope } from '@kairos/types';
// 401 says "I do not know who you are"; 403 says "I know, and no". Every
// capability rejection below is the second — the caller authenticated fine and
// simply lacks the grant. They all used to throw 401, which matters because
// the api-client refreshes the token on 401 and logs out on a terminal auth
// failure: failing a permission check could bounce someone to /login instead
// of telling them they have no access. apps/api/CLAUDE.md already documented
// these as 403.
import { UnauthorizedError, ForbiddenError } from '@kairos/utils';
import { db } from '../db';
import { resolveGrants, authHasCapability, ANY_SCOPE } from '../lib/grants';
import type { CapabilityScope } from '../lib/grants';
import { getAuthSecrets } from '../lib/auth-secrets';
import { MFA_TOKEN_KIND } from '../lib/token-kinds';

declare module 'hono' {
  interface ContextVariableMap {
    auth: AuthContext;
  }
}

export async function authMiddleware(c: Context, next: Next) {
  const header = c.req.header('Authorization');
  if (!header?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Missing or invalid Authorization header');
  }

  const token = header.slice(7);
  const { accessSecret } = getAuthSecrets(c);
  const key = new TextEncoder().encode(accessSecret);
  let payload: unknown;
  try {
    const result = await jwtVerify(token, key);
    payload = result.payload;
  } catch {
    throw new UnauthorizedError('Invalid or expired token');
  }

  // Reject the short-lived role-selection session token here. Without this
  // guard a holder of a pending-role sessionToken could call protected
  // endpoints with no activeRole / scope and bypass the picker entirely.
  if (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as Record<string, unknown>)['kind'] === 'role-selection'
  ) {
    throw new UnauthorizedError('Session token cannot be used as an access token');
  }

  // Same guard, for the token issued between a correct password and a correct
  // second-factor code. It is signed with the SAME secret as a real access
  // token, so `jwtVerify` above is perfectly happy with it — this is the only
  // thing standing between "knows the password" and "is signed in". Without
  // it the entire MFA requirement is a screen the client could skip.
  //
  // The MFA router does not mount this middleware; it verifies the pre-MFA
  // token itself, which is why these routes still work while every other
  // `/api/*` route refuses the token.
  if (
    typeof payload === 'object' &&
    payload !== null &&
    (payload as Record<string, unknown>)['kind'] === MFA_TOKEN_KIND
  ) {
    throw new UnauthorizedError('Finish signing in before using this token');
  }

  // Phase 5 hardening: normalise legacy tokens so AuthContext consumers can
  // treat branchSystemAdminBranchIds/branchDataAdminBranchIds as always-present
  // arrays. Old tokens (issued before the branch-admin RBAC build) lack these
  // fields entirely; default both to [] so the consumers don't need `?? []`.
  const auth = payload as Partial<AuthContext> & AuthContext;
  auth.branchSystemAdminBranchIds = auth.branchSystemAdminBranchIds ?? [];
  auth.branchDataAdminBranchIds = auth.branchDataAdminBranchIds ?? [];

  // Same treatment for the home branch, added when a visiting member stopped
  // losing sight of their own branch. A token minted before it carries only
  // the ACTIVE branch, and for everyone not mid-visit the two are the same
  // value, so this fallback is exact rather than approximate. Someone who was
  // visiting when their token was minted keeps the old behaviour, seeing only
  // where they stand, until the token refreshes.
  auth.homeBranchId = auth.homeBranchId ?? auth.branchId;

  // RBAC Phase 1: resolve functional role grants from member_roles + leadership
  // FKs on every request. JWT itself stays minimal — grants change without
  // re-issuing tokens (e.g. an admin grants a role mid-session, the user sees
  // it on next call). Older tokens with no grants field still work — we just
  // populate it freshly.
  auth.grants = await resolveGrants(db, auth.memberId);

  c.set('auth', auth);

  // Patch the logger's request-scoped context with caller dimensions so every
  // subsequent log line carries them. Modules add fellowshipId / departmentId
  // via patchLoggerContext when they're resolved further down the chain.
  patchLoggerContext({
    memberId: auth.memberId,
    activeRole: auth.activeRole ?? auth.systemRole,
    branchId: auth.branchId,
  });

  await next();
}

export function requireRole(...roles: string[]) {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth');
    if (!roles.includes(auth.systemRole)) {
      throw new ForbiddenError('Insufficient permissions');
    }
    await next();
  };
}

/**
 * Allow access for system admins, pastors of THIS branch, OR any branch
 * admin (Branch System Admin or Branch Data Admin) of the branch identified
 * by `branchIdParam`. Used to gate branch-scoped operational writes
 * (members, fellowships, departments, attendance) so anyone with branch-tier
 * authority can manage their own branch.
 */
export function requireBranchAdmin(branchIdParam = 'id') {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth');
    const branchId = c.req.param(branchIdParam);
    if (!branchId) throw new UnauthorizedError('Branch ID required');
    // Phase 4: scope-bound branch sessions are narrowed at the gate. A token
    // with scope=branch:X must be acting on branch X — any other branch in
    // the URL is refused before we even check membership.
    if (auth.scope?.kind === 'branch' && auth.scope.id !== branchId) {
      throw new ForbiddenError('Insufficient permissions');
    }
    const ok =
      auth.systemRole === 'admin' ||
      // Was scope-less AND coupled to the caller's home branch, which is the
      // inversion this sweep removes: a grant over Chatham admitted the
      // holder to BRISTOL (their home) and refused them Chatham. Scoped to
      // the branch in the URL, which is the branch being acted on.
      authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId }) ||
      auth.branchSystemAdminBranchIds.includes(branchId) ||
      auth.branchDataAdminBranchIds.includes(branchId);
    if (!ok) throw new ForbiddenError('Insufficient permissions');
    await next();
  };
}

/**
 * Allow access for system admins OR Branch System Admin of the branch
 * identified by `branchIdParam`. Used to gate branch-tier role management
 * and pastoral leadership appointments — Data Admin alone is not enough.
 */
export function requireBranchSystemAdmin(branchIdParam = 'id') {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth');
    const branchId = c.req.param(branchIdParam);
    if (!branchId) throw new UnauthorizedError('Branch ID required');
    // Phase 4: scope-bound branch sessions can only act on their scoped branch.
    if (auth.scope?.kind === 'branch' && auth.scope.id !== branchId) {
      throw new ForbiddenError('Insufficient permissions');
    }
    const ok = auth.systemRole === 'admin' || auth.branchSystemAdminBranchIds.includes(branchId);
    if (!ok) throw new ForbiddenError('Insufficient permissions');
    await next();
  };
}

/**
 * RBAC Phase 2: capability-based gate middleware.
 *
 * `cap` is the required capability (e.g. `'branch:rbac'`). `scope` is either a
 * closure extracting the entity this request targets, usually out of the URL
 * or the validated body, or `ANY_SCOPE` for a gate that deliberately has no
 * target.
 *
 * It is required. It used to be optional, and an omitted scope passed as long
 * as ANY grant carried `cap`, so a bare `requireCapability('branch:write')` on
 * `DELETE /fellowships/:id` read as a gate and admitted anyone who could write
 * to any branch in the church. Most of those routes were saved only by the
 * service's own check behind them, which is exactly the kind of safety nobody
 * should be relying on by accident. Naming `ANY_SCOPE` makes the coarse gates
 * deliberate and the rest impossible to write by mistake.
 *
 * A closure returning `null` still degrades to the coarse check, unchanged:
 * `branchIdFromBody` does this when the body names no branch, and the service
 * behind it holds the authoritative check. That path is a pre-gate, same as
 * `ANY_SCOPE`, and is left alone here rather than turned into a 403 — a body
 * with no branch is a shape question, not an authority one.
 *
 * Scope narrowing: a scope-bound token (`auth.scope`) is refused if the
 * URL targets a different entity of the same scope kind — same shape as
 * the legacy `requireBranchAdmin`/`requireBranchSystemAdmin` checks.
 */
export function requireCapability(
  cap: Capability,
  scope:
    | ((c: Context) => (RoleScope & { branchId?: string }) | null)
    | typeof ANY_SCOPE,
) {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth');
    const target = scope === ANY_SCOPE ? null : (scope(c) ?? null);
    if (
      target &&
      auth.scope &&
      auth.scope.kind === target.kind &&
      auth.scope.id !== target.id
    ) {
      throw new ForbiddenError('Insufficient permissions');
    }
    if (!authHasCapability(auth, cap, target ?? ANY_SCOPE)) {
      throw new ForbiddenError('Insufficient permissions');
    }
    await next();
  };
}

/**
 * Scope closure for a route whose request body names the target branch.
 *
 * `requireCapability('branch:write', branchIdFromBody)` turns the coarse
 * "do you administer any branch?" gate into "do you administer THIS one?" at
 * the route boundary. `zValidator('json', ...)` must be mounted BEFORE the
 * gate, or the validated body is not there yet.
 *
 * The cast is unavoidable: a scope closure receives Hono's plain `Context`,
 * which carries no validation targets on its type, so `c.req.valid('json')`
 * is typed `never` there.
 *
 * Returns null when the body names no branch, which degrades to the coarse
 * check rather than throwing a 500 — the service's own scoped check is
 * authoritative, and every route using this has one.
 */
export function branchIdFromBody(c: Context): (RoleScope & { branchId?: string }) | null {
  const body = (c.req as unknown as { valid: (t: 'json') => unknown }).valid('json');
  const branchId = (body as { branchId?: unknown } | null | undefined)?.branchId;
  return typeof branchId === 'string' ? { kind: 'branch', id: branchId } : null;
}

/**
 * The same thing for a validated query string, which a GET has instead of a
 * body. Same cast and the same reason for it: a scope closure sees Hono's
 * plain `Context` and `c.req.valid('query')` is typed `never` there.
 *
 * `zValidator('query', ...)` must be mounted BEFORE the gate.
 *
 * Needed because a branch-scoped READ whose branch arrives as `?branchId=` had
 * no helper and every such route either took the branch from the URL path or
 * fell back to the coarse "do you administer any branch?" check.
 */
export function branchIdFromQuery(c: Context): (RoleScope & { branchId?: string }) | null {
  const query = (c.req as unknown as { valid: (t: 'query') => unknown }).valid('query');
  const branchId = (query as { branchId?: unknown } | null | undefined)?.branchId;
  return typeof branchId === 'string' ? { kind: 'branch', id: branchId } : null;
}

/**
 * Service-level helper re-export. The implementation lives in
 * `lib/grants.ts` so service files can use it without dragging in `../db`
 * (this module imports the db singleton, which throws at module-load time
 * when DATABASE_URL is unset — bad for unit tests).
 */
export { authHasAnyCapability, ANY_SCOPE } from '../lib/grants';

/**
 * Wide-gate variant of requireCapability: passes if the caller holds ANY of
 * the listed capabilities over `scope`. Used for aggregate read endpoints
 * (e.g. attendance reports) where the URL doesn't name a specific entity and
 * the service layer scopes the result set by what the caller's grants allow —
 * those pass `ANY_SCOPE`, which is what every call site does today.
 *
 * `scope` leads because the capabilities are variadic. It takes a scope rather
 * than a closure: a route that knows its target wants `requireCapability`,
 * which can read the request.
 */
export function requireAnyCapability(scope: CapabilityScope, ...caps: Capability[]) {
  return async (c: Context, next: Next) => {
    const auth = c.get('auth');
    for (const cap of caps) {
      if (authHasCapability(auth, cap, scope)) {
        await next();
        return;
      }
    }
    throw new ForbiddenError('Insufficient permissions');
  };
}

export function getAuth(c: Context): AuthContext {
  return c.get('auth');
}
