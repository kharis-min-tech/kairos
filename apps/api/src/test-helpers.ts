import { SignJWT } from 'jose';
import { CHURCH_SCOPE, FunctionalRole } from '@kairos/types';
import type { AuthContext, Grant } from '@kairos/types';

const JWT_SECRET = 'dev-secret-change-me';

/** Sign a JWT for use in functional tests */
export async function signTestToken(overrides: Partial<AuthContext> = {}): Promise<string> {
  const payload: AuthContext = {
    memberId: '550e8400-e29b-41d4-a716-446655440000',
    email: 'admin@kairos.local',
    systemRole: 'admin',
    activeRole: 'admin',
    branchId: '660e8400-e29b-41d4-a716-446655440000',
    homeBranchId: '660e8400-e29b-41d4-a716-446655440000',
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    ...overrides,
  } as AuthContext;
  const key = new TextEncoder().encode(JWT_SECRET);
  return new SignJWT(payload as unknown as Record<string, unknown>)
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('15m')
    .sign(key);
}

/** Create a chainable mock that resolves with the given data */
export function createChainable(data: unknown) {
  const chain: Record<string, unknown> = {};
  const methods = ['select', 'from', 'where', 'limit', 'offset', 'orderBy', 'innerJoin', 'leftJoin', 'set', 'values', 'returning', 'groupBy'];
  for (const m of methods) {
    chain[m] = () => chain;
  }
  chain.then = (resolve: (v: unknown) => unknown) => resolve(data);
  return chain;
}

/** Pre-built test IDs */
export const TEST_IDS = {
  adminId: '550e8400-e29b-41d4-a716-446655440000',
  pastorId: '550e8400-e29b-41d4-a716-446655440001',
  memberId: '550e8400-e29b-41d4-a716-446655440002',
  branchId: '660e8400-e29b-41d4-a716-446655440000',
  branch2Id: '660e8400-e29b-41d4-a716-446655440001',
  regionId: '770e8400-e29b-41d4-a716-446655440000',
  fellowshipId: '880e8400-e29b-41d4-a716-446655440000',
  roleId: '990e8400-e29b-41d4-a716-446655440000',
  leadershipId: 'aa0e8400-e29b-41d4-a716-446655440000',
};

// ── RBAC grant fixtures ────────────────────────────────────
//
// `authHasCapability(auth, cap)` called with two arguments is true when the
// caller holds `cap` over ANY branch. Dozens of service guards read like
// "branch admins see their branch" and meant "anyone who administers any
// branch sees their OWN home branch" — a branch they may hold no grant for.
// It was measured: a Branch Data Admin granted over Freetown, home branch
// London Central, read London Central's souls and could not read Freetown's.
//
// Proving a guard is scoped needs a caller whose HOME branch and GRANTED
// branch are different places, and usually a THIRD branch held by nobody —
// without the third, an `enforceBranchScope` test is green before and after
// the fix, because home and granted both pass either way.
//
// The builders are shared; the branch ids are NOT. Each suite names its own
// home/granted/foreign trio, because a shared id invites a test to assert
// against the fixture's idea of a branch rather than its own.

/**
 * A branch-scoped grant.
 *
 * `grant.branchId` is derived from the scope id rather than taken as a second
 * argument, deliberately: a grant whose `scope.id` and `branchId` disagree is
 * exactly the shape this fixture exists to make impossible to write by
 * accident. For a fellowship or department grant, where the parent branch is
 * genuinely a separate fact, use `groupGrant`.
 */
export function branchGrant(
  branchId: string,
  role: FunctionalRole = FunctionalRole.BranchDataAdmin,
): Grant {
  return { role, scope: { kind: 'branch', id: branchId }, branchId };
}

/** Branch Data Admin over one branch — the role the measured leak was found on. */
export function bdaOver(branchId: string): Grant {
  return branchGrant(branchId, FunctionalRole.BranchDataAdmin);
}

/**
 * A fellowship- or department-scoped grant. Here `branchId` is the parent
 * branch and is a separate fact from the scope id, which is why it is a
 * separate argument.
 */
export function groupGrant(
  kind: 'fellowship' | 'department',
  id: string,
  branchId: string,
  role: FunctionalRole = kind === 'fellowship'
    ? FunctionalRole.FellowshipLeader
    : FunctionalRole.DepartmentLeader,
): Grant {
  return { role, scope: { kind, id }, branchId };
}

/**
 * A church-scoped grant. `branchId` is the grantee's home branch, a query
 * handle only — the grant's reach is the whole church.
 */
export function churchGrant(role: FunctionalRole, homeBranchId: string): Grant {
  return { role, scope: CHURCH_SCOPE, branchId: homeBranchId };
}

/** An ordinary member auth context with no grants, for overriding. */
export function testAuth(
  overrides: Partial<AuthContext> & { grants?: readonly Grant[] } = {},
): AuthContext & { grants: readonly Grant[] } {
  // Not visiting, unless a test says so. `homeBranchId` tracks `branchId`
  // rather than the default id, so `testAuth({ branchId: X })` still reads as
  // "a member who lives at X and is standing there" and widens nothing.
  // A visitor is written out in full: both ids, deliberately different.
  const branchId = overrides.branchId ?? TEST_IDS.branchId;
  return {
    memberId: TEST_IDS.memberId,
    email: 'member@kairos.local',
    systemRole: 'member',
    activeRole: 'member',
    branchId,
    homeBranchId: branchId,
    branchSystemAdminBranchIds: [],
    branchDataAdminBranchIds: [],
    grants: [],
    ...overrides,
  } as AuthContext & { grants: readonly Grant[] };
}

/**
 * The caller the sweep exists for: home branch in one place, grant over
 * another. Everything they reach should belong to `granted`, and nothing to
 * `home`.
 *
 * `alsoHolding` is for the dual-grant cases — a department lead in `home` who
 * also holds Branch Data Admin over `granted`, say, where the two tiers
 * answer differently and a single-grant test cannot tell the guards apart.
 */
export function grantedElsewhere({
  home,
  granted,
  alsoHolding = [],
}: {
  home: string;
  granted: string;
  alsoHolding?: readonly Grant[];
}): AuthContext & { grants: readonly Grant[] } {
  return testAuth({ branchId: home, grants: [bdaOver(granted), ...alsoHolding] });
}

/**
 * The branch ids (and any other bound parameters) a Drizzle condition carries.
 *
 * Lifted here from outreach/souls-service.test.ts, where it was written for
 * the measured souls leak. The mocked Drizzle doubles never build real SQL, so
 * the condition object is the only artefact a scope test has to look at — and
 * asserting on generated SQL would couple every test to Drizzle's formatting
 * and break on any harmless rewrite. The branch ids a query BINDS are what
 * matter, and they are the whole bug.
 *
 * Use it with both halves of the assertion. `toContain(GRANTED)` alone passes
 * on code that binds every branch in the church; it is `not.toContain(HOME)`
 * that catches the leak.
 */
/**
 * BLIND SPOT, worth knowing before you assert on the result: a value
 * interpolated into a raw ``sql`...${v}...` `` template does not come out
 * here, and neither does an `ilike` pattern. Both appear in the condition
 * tree in a shape this walk skips, so `expect(boundValues(c)).toContain(v)`
 * on one of those is vacuously false and reads as a product bug.
 *
 * Comparison operators built by Drizzle (`eq`, `inArray`, `gte`, ...) do come
 * out. For the other two, assert on the condition's shape, or on the fact
 * that both queries were handed the identical condition object.
 */
/**
 * The literal SQL fragments of a condition, in order. Use it to assert on the
 * shape of a condition whose values `boundValues` cannot see: a
 * day-truncated comparison shows up here as `DATE(`.
 *
 * The condition tree holds table references that cycle, so it cannot be
 * JSON-stringified; this walks the chunks instead.
 */
export function sqlChunks(node: unknown, out: string[] = []): string[] {
  if (node === null || typeof node !== 'object') return out;
  if (Array.isArray(node)) {
    for (const n of node) sqlChunks(n, out);
    return out;
  }
  const o = node as Record<string, unknown>;
  if (Array.isArray(o['value']) && o['value'].every((v) => typeof v === 'string')) {
    out.push(...(o['value'] as string[]));
  }
  if (Array.isArray(o['queryChunks'])) sqlChunks(o['queryChunks'], out);
  return out;
}

/**
 * Every column a condition tree mentions, by its database name.
 *
 * The companion to `boundValues`, for the case that one cannot see.
 * `boundValues` collects the values a query BINDS, which covers `eq`, `inArray`
 * and the rest, and it is blind to a predicate carrying no parameter at all:
 * `sql`NOT EXISTS (...)``, `sql`COALESCE(TRIM(col), '') <> ''``, an `isNull`.
 * Those bind nothing, so a test written with `boundValues` alone passes just as
 * happily when the whole predicate is deleted.
 *
 * Drizzle's doubles never build real SQL, so the condition object is the only
 * artefact there is. A column appears in the tree as an object carrying both a
 * `name` and a `table`, which is what this looks for.
 */
/**
 * The literal SQL fragments a condition tree is built from, lowercased.
 *
 * `referencedColumns` answers which columns a WHERE touches and `boundValues`
 * answers what it compares them to, but neither can tell `IS NOT NULL` from
 * `=`, and sometimes the operator is the thing under test. Drizzle keeps those
 * fragments as plain strings among the query chunks, so this collects them.
 *
 * Do not reach for it when a column or a bound value would do: the fragments
 * are Drizzle's internal spelling and a version bump can reword them.
 */
export function sqlFragments(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined) return out;
  if (typeof node === 'string') {
    if (node.trim()) out.push(node.toLowerCase());
    return out;
  }
  if (Array.isArray(node)) {
    for (const n of node) sqlFragments(n, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const o = node as Record<string, unknown>;
  if (typeof o['value'] === 'string') out.push(o['value'].toLowerCase());
  if (Array.isArray(o['queryChunks'])) sqlFragments(o['queryChunks'], out);
  if (Array.isArray(o['value'])) sqlFragments(o['value'], out);
  return out;
}

export function referencedColumns(node: unknown, out: string[] = []): string[] {
  if (node === null || node === undefined) return out;
  if (Array.isArray(node)) {
    for (const n of node) referencedColumns(n, out);
    return out;
  }
  if (typeof node !== 'object') return out;
  const o = node as Record<string, unknown>;
  if (typeof o['name'] === 'string' && 'table' in o) out.push(o['name']);
  if (Array.isArray(o['queryChunks'])) referencedColumns(o['queryChunks'], out);
  if (Array.isArray(o['value'])) referencedColumns(o['value'], out);
  return out;
}

export function boundValues(node: unknown, out: unknown[] = []): unknown[] {
  if (node === null || node === undefined) return out;
  if (Array.isArray(node)) {
    for (const n of node) boundValues(n, out);
    return out;
  }
  if (typeof node === 'object') {
    const o = node as Record<string, unknown>;
    if ('value' in o && !('queryChunks' in o)) out.push(o['value']);
    if (Array.isArray(o['queryChunks'])) boundValues(o['queryChunks'], out);
    if (Array.isArray(o['value'])) boundValues(o['value'], out);
    return out;
  }
  return out;
}
