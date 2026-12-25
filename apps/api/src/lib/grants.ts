import { and, eq, gte, isNull, or, sql } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { branchLeadership, memberRoles, roles } from '@kairos/database';
import {
  type AuthContext,
  type Capability,
  type Grant,
  type RoleScope,
  type SystemRole,
  CHURCH_SCOPE,
  FunctionalRole,
  RoleCapabilities,
  matchesCapability,
} from '@kairos/types';

// ── DB role-name → FunctionalRole mapping ──────────────────
//
// Authority-bearing rows in the `roles` table use these display names.
// A role name in `roles` that is absent from this map is skipped: no grant is
// minted and no permission changes. Four such roles (Worship Lead, Youth
// Coordinator, Media Team, Welcome Team) were dropped on 24/12/2026 for exactly
// that reason — granting one read as giving authority and gave none. Nothing
// should be added to `roles` without being added here too, which
// catalogue-invariants.test.ts now enforces against the migrations.

/**
 * Exported so role ASSIGNMENT can ask what scope shape a role takes, rather
 * than assuming 'branch' — see assignRole in members/service.ts.
 */
export const DB_ROLE_NAME_TO_FUNCTIONAL: Record<string, FunctionalRole> = {
  'Branch System Admin': FunctionalRole.BranchAdmin,
  'Branch Data Admin': FunctionalRole.BranchDataAdmin,
  'Safeguarding Lead': FunctionalRole.SafeguardingLead,
  'Safeguarding Head': FunctionalRole.SafeguardingHead,
  'Fellowship Leader': FunctionalRole.FellowshipLeader,
  'Department Lead': FunctionalRole.DepartmentLeader,
  'Department Deputy': FunctionalRole.DepartmentDeputy,
  'New Believers Mentor': FunctionalRole.NewBelieversMentor,
  'New Believers Teacher': FunctionalRole.NewBelieversTeacher,
  'Membership Admin': FunctionalRole.MembershipAdmin,
  'Membership Champion': FunctionalRole.MembershipChampion,
  'Gift Aid Admin': FunctionalRole.GiftAidAdmin,
};

// ── resolveGrants ──────────────────────────────────────────
//
// RBAC Phase 3f: `member_roles` is now the single source of truth. Each row
// carries (member_id, role_id, branch_id, scope_kind, scope_id, is_active)
// — together that's everything needed to mint a Grant. The legacy FK + Admin-
// dept derivations were removed in this phase; service-layer write-through
// (Phase 3c/3d) keeps `member_roles` in sync with fellowships.leaderId etc.
//
// Inactive rows (`is_active = false`) and unknown role names are excluded.
// Result is a flat list of (role, scope, branchId) triples ready for
// `hasCapability` lookup.

export async function resolveGrants(
  db: Database,
  memberId: string,
): Promise<Grant[]> {
  const [rows, pastorOf] = await Promise.all([
    selectRoleGrants(db, memberId),
    selectMainPastorBranchIds(db, memberId),
  ]);

  const out: Grant[] = [];

  // Derived, not stored: whoever currently holds the `Main Pastor` row for a
  // branch gets a BranchPastor grant over it.
  //
  // This is the one place identity feeds authority, and it is deliberate. A
  // Main Pastor and a Minister both carry BranchAdmin, so no role→capability
  // mapping can give the pastor safeguarding sight and withhold it from the
  // minister — only `branch_leadership` knows which of them is which. Keeping
  // it as a synthesised grant means every existing gate, on the API and on
  // both clients, keeps running through the one matcher instead of learning a
  // second mechanism.
  for (const branchId of pastorOf) {
    out.push({
      role: FunctionalRole.BranchPastor,
      scope: { kind: 'branch', id: branchId },
      branchId,
    });
  }

  return out.concat(toGrants(rows));
}

/** The member's current Main Pastor appointments. */
async function selectMainPastorBranchIds(db: Database, memberId: string): Promise<string[]> {
  const rows = await db
    .select({ branchId: branchLeadership.branchId })
    .from(branchLeadership)
    .where(
      and(
        eq(branchLeadership.memberId, memberId),
        eq(branchLeadership.role, 'Main Pastor'),
        eq(branchLeadership.isCurrent, true),
      ),
    );
  return rows.map((r) => r.branchId);
}

/**
 * The grants a member currently holds.
 *
 * `member_roles.end_date` is the expiry an administrator sets when they give
 * someone temporary authority: cover for a holiday, a one-off safeguarding
 * delegation, a trial of a new leader. The column has existed since the table
 * did, with a CHECK constraint keeping it on or after the assigned date, and
 * until now nothing read it. A grant whose end date passed last March still
 * conferred every capability it ever did.
 *
 * That is worse than having no expiry field at all. An administrator who sets
 * one stops thinking about the grant, because the system has told them it is
 * handled. The field created the belief and then did not honour it.
 *
 * Enforced here rather than by a scheduled job, deliberately. A job that
 * flipped `is_active` would leave a window between expiry and the next run in
 * which the grant still worked, and would need somewhere to run and something
 * to watch it. A predicate cannot drift, cannot be late, and cannot fail
 * quietly: every permission question in the system resolves through this one
 * query, so a grant expires at the instant its date passes.
 *
 * NULL means no expiry, which is what nearly every grant carries.
 */
function selectRoleGrants(db: Database, memberId: string) {
  return db
    .select({
      roleName: roles.roleName,
      branchId: memberRoles.branchId,
      scopeKind: memberRoles.scopeKind,
      scopeId: memberRoles.scopeId,
    })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .where(
      and(
        eq(memberRoles.memberId, memberId),
        eq(memberRoles.isActive, true),
        eq(roles.isActive, true),
        // Compared in the database rather than against a JS clock, so the
        // boundary is the database's own date and there is no timezone skew
        // between a Worker and the rows it reads.
        or(isNull(memberRoles.endDate), gte(memberRoles.endDate, sql`CURRENT_DATE`)),
      ),
    );
}

type RoleGrantRow = Awaited<ReturnType<typeof selectRoleGrants>>[number];

/**
 * `member_roles.scope_kind` as a `RoleScope['kind']`, or `null` if the stored
 * string is not one.
 *
 * The column is a `varchar(20)` and `packages/database` deliberately depends
 * on nothing, so Drizzle hands back a bare `string` and every reader has to
 * narrow it. This is the one place that does. `null` rather than a throw,
 * because both callers have a sane answer for an unrecognised value and
 * neither should 500 over one bad row.
 */
export function asRoleScopeKind(value: string): RoleScope['kind'] | null {
  return value === 'branch' || value === 'fellowship' || value === 'department' || value === 'church'
    ? value
    : null;
}

function toGrants(rows: RoleGrantRow[]): Grant[] {
  const out: Grant[] = [];
  for (const row of rows) {
    const fnRole = DB_ROLE_NAME_TO_FUNCTIONAL[row.roleName];
    if (!fnRole) continue;
    // An unrecognised scope kind is dropped, not guessed at: a grant whose
    // scope we cannot read is a grant we must not honour.
    const scopeKind = asRoleScopeKind(row.scopeKind);
    if (!scopeKind) continue;
    // A church grant's stored scope_id is the nil-UUID sentinel and its
    // branch_id is only the grantee's home branch (a query handle, not the
    // grant's reach). Normalising to CHURCH_SCOPE_ID here means a row that
    // somehow carries a real uuid still resolves to the one church scope
    // rather than a grant that matches nothing.
    const scope: RoleScope =
      scopeKind === 'church' ? CHURCH_SCOPE : { kind: scopeKind, id: row.scopeId };
    out.push({
      role: fnRole,
      scope,
      branchId: row.branchId,
    });
  }
  return out;
}

// ── hasCapability ──────────────────────────────────────────
//
// The API's name for `matchesCapability` from @kairos/types, which is where
// the matcher itself lives — beside the role/capability catalog it reads, so
// that this server and both clients gate on ONE implementation and a surface
// a client offers is exactly a surface this server will allow. The rules are
// documented there; this stays as the API-side name because it is called
// everywhere and the indirection is free.
//
// RBAC Phase 4c: the `'pastor'` shim is gone. Pastor is now a display-only
// honorific (members.honorific column), not a permission. A "Pastor" who
// holds no grants gets no admin access — see Phase 4a's migration for the
// systemRole collapse that drove this.

export function hasCapability(
  grants: readonly Grant[],
  systemRole: SystemRole,
  cap: Capability,
  scope?: RoleScope & { branchId?: string },
): boolean {
  return matchesCapability(grants, systemRole, cap, scope);
}

// RBAC Phase 3f: thin wrapper that reads `auth.grants` and delegates to
// `hasCapability`. The Phase 2 legacy-array fallback was removed in this
// phase — Phase 3e backfilled BSA/BDA into `member_roles`, so grants are
// now the authoritative signal.
/**
 * The opt-out for a capability question that genuinely has no target.
 *
 * Passing this is the same check as passing no scope at all: true when the
 * caller holds `cap` over anything. The difference is that it is now written
 * down. `authHasCapability(auth, 'branch:read')` and
 * `authHasCapability(auth, 'branch:read', ANY_SCOPE)` behaved identically, but
 * only the second one tells a reader that nobody forgot the target.
 *
 * That distinction is the whole point. 46 call sites in this app asked the
 * unscoped question and then narrowed to `auth.branchId`, which reads as
 * "branch admins see their branch" and means "anyone who administers any
 * branch sees their OWN home branch" — one they may hold no grant over. It was
 * measured: a Branch Data Admin granted over Freetown, home branch London
 * Central, read London Central's souls and could not read Freetown's. Every
 * one of those sites was green in a test suite that never passed a scope.
 *
 * An ESLint rule could have caught the shape. A required argument means it
 * cannot be written, which is a different kind of guarantee, and it costs six
 * lines instead of a dependency this repo does not have.
 *
 * Three questions are legitimately unscoped, and they are the only ones that
 * should carry this:
 *
 *   1. A coarse route pre-gate, where the scoped check needs a row the router
 *      has not read yet, and the service does it: `POST /members/:id/approve`.
 *   2. A tier question: "are you any kind of group leader", asked beside an
 *      identity check on the entity itself.
 *   3. An export or aggregate read whose rows are then filtered to exactly
 *      what the caller could already see.
 *
 * Anything else that reaches for this is asking the wrong question. If the
 * target is known, pass it. If the answer is a set, call
 * `branchIdsWithCapability` or `branchIdsVisibleFor`.
 */
export const ANY_SCOPE = 'any-scope:deliberately-unscoped' as const;

/**
 * Either a real target, or the named opt-out above. There is no third option
 * and, deliberately, no `undefined`.
 */
export type CapabilityScope = (RoleScope & { branchId?: string }) | typeof ANY_SCOPE;

export function authHasCapability(
  auth: AuthContext & { grants?: readonly Grant[] },
  cap: Capability,
  scope: CapabilityScope,
): boolean {
  return hasCapability(
    auth.grants ?? [],
    auth.systemRole,
    cap,
    scope === ANY_SCOPE ? undefined : scope,
  );
}

/**
 * Variadic OR over capabilities: true if the caller holds ANY of them over
 * `scope`. Used by service-level checks that accept "branch-tier OR
 * fellowship-tier OR department-tier" leadership.
 *
 * The scope comes before the capabilities because the capabilities are
 * variadic, and it is required for the same reason it is required on
 * `authHasCapability`. The "Any" in the name was the hazard: it means any
 * CAPABILITY, and every caller read it as covering the scope too. Each one
 * now says `ANY_SCOPE` or names its target.
 */
export function authHasAnyCapability(
  auth: AuthContext,
  scope: CapabilityScope,
  ...caps: Capability[]
): boolean {
  for (const cap of caps) {
    if (authHasCapability(auth, cap, scope)) return true;
  }
  return false;
}

/**
 * The branches a caller can exercise `cap` over, or `'all'`.
 *
 * This is the companion to `authHasCapability`, for the case where the answer
 * is not "may I touch this one thing?" but "which things may I touch?" — a
 * list filter, rather than a gate on a named target.
 *
 * It exists because the scope-less call is a trap, and one the codebase fell
 * into repeatedly. `authHasCapability(auth, 'branch:read')` with no scope is
 * true when the caller holds the capability over ANY branch, so code of the
 * shape
 *
 *     if (authHasCapability(auth, 'branch:read')) {
 *       // ... filter by auth.branchId
 *     }
 *
 * reads like "branch admins see their branch" and means "anyone who
 * administers any branch sees their OWN home branch" — a branch they may hold
 * no grant for at all. It was measured: a Branch Data Admin granted over
 * Freetown, whose home branch is London Central, read London Central's souls
 * and could not read Freetown's.
 *
 * Where the target is known, pass it: `authHasCapability(auth, cap, { kind:
 * 'branch', id })`. Where the query has to produce the set, call this and
 * filter on what comes back.
 *
 * `'all'` for a platform admin and for a church-scope grant, since the church
 * contains every branch. An empty array means the caller holds `cap` on no
 * branch at all, and the caller should narrow to whatever its lowest tier is
 * rather than treating the emptiness as "no restriction".
 */
/**
 * The branches a read may cover on a surface an ordinary member also browses:
 * every branch the caller holds `cap` over, PLUS their own.
 *
 * `branchIdsWithCapability` is the right answer for an administrative read —
 * a souls pipeline, a safeguarding queue — where holding no grant means
 * seeing nothing, so narrowing to the granted set takes nothing away.
 *
 * It is the wrong answer for a list that a member with NO grants already sees
 * their own branch's rows in: the fellowship and department directories, which
 * people browse to find somewhere to join. Narrowing a Branch Data Admin for
 * Chatham to Chatham alone would take away the fellowships at Bristol that
 * they could see the day before they were given the grant. A grant widens
 * what you can reach; it never relocates you.
 *
 * Which of the two a call site wants is decided by one question: does a
 * caller with no grants at all already see rows here? If yes, use this. If
 * no, use `branchIdsWithCapability`.
 *
 * "Their own" is BOTH branches for someone on a visit: the one they are at
 * and the one they belong to. Ruled 13/12/2026, and the reasoning is on
 * `AuthContext.homeBranchId`. In short, a grant-holder never lost their home
 * branch by standing somewhere else, because a grant names its branch, so
 * only the ungranted member was being relocated. That asymmetry was the bug.
 */
export function branchIdsVisibleFor(
  auth: AuthContext & { grants?: readonly Grant[] },
  cap: Capability,
): string[] | 'all' {
  const granted = branchIdsWithCapability(auth, cap);
  if (granted === 'all') return 'all';
  // A Set, because the three sources overlap for nearly everybody: a member
  // who is not visiting has the same id in `branchId` and `homeBranchId`, and
  // a grant over your own branch is common.
  return [...new Set([...granted, auth.branchId, auth.homeBranchId])];
}

/**
 * The ONE branch a directory read may target, for a caller who may not browse
 * every branch.
 *
 * `branchIdsVisibleFor` answers "which branches may I see?" and a directory
 * used to bind that whole set at once, which pooled a Branch Data Admin's
 * home branch and granted branch into a single unlabelled list. That was the
 * leak: ask for no branch and get two, with nothing on screen saying so.
 *
 * Browsing every branch at once is a global-admin scope (ruled 13/12/2026).
 * Everyone else reads one branch at a time, and they choose which:
 *
 * | Caller | `requested` | Result |
 * |---|---|---|
 * | global admin | a branch | that branch |
 * | global admin | none | `'all'`, every branch |
 * | holds the cap over Chatham, home Bristol | none | Bristol, their own |
 * | the same | Chatham | Chatham, the grant doing its job |
 * | the same | Freetown | `null`, so the caller 403s |
 * | no grants, home Bristol | none | Bristol |
 *
 * `null` rather than a throw, so each module keeps its own message.
 *
 * The absent case can never be `null`, because `branchIdsVisibleFor` always
 * includes `auth.branchId`. Only a named branch can be refused, which is why
 * refusing is safe here: both clients build their branch picker from
 * `GET /api/branches`, the same set, so nothing they offer is refused.
 */
export function directoryBranch(
  auth: AuthContext & { grants?: readonly Grant[] },
  cap: Capability,
  requested?: string,
): string | 'all' | null {
  const selectable = branchIdsVisibleFor(auth, cap);
  if (selectable === 'all') return requested ?? 'all';
  const target = requested ?? auth.branchId;
  return selectable.includes(target) ? target : null;
}

/** Whether a branch grant reaches anywhere at all, for `cap`. */
export function holdsBranchGrant(
  auth: AuthContext & { grants?: readonly Grant[] },
  cap: Capability,
): boolean {
  const granted = branchIdsWithCapability(auth, cap);
  return granted === 'all' || granted.length > 0;
}

export function branchIdsWithCapability(
  auth: AuthContext & { grants?: readonly Grant[] },
  cap: Capability,
): string[] | 'all' {
  if (auth.systemRole === 'admin') return 'all';

  const ids = new Set<string>();
  for (const g of auth.grants ?? []) {
    const caps: readonly Capability[] = RoleCapabilities[g.role] ?? [];
    if (!caps.includes(cap)) continue;
    if (g.scope.kind === 'church') return 'all';
    if (g.scope.kind === 'branch') ids.add(g.scope.id);
    // A fellowship/department grant carrying a branch capability would reach
    // its parent branch; none does today, but handle it rather than drop it.
    else if (g.branchId) ids.add(g.branchId);
  }
  return [...ids];
}
