import { eq, and, or, ilike, inArray, count, sql, exists, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '@kairos/database';
import { members, memberRoles, memberGuardians, roles, branches, fellowshipMembers, memberHealthRecords, newBelieverEnrollments, departmentMembers } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import type { SwitchActiveBranchResponse, MemberHealthRecord, MemberGuardianLink } from '@kairos/types';
import { isMinorMember, MINOR_AGE_THRESHOLD, CHURCH_SCOPE_ID, RoleScopeKind } from '@kairos/types';
import type { Grant, RoleScope } from '@kairos/types';
import { getActiveBranchId, generateTokenPair, revokeSessions } from '../auth/service';
import type { AuthSecrets } from '../lib/auth-secrets';
import { enforceScopeAllows } from '../lib/scope';
import { memberIdsInGroupsLedBy } from '../lib/leader-scope';
import {
  asRoleScopeKind,
  authHasCapability,
  branchIdsWithCapability,
  DB_ROLE_NAME_TO_FUNCTIONAL,
} from '../lib/grants';
import { dispatchNotification } from '../notifications/service';
import { resolveBranchAuthority } from '../notifications/recipients';
import { recordAuditEvent, type RequestContext } from '../audit/service';
import { deleteStoredImage, type CfImagesConfig } from '../media/service';
import { linkGuardians } from '../lib/member-shell';
import { disableMfa, hasConfirmedFactor } from '../auth/mfa';
import { NotificationEventType, AuditAction, AuditOutcome } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  ValidationError,
  sendAccountApprovedEmail,
  sendAccountRejectedEmail,
  hashPassword,
  randomTokenHex,
  logger,
  paginatedResponse,
} from '@kairos/utils';
import { importMemberRowSchema } from './schemas';

/**
 * The riskiest guard in the RBAC sweep, because its old signature could not
 * express the right answer: it took no branch, and the comment claimed
 * "branch-tier admins can read members in branches they admin" while the
 * scope-less check actually read "anyone who administers ANY branch can read
 * ANY member in the church".
 *
 * Now async, and it loads the one fact it needs. The alternative — deferring
 * the call until after each caller's own load — was rejected because the two
 * callers load different things (`updateMember` loads a wide row,
 * `getMemberRoles` loads no member at all), so the guard would have run
 * before the load in one place and after it in the other, and a reader could
 * no longer tell at a glance whether a function was guarded.
 *
 * The cost is one extra SELECT on an admin-edit path, and only when the
 * caller is neither the subject nor a platform admin. Self-access is checked
 * first precisely so the common case never touches the database.
 *
 * Error ordering: a member id that does not exist now answers 404 from in
 * here. `updateMember` already answered 404 for one, so it is unchanged;
 * `getMemberRoles` used to answer an empty list, which was a lie about a
 * member that does not exist. Both are pinned by tests.
 */
async function enforceMemberAccess(db: Database, auth: AuthContext, memberId: string) {
  if (auth.systemRole === 'admin') return;
  if (auth.memberId === memberId) return;

  const readable = branchIdsWithCapability(auth, 'branch:read');
  if (readable === 'all') return;
  if (readable.length === 0) {
    throw new ForbiddenError('You can only access your own profile');
  }

  const [row] = await db
    .select({
      homeBranchId: members.homeBranchId,
      secondaryBranchId: members.secondaryBranchId,
      isAtSecondaryBranch: members.isAtSecondaryBranch,
    })
    .from(members)
    .where(eq(members.id, memberId));
  if (!row) throw new NotFoundError('Member not found');

  if (!readable.includes(getActiveBranchId(row))) {
    throw new ForbiddenError('You can only access members in a branch you administer');
  }
}

// ── Minor data protection ─────────────────────────────────

// Sensitive member fields that are nulled out when a minor record is redacted.
const REDACTABLE_FIELDS = [
  'dateOfBirth',
  'email',
  'phone',
  'address',
  'city',
  'postalCode',
  'emergencyContactName',
  'emergencyContactPhone',
  'emergencyContactRelationship',
] as const;

/** Minimal member shape the safeguarding gate keys off. */
type SafeguardingSubject = {
  id: string;
  homeBranchId: string;
};

/**
 * Resolve, ONCE per request, the members this viewer is an active guardian of.
 *
 * Guardianship used to be a single column on the member row, so the list path
 * could read it straight off the row it had already selected. It is a join
 * table now (0056 — a child can have two parents and often a carer as well),
 * so the set is resolved up front: the alternative is a query per row.
 *
 * Only a platform admin short-circuits. This used to test `branch:read`
 * unscoped, which handed an EMPTY set to every branch admin on the reasoning
 * that they "see everything anyway" — true only while the gate below was
 * unscoped. Narrowing the gate made that false, and a branch admin would have
 * lost access to their OWN child's record.
 */
async function getViewerGuardedMemberIds(
  db: Database,
  auth: AuthContext,
): Promise<Set<string>> {
  if (auth.systemRole === 'admin') {
    return new Set();
  }
  const rows = await db
    .select({ memberId: memberGuardians.memberId })
    .from(memberGuardians)
    .where(
      and(
        eq(memberGuardians.guardianMemberId, auth.memberId),
        eq(memberGuardians.isActive, true),
      ),
    );
  return new Set(rows.map((r) => r.memberId));
}

/**
 * Safeguarding sight of one member: their health record, and their unredacted
 * personal fields.
 *
 * The surface is split, not the capability. Health records are safeguarding
 * data and need a safeguarding grant; the directory is branch administration
 * and needs a branch grant (see `hasDirectoryAccess`). One predicate used to
 * answer both with an UNSCOPED `branch:read`, which is true for any holder on
 * ANY branch — so a BranchAdmin or BranchDataAdmin of one branch could read
 * and write every child's health record in the church.
 *
 * Checking the capability rather than looking up a role name also fixes two
 * pre-existing lockouts for free. The old resolver matched
 * `roles.roleName = 'Safeguarding Lead'` exactly, so it missed:
 *  - SafeguardingHead, whose church grant carries `safeguarding:read` — a
 *    church grant satisfies a branch target (the matcher is asymmetric by
 *    design; the reverse never holds), so church-wide escalation now works;
 *  - the derived BranchPastor grant synthesised in `lib/grants.ts`, which
 *    carries `safeguarding:read` for the pastor's own branch.
 * Both are the people this data exists for, and neither could reach it.
 *
 * `cap` is `safeguarding:write` for the upsert path — the first place that
 * capability is enforced anywhere in the API.
 */
function hasHealthRecordAccess(
  auth: AuthContext,
  member: SafeguardingSubject,
  guardedMemberIds: Set<string>,
  cap: 'safeguarding:read' | 'safeguarding:write' = 'safeguarding:read',
): boolean {
  if (auth.systemRole === 'admin') return true;
  // ANY active guardian, not "the" guardian — that is the whole point of 0056.
  // Branch-independent on purpose: a guardian active in another branch must
  // still reach their own child.
  if (guardedMemberIds.has(member.id)) return true;
  return authHasCapability(auth, cap, { kind: 'branch', id: member.homeBranchId });
}

/**
 * Directory sight of one member: their row in the roll, and their unredacted
 * personal fields on the detail page.
 *
 * Safeguarding sight implies directory sight — anyone trusted with the health
 * record is trusted with the name and date of birth beside it.
 *
 * This keeps `branch:read`, scoped to the subject's branch, deliberately.
 * Editing a member is gated on `branch:write`, which both BranchAdmin and
 * BranchDataAdmin hold, and redaction nulls fields rather than hiding them: a
 * branch admin narrowed out of a child's record would open the edit form,
 * see dateOfBirth / phone / address as empty, press Save and blank the record.
 * A viewer who may write a field has to be able to read it.
 */
function hasDirectoryAccess(
  auth: AuthContext,
  member: SafeguardingSubject,
  guardedMemberIds: Set<string>,
): boolean {
  if (hasHealthRecordAccess(auth, member, guardedMemberIds)) return true;
  return authHasCapability(auth, 'branch:read', { kind: 'branch', id: member.homeBranchId });
}

/**
 * ── Directory depth is decided per ROW, by relationship ───────────────────
 *
 * There used to be a `DIRECTORY_CAPABILITIES` allowlist here: hold any one of
 * nine capabilities and every row came back whole — email, phone, home
 * address, date of birth, all three emergency contacts — for every adult in
 * your branch. A Fellowship Leader got that for two hundred people they have
 * no duty toward.
 *
 * It is gone, because the question it answered was the wrong one. "Which
 * capability do you hold" is a property of the caller. What actually decides
 * how much of someone's record you should see is what that person is TO you,
 * which is a property of the pair:
 *
 *   full  — a branch-tier or safeguarding reader, over their own branch;
 *           a guardian, over their own child;
 *           a group leader, over somebody in a group they lead.
 *   core  — everybody else. Name, photo, branch.
 *
 * The question that found this: "what about a fellowship leader who has to
 * visit one of their own?" Both the old rule and the obvious correction
 * failed it — the first gives them everyone's address, the second gives them
 * nobody's, and the job needs their own people's and no one else's.
 *
 * Nothing gates paging the directory itself. That is deliberate and
 * longstanding: the mobile Community tab is an ordinary member-facing browse,
 * and the core projection is what makes it safe. `apps/mobile/lib/
 * capabilities.ts` keeps its own capability list to decide whether to OFFER
 * the leader-facing directory screen in the nav, which is a question about
 * menus, not about data.
 */

/**
 * The only fields a caller without a directory capability receives.
 *
 * An allowlist, not a blocklist: a field added to the query later is withheld
 * by default rather than leaking until someone notices. These are exactly what
 * the member-facing browse surfaces display — an avatar, a name, and the
 * branch underneath it.
 */
const DIRECTORY_CORE_FIELDS = [
  'id',
  'firstName',
  'lastName',
  'photoUrl',
  'homeBranchId',
  'branchName',
  'memberType',
  // Minor protection is applied BEFORE the projection and its verdict is part
  // of the contract, so these two travel with the core.
  'isMinor',
  'redacted',
] as const;

/**
 * Narrow a directory row to the core when the caller holds no directory
 * capability.
 *
 * `GET /api/members` had no authorization at all: any authenticated account,
 * including a brand-new self-registered member, could page the roll and every
 * row carried email, phone, address, date of birth and all three emergency
 * contact fields. Gating the whole endpoint would have closed the leak and
 * taken the mobile Community tab's People segment with it, because that is an
 * ordinary member-facing browse. Least privilege by projection instead: the
 * rows a member can reach are unchanged, the fields they carry are not.
 *
 * Withheld fields are ABSENT from the object rather than set to null, so no
 * reader can confuse "not sent to you" with "not recorded".
 */
type DirectoryCoreKey = (typeof DIRECTORY_CORE_FIELDS)[number];

/** Core fields stay required; everything else becomes optional. */
type ProjectedRow<T> = Partial<T> & Pick<T, Extract<keyof T, DirectoryCoreKey>>;

function projectDirectoryRow<T extends Record<string, unknown>>(
  row: T,
  full: boolean,
): ProjectedRow<T> {
  if (full) return row;
  const core = {} as Record<string, unknown>;
  for (const field of DIRECTORY_CORE_FIELDS) {
    if (field in row) core[field] = row[field];
  }
  return core as ProjectedRow<T>;
}

/**
 * Thread `isMinor` / `redacted` flags onto a member row, nulling the sensitive
 * fields when the member is a protected minor and the viewer lacks access.
 */
function applyMinorProtection<T extends Record<string, unknown>>(
  row: T,
  hasAccess: boolean,
): T & { isMinor: boolean; redacted: boolean } {
  const isMinor = isMinorMember({
    memberType: row['memberType'] as string | null | undefined,
    dateOfBirth: row['dateOfBirth'] as string | null | undefined,
  });
  if (!isMinor || hasAccess) {
    return { ...row, isMinor, redacted: false };
  }
  const redacted = { ...row } as Record<string, unknown>;
  for (const field of REDACTABLE_FIELDS) {
    if (field in redacted) redacted[field] = null;
  }
  return { ...(redacted as T), isMinor: true, redacted: true };
}

/**
 * Who may hand out or take away a role.
 *
 * A Branch System Admin administers their branch, and deciding who holds
 * authority IN that branch is part of administering it. `branch:rbac` is the
 * capability whose whole purpose is to say so, and BranchAdmin is the only
 * role that carries it.
 *
 * Until this change every roles route was `requireRole('admin')`, so a new
 * usher at London Central had to be made one by head office. Mobile offered a
 * branch admin the button anyway and the server refused it, so the affordance
 * was there and did not work.
 *
 * Two things this is NOT:
 *
 * - It is not scope-less. The check is against the branch the grant is scoped
 *   to, so a London admin cannot grant Bristol authority. That is the same
 *   rule as everywhere else: a grant is effective only where it was granted.
 * - It does not reach the church-wide roles. Safeguarding Head, Membership
 *   Admin and Gift Aid Admin are authority over the charity, which no branch
 *   contains, so no branch administrator can confer them. `branch:rbac` would
 *   not match a church target anyway (the church contains every branch, not
 *   the reverse), but a named refusal says why rather than reading as a
 *   missing grant.
 */
function enforceRoleAdmin(
  auth: AuthContext,
  scopeKind: RoleScope['kind'],
  branchId: string,
): void {
  if (auth.systemRole === 'admin') return;
  if (scopeKind === 'church') {
    throw new ForbiddenError(
      'A church-wide role covers every branch, so only a church administrator can grant it',
    );
  }
  if (!authHasCapability(auth, 'branch:rbac', { kind: 'branch', id: branchId })) {
    throw new ForbiddenError('You can only manage roles in a branch you administer');
  }
}

/**
 * The cheap half of `enforceRoleAdmin`, for running before any row is read.
 *
 * The precise check needs the role's scope kind and target branch, which are
 * only known after two reads. Without this a caller with no authority at all
 * would get "Role not found" for a bad id instead of a refusal, which is the
 * wrong order: a 403 should not depend on the rest of the request being
 * well-formed.
 */
function enforceHoldsRoleAdminSomewhere(auth: AuthContext): void {
  const rbacBranchIds = branchIdsWithCapability(auth, 'branch:rbac');
  if (rbacBranchIds !== 'all' && rbacBranchIds.length === 0) {
    throw new ForbiddenError('Only branch administrators can manage roles');
  }
}

/**
 * The assignable-roles catalogue, each row carrying the scope shape it takes.
 *
 * `scopeKind` is derived, not stored: `roles` is a flat name/description
 * table and the scope shape lives in the `FunctionalRole` catalogue in
 * `@kairos/types`. Deriving it here is the same arithmetic `assignRole` does
 * one function down, so the picker and the writer cannot disagree about which
 * roles need a branch.
 *
 * Without it both member-detail screens showed a mandatory branch picker for
 * every role, so granting Gift Aid Admin meant naming a branch the grant then
 * ignored: the admin was asked a question with no answer and told nothing
 * about what their answer did.
 */
export async function listRoles(db: Database) {
  const rows = await db
    .select({ id: roles.id, roleName: roles.roleName, description: roles.description })
    .from(roles)
    .where(eq(roles.isActive, true))
    .orderBy(roles.roleName);

  return rows.map((row) => ({ ...row, scopeKind: scopeKindForRoleName(row.roleName) }));
}

/**
 * The scope shape a DB role name takes.
 *
 * An unmapped name carries no authority at all — `resolveGrants` skips it. The
 * four roles that were in this position were dropped on 24/12/2026, so nothing
 * in the catalogue is unmapped today. Such rows have always been filed as
 * branch rows and stay
 * that way: a branch is the only sensible place to file "ushers at London".
 */
export function scopeKindForRoleName(roleName: string): RoleScope['kind'] {
  const functionalRole = DB_ROLE_NAME_TO_FUNCTIONAL[roleName];
  return functionalRole ? RoleScopeKind[functionalRole] : 'branch';
}

/**
 * The branches whose roll this caller may read, or `'all'`.
 *
 * `'all'` is the platform admin and anything holding `branch:read` at church
 * scope — the church contains every branch, so such a grant genuinely reaches
 * all of them. No role in the catalog currently does, and this is here so that
 * if one is ever added it behaves correctly rather than falling through to
 * "own branch only".
 *
 * An empty array means the caller holds no branch read anywhere, and the
 * caller narrows to their own branch context instead.
 */
function branchIdsWithDirectoryReach(
  auth: AuthContext & { grants?: readonly Grant[] },
): string[] | 'all' {
  // One implementation, in lib/grants.ts beside `authHasCapability`. This was
  // written here first, for the directory; the souls filter then needed the
  // same answer and the same trap had caught it, so the arithmetic moved to
  // the shared helper and this kept the name the directory reads by.
  return branchIdsWithCapability(auth, 'branch:read');
}

export async function listMembers(
  db: Database,
  auth: AuthContext,
  query: {
    page: number;
    limit: number;
    search?: string;
    branchId?: string;
    approvalStatus?: string;
    fellowshipId?: string;
    memberType?: 'member' | 'attendee';
  },
) {
  // Pending members are inactive until approved AND arrive as attendees
  // (membership_class_completed_at NULL), so all defaults get skipped for
  // pending queries — otherwise the approval queue would be permanently empty
  // for self-signup accounts.
  const conditions: SQL[] = [];
  if (query.approvalStatus !== 'pending') {
    conditions.push(eq(members.isActive, true));
    // Directory covers Members + Attendees (approved humans who signed in).
    // Visitor / child shells stay behind their dedicated surfaces (Forms,
    // Safeguarding review) — surfacing them here would flood the roll with
    // rows that don't have a sign-in and blur the safeguarding gate.
    // Callers can narrow to one type via query.memberType.
    conditions.push(
      inArray(
        members.memberType,
        query.memberType ? [query.memberType] : ['member', 'attendee'],
      ),
    );
  }

  // ── Row scope: which branches' members this caller may see ──
  //
  // The test here was `!authHasCapability(auth, 'branch:read')` with NO scope,
  // which is true when the caller holds the capability on ANY branch. So a
  // Branch Data Admin of one branch fell into the `else` arm, and unless the
  // request happened to carry `?branchId=`, NO branch condition was added at
  // all — they read the whole church's roll, every row in full, because
  // `branch:read` is also what earns the unredacted fields below.
  //
  // Verified against the seed before the fix: a Branch Data Admin of Accra
  // got 41 rows across all five branches, each with email, phone and date of
  // birth. It is the exact mistake `enforceBranchScope` in attendance/service
  // already carries a comment about, in the one place where getting it wrong
  // means the entire directory rather than one record.
  //
  // So: resolve the branches the caller's grants actually reach, and filter to
  // them. A holder narrowed out of every branch still sees their own.
  const readableBranchIds = branchIdsWithDirectoryReach(auth);
  if (readableBranchIds === 'all') {
    if (query.branchId) conditions.push(eq(members.homeBranchId, query.branchId));
  } else if (readableBranchIds.length > 0) {
    const scoped = query.branchId
      ? readableBranchIds.filter((id) => id === query.branchId)
      : readableBranchIds;
    // An explicit `?branchId=` for a branch they cannot read resolves to
    // nothing, rather than silently widening to everything they can.
    conditions.push(
      scoped.length > 0 ? inArray(members.homeBranchId, scoped) : sql`false`,
    );
  } else {
    conditions.push(
      or(
        eq(members.homeBranchId, auth.branchId),
        and(
          eq(members.secondaryBranchId, auth.branchId),
          eq(members.isAtSecondaryBranch, true),
        ),
      )!,
    );
  }

  if (query.approvalStatus) {
    conditions.push(eq(members.approvalStatus, query.approvalStatus));
  }

  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(
        ilike(members.firstName, term),
        ilike(members.lastName, term),
        ilike(members.email, term),
      )!,
    );
  }

  if (query.fellowshipId) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(fellowshipMembers)
          .where(
            and(
              eq(fellowshipMembers.memberId, members.id),
              eq(fellowshipMembers.fellowshipId, query.fellowshipId),
              eq(fellowshipMembers.isActive, true),
            ),
          ),
      ),
    );
  }

  const where = and(...conditions);
  const offset = (query.page - 1) * query.limit;

  // Resolve the viewer's guardianships ONCE up front, then evaluate per-row in
  // memory to avoid an N+1 across the list. Capabilities need no query — the
  // grants are already on the auth context.
  const guardedMemberIds = await getViewerGuardedMemberIds(db, auth);

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: members.id,
        firstName: members.firstName,
        lastName: members.lastName,
        middleName: members.middleName,
        email: members.email,
        phone: members.phone,
        dateOfBirth: members.dateOfBirth,
        address: members.address,
        city: members.city,
        postalCode: members.postalCode,
        emergencyContactName: members.emergencyContactName,
        emergencyContactPhone: members.emergencyContactPhone,
        emergencyContactRelationship: members.emergencyContactRelationship,
        homeBranchId: members.homeBranchId,
        branchName: branches.branchName,
        gender: members.gender,
        membershipDate: members.membershipDate,
        approvalStatus: members.approvalStatus,
        systemRole: members.systemRole,
        memberType: members.memberType,
        // The REAL confirmed-Member signal per docs/domain-model.md §0 —
        // exposed on the list so the directory badge can trust class
        // completion directly instead of memberType, which can drift.
        membershipClassCompleted: members.membershipClassCompleted,
        membershipClassCompletedAt: members.membershipClassCompletedAt,
        isActive: members.isActive,
        createdAt: members.createdAt,
        photoUrl: members.photoUrl,
      })
      .from(members)
      .innerJoin(branches, eq(members.homeBranchId, branches.id))
      .where(where)
      .limit(query.limit)
      .offset(offset)
      .orderBy(members.lastName, members.firstName),
    db.select({ count: count() }).from(members).where(where),
  ]);

  // Depth is a per-ROW question now, not a per-request one.
  //
  //   full  — a branch-tier or safeguarding reader (any row in their branch),
  //           a guardian (their own child), or a group leader looking at
  //           somebody in a group they lead.
  //   core  — everybody else: name, photo, branch.
  //
  // Skip the lookup entirely for a caller who already reads the whole branch;
  // the answer could not change anything for them.
  const ledMemberIds = authHasCapability(auth, 'branch:read', {
    kind: 'branch',
    id: auth.branchId,
  })
    ? new Set<string>()
    : await memberIdsInGroupsLedBy(db, auth);

  const data = rows.map((row) => {
    // Minor protection is deliberately NOT loosened by group leadership.
    // Leading a youth fellowship does not make a child's date of birth and
    // emergency contacts yours to read; that stays with safeguarding, the
    // guardian, and branch admins who can edit the record. A minor in your
    // group therefore comes back with `redacted: true` and those fields null,
    // which is the same answer every other non-safeguarding reader gets.
    const protectedRow = applyMinorProtection(
      row,
      hasDirectoryAccess(auth, row, guardedMemberIds),
    );
    const full =
      hasDirectoryAccess(auth, row, guardedMemberIds) || ledMemberIds.has(row.id);
    return projectDirectoryRow(protectedRow, full);
  });

  return {
    data,
    meta: {
      page: query.page,
      limit: query.limit,
      total: total!.count,
      totalPages: Math.ceil(total!.count / query.limit),
    },
  };
}

export async function getMember(db: Database, memberId: string, auth: AuthContext) {
  const [member] = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      middleName: members.middleName,
      dateOfBirth: members.dateOfBirth,
      gender: members.gender,
      email: members.email,
      phone: members.phone,
      address: members.address,
      city: members.city,
      postalCode: members.postalCode,
      homeBranchId: members.homeBranchId,
      branchName: branches.branchName,
      secondaryBranchId: members.secondaryBranchId,
      isAtSecondaryBranch: members.isAtSecondaryBranch,
      secondaryAddress: members.secondaryAddress,
      secondaryCity: members.secondaryCity,
      secondaryPostalCode: members.secondaryPostalCode,
      // Selected, not inferred. Omitting it here was why an edit to
      // Profession saved to the row and then read back empty: the write
      // path accepts it, the read path never returned it.
      profession: members.profession,
      membershipDate: members.membershipDate,
      isActive: members.isActive,
      photoUrl: members.photoUrl,
      emergencyContactName: members.emergencyContactName,
      emergencyContactPhone: members.emergencyContactPhone,
      emergencyContactRelationship: members.emergencyContactRelationship,
      approvalStatus: members.approvalStatus,
      systemRole: members.systemRole,
      memberType: members.memberType,
      membershipClassCompleted: members.membershipClassCompleted,
      membershipClassCompletedAt: members.membershipClassCompletedAt,
      emailVerified: members.emailVerified,
      createdAt: members.createdAt,
      updatedAt: members.updatedAt,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(and(eq(members.id, memberId), eq(members.isActive, true)));

  if (!member) throw new NotFoundError('Member not found');

  const isSelf = auth.memberId === memberId;
  // Scoped to the SUBJECT's branch. This was an unscoped `branch:read`, so a
  // branch admin of any one branch read every child's unredacted record across
  // the whole church — and it sat ahead of the safeguarding check below, which
  // is why scoping that check alone did not close this path.
  const guardedMemberIds = isSelf ? new Set<string>() : await getViewerGuardedMemberIds(db, auth);

  // The member themselves, and anyone with directory sight of them (which
  // safeguarding sight implies), get the full record.
  if (isSelf || hasDirectoryAccess(auth, member, guardedMemberIds)) {
    return applyMinorProtection(member, true);
  }

  // A group leader opening somebody from a group they lead gets the full
  // record too, for the same reason the list does: they visit these people and
  // may have to ring their next of kin.
  //
  // This has to agree with `listMembers` or the directory lies — a row that
  // shows an address in the list and 403s when tapped is worse than either
  // answer on its own. Checked after the cheap tests above so the query only
  // runs for a caller who might actually need it.
  if (!isMinorMember({ memberType: member.memberType, dateOfBirth: member.dateOfBirth })) {
    const ledMemberIds = await memberIdsInGroupsLedBy(db, auth);
    if (ledMemberIds.has(member.id)) {
      return applyMinorProtection(member, true);
    }
  }

  // Non-privileged, non-self readers:
  //  - ADULT records keep the original strict gate (privileged/self only) so
  //    this feature doesn't newly expose adults' address / emergency contacts.
  //  - MINOR records get a REDACTED stub (name/branch, no DOB/contact) for a
  //    same-branch viewer; out-of-branch viewers are denied. Guardians and
  //    safeguarding holders never reach here — `hasDirectoryAccess` above
  //    already returned true for them, branch-independently in the guardian's
  //    case.
  if (!isMinorMember({ memberType: member.memberType, dateOfBirth: member.dateOfBirth })) {
    throw new ForbiddenError('You can only access your own profile');
  }
  if (member.homeBranchId !== auth.branchId) {
    throw new ForbiddenError('You can only access members in your branch');
  }
  return applyMinorProtection(member, false);
}

export async function getMyProfile(db: Database, auth: AuthContext) {
  return getMember(db, auth.memberId, { ...auth, systemRole: 'admin' });
}

/**
 * Contact + identity fields that trigger a security notification to the
 * member when an admin/leader edits them on someone else's behalf. Photo,
 * notes, systemRole, and email are intentionally excluded — they have their
 * own dedicated flows (role has a security event, email has a double-confirm
 * change flow, photo/notes are low-signal).
 */
const ADMIN_EDIT_WATCHED_FIELDS: Record<string, string> = {
  firstName: 'First name',
  lastName: 'Last name',
  middleName: 'Middle name',
  dateOfBirth: 'Date of birth',
  phone: 'Phone',
  address: 'Address',
  city: 'City',
  postalCode: 'Postal code',
  secondaryAddress: 'Secondary address',
  secondaryCity: 'Secondary city',
  secondaryPostalCode: 'Secondary postal code',
  emergencyContactName: 'Emergency contact name',
  emergencyContactPhone: 'Emergency contact phone',
  emergencyContactRelationship: 'Emergency contact relationship',
};

export async function updateMember(
  db: Database,
  memberId: string,
  input: Record<string, unknown>,
  auth: AuthContext,
  ctx?: RequestContext,
  cfImages?: CfImagesConfig | null,
) {
  await enforceMemberAccess(db, auth, memberId);

  // Pull the watched fields alongside id so we can diff before-vs-after when
  // an admin edits on someone else's behalf.
  const [existing] = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      middleName: members.middleName,
      dateOfBirth: members.dateOfBirth,
      phone: members.phone,
      address: members.address,
      city: members.city,
      postalCode: members.postalCode,
      secondaryAddress: members.secondaryAddress,
      secondaryCity: members.secondaryCity,
      secondaryPostalCode: members.secondaryPostalCode,
      emergencyContactName: members.emergencyContactName,
      emergencyContactPhone: members.emergencyContactPhone,
      emergencyContactRelationship: members.emergencyContactRelationship,
      // Read before the write so a replaced photograph can be destroyed. The
      // old image outlives the column that pointed at it, and an orphaned
      // image on an unauthenticated URL is the same leak as DPIA risk R5 with
      // an extra step.
      photoUrl: members.photoUrl,
    })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.isActive, true)));

  if (!existing) throw new NotFoundError('Member not found');

  // If secondaryBranchId is being cleared, force isAtSecondaryBranch off
  const safeInput = { ...input } as Record<string, unknown>;
  if (safeInput['secondaryBranchId'] === null) {
    safeInput['isAtSecondaryBranch'] = false;
  }

  try {
    const [updated] = await db
      .update(members)
      .set({ ...safeInput, updatedAt: sql`NOW()` })
      .where(eq(members.id, memberId))
      .returning();

    // Fire security notification when an admin/leader edits watched contact
    // or identity fields on someone else's behalf. Self-edits stay silent.
    // Fire-and-forget — notification failures must not roll back the update.
    if (auth.memberId !== memberId) {
      const existingRow = existing as Record<string, unknown>;
      const changedFieldLabels: string[] = [];
      for (const [field, label] of Object.entries(ADMIN_EDIT_WATCHED_FIELDS)) {
        if (!(field in safeInput)) continue;
        const before = existingRow[field] ?? null;
        const after = safeInput[field] ?? null;
        if (before !== after) changedFieldLabels.push(label);
      }
      if (changedFieldLabels.length > 0) {
        try {
          const [actor] = await db
            .select({ firstName: members.firstName, lastName: members.lastName })
            .from(members)
            .where(eq(members.id, auth.memberId))
            .limit(1);
          const updatedByName = actor
            ? `${actor.firstName} ${actor.lastName ?? ''}`.trim()
            : null;
          await dispatchNotification(db, {
            eventType: NotificationEventType.SecurityProfileUpdatedByAdmin,
            recipientMemberIds: [memberId],
            subjectType: 'member',
            subjectId: memberId,
            payload: {
              updatedByName,
              changedFieldLabels,
              occurredAt: new Date(),
              portalUrl: `${process.env['FRONTEND_URL'] ?? 'http://localhost:3002'}/profile`,
            },
          });
        } catch {
          // dispatchNotification already logs; swallow to keep the update path clean.
        }
      }
    }

    // Who changed whose record, and which fields. Article 33 needs this to
    // scope a tampering or exfiltration incident; without it there is no way
    // to tell an admin correcting a typo from one quietly rewriting a
    // safeguarding contact. Recorded for every update, self-edits included,
    // with `selfEdit` marking which is which — the notification above is
    // deliberately silent on self-edits, but the audit trail must not be.
    //
    // `fields` is the sorted key list of the update, never the values. The
    // values are already in `members`; duplicating them here would put
    // personal data in a second table with a different retention period and a
    // different access gate, which is a data-protection problem of its own.
    //
    // Awaited for the same reason as the guardian events: a deferred write on
    // a per-request Postgres client loses the row.
    await recordAuditEvent(db, {
      actorMemberId: auth.memberId,
      action: AuditAction.MemberUpdated,
      outcome: AuditOutcome.Success,
      targetType: 'member',
      targetId: memberId,
      metadata: {
        fields: Object.keys(safeInput).sort(),
        selfEdit: auth.memberId === memberId,
      },
      ...(ctx && { ctx }),
    });

    // A replaced photograph leaves the old image in Cloudflare Images, on an
    // unauthenticated URL, forever. Destroy it — but only once the row update
    // has succeeded, so a failed update never destroys the photo it was going
    // to replace. Deletion failures are logged inside `deleteStoredImage` and
    // never thrown: losing the old image is not worth failing the user's edit.
    if ('photoUrl' in safeInput) {
      const previous = (existing as Record<string, unknown>)['photoUrl'];
      const next = safeInput['photoUrl'];
      if (typeof previous === 'string' && previous && previous !== next) {
        await deleteStoredImage(cfImages ?? null, previous);
      }
    }

    return updated;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err) {
      const code = (err as { code: string }).code;
      if (code === '22001') throw new ValidationError('One or more values are too long. If you uploaded a photo, please try a smaller image.');
      if (code === '23505') throw new ValidationError('A member with this phone number or email already exists.');
    }
    throw err;
  }
}

export async function approveMember(
  db: Database,
  memberId: string,
  approved: boolean,
  auth: AuthContext,
) {
  const [member] = await db
    .select({
      id: members.id,
      approvalStatus: members.approvalStatus,
      email: members.email,
      firstName: members.firstName,
      // Read so the capability check below has a branch to check against.
      // Without them the only available check was scope-less, which let a
      // caller who administers one branch approve signups at every branch.
      homeBranchId: members.homeBranchId,
      secondaryBranchId: members.secondaryBranchId,
      isAtSecondaryBranch: members.isAtSecondaryBranch,
    })
    .from(members)
    .where(eq(members.id, memberId));

  if (!member) throw new NotFoundError('Member not found');

  // `signup:approve`, not `branch:write`: that is the capability this action
  // is named after and the one the route already gates on. No authority
  // changes hands — both roles carrying `branch:write` also carry
  // `signup:approve` — and gating the service on the same capability as the
  // route means the two cannot drift.
  //
  // `getActiveBranchId` rather than `homeBranchId` directly, so this reuses
  // the one existing answer to "which branch is this member at" instead of
  // inventing a second. For a pending signup the two are the same:
  // `is_at_secondary_branch` defaults to false and signup never sets it.
  //
  // The check sits after the row load because the branch is a fact about the
  // member. An unknown member id therefore answers 404 before 403 now, which
  // tells a caller who may not read that member that the id exists. Bounded:
  // the route's `requireCapability('signup:approve', ANY_SCOPE)` already turns away
  // anyone who can approve nobody, so the only caller who reaches the 404
  // already approves signups somewhere. Pinned by tests either way.
  if (
    !authHasCapability(auth, 'signup:approve', {
      kind: 'branch',
      id: getActiveBranchId(member),
    })
  ) {
    throw new ForbiddenError('You can only approve members in a branch you administer');
  }
  if (member.approvalStatus !== 'pending') {
    throw new ConflictError('Member is not pending approval');
  }

  const [updated] = await db
    .update(members)
    .set({
      approvalStatus: approved ? 'approved' : 'rejected',
      isActive: approved ? true : false,
      updatedAt: sql`NOW()`,
    })
    .where(eq(members.id, memberId))
    .returning();

  // Await the send — a floating .catch() gets cancelled on CF Workers the
  // moment the response returns, silently dropping every approval email.
  // Approval is a low-frequency admin action; the extra ~300ms round-trip
  // is a fair price for actually delivering the email. Failures still
  // don't block the approval itself (swallowed here on purpose).
  if (member.email) {
    const memberName = member.firstName ?? 'Member';
    try {
      if (approved) {
        await sendAccountApprovedEmail(member.email, memberName);
      } else {
        await sendAccountRejectedEmail(member.email, memberName);
      }
    } catch (err) {
      // Log but don't fail the approval — an admin has already flipped the
      // account state and the user can be told out-of-band.
      logger.error('Failed to send approval email', {
        memberId,
        approved,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return updated;
}

export async function assignRole(
  db: Database,
  memberId: string,
  input: { roleId: string; branchId?: string; notes?: string },
  auth: AuthContext,
) {
  // Refused here if the caller administers no branch at all, and again below
  // against the branch the grant actually names, once the role row says what
  // scope it takes.
  enforceHoldsRoleAdminSomewhere(auth);

  // Phase 5 hardening: a system admin who logged in scoped to a single branch
  // (e.g. "Branch System Admin — London") cannot assign roles in a different
  // branch without first switching role. The scope is the load-bearing intent.
  //
  // Dormant in practice: nothing mints `auth.scope` since the role switcher
  // was removed, so `enforceScopeAllows` is a no-op for every real session.
  // Left in place because it is the correct check if a scoped session ever
  // returns, and because it still has tests that construct `scope` by hand.
  //
  // Runs on `input.branchId` rather than the resolved one. A church grant is
  // not a branch assignment, so a branch-bound session has nothing to be
  // out of scope OF, and resolving first would invent a branch target and
  // then check it: a scoped admin would be refused a church-wide grant on the
  // strength of where the member happens to live.
  if (input.branchId) enforceScopeAllows(auth, 'branch', input.branchId);

  // Verify member exists. `homeBranchId` comes back because a church-scoped
  // grant needs somewhere to file the row and the caller supplies no branch.
  const [member] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.isActive, true)));
  if (!member) throw new NotFoundError('Member not found');

  // Verify role exists
  const [role] = await db
    .select({ id: roles.id, roleName: roles.roleName })
    .from(roles)
    .where(and(eq(roles.id, input.roleId), eq(roles.isActive, true)));
  if (!role) throw new ValidationError('Role not found or inactive');

  // What scope shape does this role actually take?
  //
  // This used to be hardcoded to 'branch', which was true of every role until
  // the church scope arrived. Granting a church-scoped role through this
  // endpoint then wrote a branch-scoped row, which `resolveGrants` resolves
  // into a grant that matches NOTHING — the UI would report success and the
  // grantee would still be locked out, with no error anywhere to explain it.
  //
  // Derive it from the catalog instead, so a future church-scoped role works
  // here the day it is added. An unmapped role name — one that confers nothing,
  // of which the catalogue now holds none — keeps the branch shape such rows
  // have always had.
  const scopeKind = scopeKindForRoleName(role.roleName);
  if (scopeKind === 'fellowship' || scopeKind === 'department') {
    // Those grants are written through by the fellowship/department services
    // when a leader is set, not assigned by hand here — this endpoint has no
    // fellowship or department id to scope them to.
    throw new ValidationError(
      `${role.roleName} is scoped to a ${scopeKind} and is assigned from that ${scopeKind}, not here`,
    );
  }
  // Which branch does the row get filed under?
  //
  // A branch role must say, and is refused if it does not: filing it under the
  // member's home branch would be a silent guess at the one thing the grant
  // means, and "I granted Esther Branch Data Admin and it landed on the wrong
  // branch" is worse than an error message.
  //
  // A church role need not, because for it the column is only a query handle
  // ("whose grants are in branch B") and never the reach. The home branch is
  // the right handle: it is where the person is, which is what anyone reading
  // the column by hand is looking for.
  if (scopeKind === 'branch' && !input.branchId) {
    throw new ValidationError(`${role.roleName} applies to one branch, so a branch is required`);
  }
  const branchId = input.branchId ?? member.homeBranchId;
  if (!branchId) {
    // A member with no home branch and a church role: nothing to file under
    // and the column is NOT NULL, so this would be a 500 three lines down.
    throw new ValidationError('This member has no home branch, so a role cannot be filed');
  }

  // The scoped check, now that the target is known. A branch administrator
  // reaches their own branch and no further, and reaches no church role.
  enforceRoleAdmin(auth, scopeKind, branchId);

  // A church scope names no entity, so it stores the nil-UUID sentinel.
  const scopeId = scopeKind === 'church' ? CHURCH_SCOPE_ID : branchId;

  // Verify branch exists
  const [branch] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, branchId), eq(branches.isActive, true)));
  if (!branch) throw new ValidationError('Branch not found or inactive');

  // Check for active duplicate. Keyed on the SCOPE, not on branchId: two
  // church grants for the same member are duplicates even when their
  // (incidental) branch ids differ, and `uq_member_roles_active_assignment`
  // would reject the second insert as a 500 rather than a clean conflict.
  const [existing] = await db
    .select({ id: memberRoles.id })
    .from(memberRoles)
    .where(
      and(
        eq(memberRoles.memberId, memberId),
        eq(memberRoles.roleId, input.roleId),
        eq(memberRoles.scopeKind, scopeKind),
        eq(memberRoles.scopeId, scopeId),
        eq(memberRoles.isActive, true),
      ),
    );
  if (existing) {
    throw new ConflictError(
      scopeKind === 'church'
        ? 'Member already has this church-wide role'
        : 'Member already has this role in this branch',
    );
  }

  const [assignment] = await db
    .insert(memberRoles)
    .values({
      memberId,
      roleId: input.roleId,
      branchId,
      scopeKind,
      scopeId,
      notes: input.notes ?? null,
    })
    .returning();

  await dispatchRoleNotification(db, {
    eventType: NotificationEventType.SecurityRoleGranted,
    memberId,
    roleId: input.roleId,
    branchId,
    scopeKind,
    actorMemberId: auth.memberId,
  });

  // `scopeKind` is on the audit row as well as `branchId`. Without it the
  // trail cannot distinguish "granted Gift Aid Admin over the whole church"
  // from "granted it over London", and the branch column reads as the latter.
  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.RoleGranted,
    outcome: AuditOutcome.Success,
    targetType: 'member_role',
    targetId: assignment?.id,
    metadata: { recipientMemberId: memberId, roleId: input.roleId, branchId, scopeKind },
  });

  return assignment;
}

export async function removeRole(
  db: Database,
  memberId: string,
  roleAssignmentId: string,
  auth: AuthContext,
) {
  enforceHoldsRoleAdminSomewhere(auth);

  const [assignment] = await db
    .select({
      id: memberRoles.id,
      memberId: memberRoles.memberId,
      branchId: memberRoles.branchId,
      // The revoke email says what was taken away, so it needs to know
      // whether the grant was church-wide. Reading it off the row rather than
      // re-deriving it from the role name means a row written before the
      // catalogue changed still describes itself correctly.
      scopeKind: memberRoles.scopeKind,
    })
    .from(memberRoles)
    .where(and(eq(memberRoles.id, roleAssignmentId), eq(memberRoles.isActive, true)));

  if (!assignment) throw new NotFoundError('Role assignment not found');
  if (assignment.memberId !== memberId) throw new ValidationError('Role assignment does not belong to this member');

  // Phase 5 hardening: same scope intent as assignRole — refuse cross-branch
  // revokes from a scope-bound session. Use the assignment's branchId because
  // the URL does not carry one.
  //
  // Skipped for a church grant, matching assignRole: a church row's branchId
  // is the filing handle, not the reach, so refusing on it would let a London
  // admin revoke a church-wide grant filed in London and refuse the identical
  // grant filed in Bristol. Dormant either way, since nothing mints
  // `auth.scope`.
  if (assignment.scopeKind !== 'church') {
    enforceScopeAllows(auth, 'branch', assignment.branchId);
  }

  // Revoking is the same authority as granting, read off the row rather than
  // the request: a branch administrator may take back what they could have
  // given, in the branch the grant names, and may not touch a church-wide one.
  enforceRoleAdmin(auth, asRoleScopeKind(assignment.scopeKind) ?? 'branch', assignment.branchId);

  const [updated] = await db
    .update(memberRoles)
    .set({ isActive: false, endDate: sql`CURRENT_DATE`, updatedAt: sql`NOW()` })
    .where(eq(memberRoles.id, roleAssignmentId))
    .returning();

  if (updated) {
    await dispatchRoleNotification(db, {
      eventType: NotificationEventType.SecurityRoleRevoked,
      memberId,
      roleId: updated.roleId,
      branchId: assignment.branchId,
      // Falls back to 'branch' for an unreadable stored value, which is the
      // behaviour this had before scope kinds existed: name the branch. The
      // wrong half of the pair to get wrong would be calling a branch grant
      // church-wide.
      scopeKind: asRoleScopeKind(assignment.scopeKind) ?? 'branch',
      actorMemberId: auth.memberId,
    });

    await recordAuditEvent(db, {
      actorMemberId: auth.memberId,
      action: AuditAction.RoleRevoked,
      outcome: AuditOutcome.Success,
      targetType: 'member_role',
      targetId: updated.id,
      metadata: {
        recipientMemberId: memberId,
        roleId: updated.roleId,
        branchId: assignment.branchId,
        scopeKind: assignment.scopeKind,
      },
    });
  }

  return updated;
}

async function dispatchRoleNotification(
  db: Database,
  input: {
    eventType: NotificationEventType;
    memberId: string;
    roleId: string;
    branchId: string;
    scopeKind: RoleScope['kind'];
    actorMemberId: string;
  },
) {
  const [role] = await db
    .select({ name: roles.roleName })
    .from(roles)
    .where(eq(roles.id, input.roleId))
    .limit(1);
  // Only looked up when the scope label is going to be a branch name. For a
  // church grant the branch is the filing handle, so naming it in the email
  // would tell the member the opposite of the truth: "your Gift Aid Admin
  // role at London Central" when the role covers every branch.
  const [branch] =
    input.scopeKind === 'church'
      ? [undefined]
      : await db
          .select({ branchName: branches.branchName })
          .from(branches)
          .where(eq(branches.id, input.branchId))
          .limit(1);

  // The actor is deliberately not looked up.
  //
  // This used to select the acting administrator's name and put it in the
  // payload, and the email read "your role has been removed by Jane Smith".
  // Who holds which role is administration; naming the person makes it
  // personal and hands the member someone to take it up with. The template no
  // longer accepts the field, so the query that fetched it is dead weight —
  // and not fetching it is the clearer statement of intent than fetching it
  // and declining to use it.
  //
  // `input.actorMemberId` is still required by this function and still
  // reaches the audit row, which is where the answer belongs for anyone
  // entitled to ask the question.
  await dispatchNotification(db, {
    eventType: input.eventType,
    recipientMemberIds: [input.memberId],
    branchId: input.branchId,
    subjectType: 'member_role',
    payload: {
      roleName: role?.name ?? 'Role',
      // The fallback used to be the literal string 'a branch', which was
      // wrong twice: for a church grant there is no branch, and for a branch
      // grant whose name failed to load it told the member nothing while
      // sounding like it had. 'the whole church' is the truth for a church
      // grant; 'your branch' is the honest vague answer for the other case,
      // and the portal link is what resolves it either way.
      scopeLabel:
        input.scopeKind === 'church'
          ? 'the whole church'
          : (branch?.branchName ?? 'your branch'),
      portalUrl: `${process.env['FRONTEND_URL'] ?? 'http://localhost:3002'}/dashboard`,
    },
  });
}

export async function getMemberRoles(db: Database, memberId: string, auth: AuthContext) {
  await enforceMemberAccess(db, auth, memberId);

  // `scopeKind` and `scopeId` come back so a client can render the scope
  // honestly. Both member-detail screens rendered `branchName` as the scope of
  // every role, which for Safeguarding Head, Membership Admin and Gift Aid
  // Admin said "London Central" about authority covering every branch. The
  // revoke confirmation said it too, so an admin could read "revoke Gift Aid
  // Admin at London Central", click it, and take away a church-wide grant.
  return db
    .select({
      id: memberRoles.id,
      roleId: memberRoles.roleId,
      roleName: roles.roleName,
      branchId: memberRoles.branchId,
      branchName: branches.branchName,
      scopeKind: memberRoles.scopeKind,
      scopeId: memberRoles.scopeId,
      assignedDate: memberRoles.assignedDate,
      endDate: memberRoles.endDate,
      isActive: memberRoles.isActive,
      notes: memberRoles.notes,
    })
    .from(memberRoles)
    .innerJoin(roles, eq(memberRoles.roleId, roles.id))
    .innerJoin(branches, eq(memberRoles.branchId, branches.id))
    .where(and(eq(memberRoles.memberId, memberId), eq(memberRoles.isActive, true)));
}

export async function deactivateMember(
  db: Database,
  memberId: string,
  auth: AuthContext,
) {
  // Scope-less, then narrowed to `auth.branchId` — the inverted pair this
  // sweep exists to remove. A Data Admin granted `branch:write` over Chatham
  // passed the gate, because they hold it SOMEWHERE, and was then narrowed to
  // their HOME branch. So the grant acted on Bristol and did nothing on
  // Chatham: the exact opposite of where it was granted.
  //
  // `branchIdsWithCapability`, not `branchIdsVisibleFor`: a caller with no
  // grants must not reach any member here, so the home branch is NOT added
  // for free. A grant is the only way in.
  //
  // Narrowed on `homeBranchId`, matching what this function already did. A
  // member visiting a secondary branch is still administered from home.
  const writableBranchIds = branchIdsWithCapability(auth, 'branch:write');
  if (writableBranchIds !== 'all' && writableBranchIds.length === 0) {
    throw new ForbiddenError('Only branch-tier admins can deactivate members');
  }

  const conditions = [eq(members.id, memberId), eq(members.isActive, true)];
  if (writableBranchIds !== 'all') {
    conditions.push(inArray(members.homeBranchId, writableBranchIds));
  }

  const [member] = await db
    .select({ id: members.id })
    .from(members)
    .where(and(...conditions));

  if (!member) throw new NotFoundError('Member not found');

  // Deactivate all role assignments
  await db
    .update(memberRoles)
    .set({ isActive: false, endDate: sql`CURRENT_DATE`, updatedAt: sql`NOW()` })
    .where(and(eq(memberRoles.memberId, memberId), eq(memberRoles.isActive, true)));

  // Cascade to active New Believer enrollments — otherwise the enrollment row
  // stays isActive=true after the member is archived and shows up as an
  // orphan in NB pipeline queries.
  await db
    .update(newBelieverEnrollments)
    .set({ isActive: false, updatedAt: sql`NOW()` })
    .where(and(
      eq(newBelieverEnrollments.memberId, memberId),
      eq(newBelieverEnrollments.isActive, true),
    ));

  // Same cascade for department assignments — rotas/uniform schedules key
  // off department_members.is_active.
  await db
    .update(departmentMembers)
    .set({ isActive: false, leaveDate: sql`CURRENT_DATE`, updatedAt: sql`NOW()` })
    .where(and(
      eq(departmentMembers.memberId, memberId),
      eq(departmentMembers.isActive, true),
    ));

  // Soft-delete member
  const [updated] = await db
    .update(members)
    .set({ isActive: false, updatedAt: sql`NOW()` })
    .where(eq(members.id, memberId))
    .returning();

  return updated;
}

export async function createMember(
  db: Database,
  input: {
    firstName: string;
    lastName: string;
    email: string;
    homeBranchId: string;
    phone?: string;
    gender?: 'Male' | 'Female';
    dateOfBirth?: string;
    middleName?: string;
    address?: string;
    city?: string;
    postalCode?: string;
    secondaryBranchId?: string | null;
    secondaryAddress?: string;
    secondaryCity?: string;
    secondaryPostalCode?: string;
    emergencyContactName?: string;
    emergencyContactPhone?: string;
    emergencyContactRelationship?: string;
    // No `systemRole`. It is never taken from caller input — see
    // `createMemberSchema`. Global admin comes from a grant, not a form field.
  },
  auth: AuthContext,
) {
  // The route gate is capability-wide, not branch-bound, and nothing here
  // used to look at `homeBranchId` — so a BranchAdmin for one branch could
  // write members into any other by naming its id (directly, or a cell at a
  // time through the CSV import). Platform admins short-circuit this inside
  // `authHasCapability`.
  //
  // This check used to be preceded by a scope-less `branch:read` gate, which
  // added nothing: every role carrying `branch:read` also carries
  // `branch:write` (pinned in packages/types/src/rbac.test.ts), so anyone the
  // scope-less gate admitted either passes the scoped check below or should
  // not be here. All it changed was which of two 403s you got. Deleted rather
  // than scoped, because two gates on the same question is how one of them
  // ends up wrong.
  if (!authHasCapability(auth, 'branch:write', { kind: 'branch', id: input.homeBranchId })) {
    throw new ForbiddenError('You cannot create members in this branch');
  }

  // Check for existing email
  const [existing] = await db
    .select({ id: members.id })
    .from(members)
    .where(eq(members.email, input.email))
    .limit(1);
  if (existing) throw new ConflictError('A member with this email already exists');

  // Check for duplicate phone
  if (input.phone) {
    const [phoneExists] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.phone, input.phone), eq(members.isActive, true)))
      .limit(1);
    if (phoneExists) throw new ConflictError('A member with this phone number already exists');
  }

  // Auto-generate password
  const generatedPassword = randomTokenHex(8);
  const passwordHash = await hashPassword(generatedPassword);

  const [created] = await db
    .insert(members)
    .values({
      firstName: input.firstName,
      lastName: input.lastName,
      middleName: input.middleName ?? null,
      dateOfBirth: input.dateOfBirth ?? null,
      gender: input.gender ?? null,
      email: input.email,
      phone: input.phone ?? null,
      address: input.address ?? null,
      city: input.city ?? null,
      postalCode: input.postalCode ?? null,
      secondaryBranchId: input.secondaryBranchId ?? null,
      secondaryAddress: input.secondaryAddress ?? null,
      secondaryCity: input.secondaryCity ?? null,
      secondaryPostalCode: input.secondaryPostalCode ?? null,
      emergencyContactName: input.emergencyContactName ?? null,
      emergencyContactPhone: input.emergencyContactPhone ?? null,
      emergencyContactRelationship: input.emergencyContactRelationship ?? null,
      homeBranchId: input.homeBranchId,
      passwordHash,
      emailVerified: true,
      approvalStatus: 'approved',
      // Always 'member'. The only other value is 'admin', and that is a
      // grant decision made on the roles surface, never a create-form field.
      systemRole: 'member',
      // Phase 2: admin-add lands as an attendee; the admin must explicitly
      // mark the membership class as completed afterwards. This matches
      // self-signup behaviour — neither path auto-confers Member status.
      memberType: 'attendee',
      isActive: true,
      mustChangePassword: true,
    })
    .returning();

  if (!created) throw new Error('Failed to create member');

  return { member: created, generatedPassword };
}

/**
 * Task #33 Phase 1: stamp (or clear) the timestamp at which the member
 * completed the 4-week membership class. This is the real Membership
 * signifier — see docs/domain-model.md §0. `completedAt: null` unmarks.
 *
 * Authorization mirrors deactivateMember: branch:write capability + branch
 * narrowing for non-platform-admins.
 */
export async function setMembershipClassCompleted(
  db: Database,
  memberId: string,
  /**
   * The flag and the date, together, because they are no longer the same
   * question. `{ completed: true, completedAt: null }` is the legitimate
   * "they did the class, nobody recorded when" the onboarding backfill writes;
   * `{ completed: false }` clears the certification. A bare `Date | null`
   * third argument, which is what this took until migration 0073, could not
   * express the first case: null meant "clear it".
   */
  completion: { completed: boolean; completedAt: Date | null },
  auth: AuthContext,
) {
  const { completed } = completion;
  // Clearing the certification drops the date with it. The CHECK added in 0073
  // permits flag-without-date, which is the backfill's legitimate case, and
  // forbids date-without-flag, which is the direction that would silently
  // undercount Members. Derived once here so the write below cannot disagree.
  const completedAt = completed ? completion.completedAt : null;
  // Same inverted pair as `deactivateMember`; same fix. See the note there.
  const writableBranchIds = branchIdsWithCapability(auth, 'branch:write');
  if (writableBranchIds !== 'all' && writableBranchIds.length === 0) {
    throw new ForbiddenError('Only branch-tier admins can certify membership');
  }

  const conditions = [eq(members.id, memberId), eq(members.isActive, true)];
  if (writableBranchIds !== 'all') {
    conditions.push(inArray(members.homeBranchId, writableBranchIds));
  }

  const [member] = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      homeBranchId: members.homeBranchId,
      previousCompleted: members.membershipClassCompleted,
      branchName: branches.branchName,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(and(...conditions));

  if (!member) throw new NotFoundError('Member not found');

  // Phase 5 hardening: a session scoped to one branch can't reach another.
  enforceScopeAllows(auth, 'branch', member.homeBranchId);

  // Phase 2: keep memberType in lockstep with the timestamp. The directory
  // and reports filters now key off the timestamp, but memberType remains a
  // provenance tag — when an attendee completes the class we promote the tag
  // too so the two never drift.
  const [updated] = await db
    .update(members)
    .set({
      membershipClassCompleted: completed,
      // Null here means either "not certified" or "certified, date unknown".
      // Which one is the flag's job to say, not this column's.
      membershipClassCompletedAt: completedAt,
      memberType: completed ? 'member' : 'attendee',
      updatedAt: sql`NOW()`,
    })
    .where(eq(members.id, memberId))
    .returning();

  // Notify on the false → true transition only. Clearing the certification,
  // or re-stamping an already-confirmed member, does not fire. Reads the FLAG
  // on both sides: a member the backfill recorded without a date has
  // `previousCompleted` true and no timestamp, and gating on the timestamp
  // would congratulate them a second time the day someone fills the date in.
  // Fire-and-forget — notification failures must not break the certification.
  if (completed && !member.previousCompleted) {
    try {
      const branchAuth = await resolveBranchAuthority(db, member.homeBranchId);
      const recipients = Array.from(new Set([member.id, ...branchAuth]));
      const portalUrl = `${process.env['FRONTEND_URL'] ?? 'http://localhost:3002'}/members/${member.id}`;
      await dispatchNotification(db, {
        eventType: NotificationEventType.LifecycleMemberConfirmed,
        recipientMemberIds: recipients,
        branchId: member.homeBranchId,
        subjectType: 'member',
        subjectId: member.id,
        payload: {
          confirmedName: `${member.firstName} ${member.lastName ?? ''}`.trim(),
          branchName: member.branchName,
          portalUrl,
        },
      });
    } catch {
      // dispatchNotification already logs; resolveBranchAuthority failures
      // here are swallowed to preserve the fire-and-forget contract.
    }
  }

  return updated;
}

export async function reactivateMember(
  db: Database,
  memberId: string,
  auth: AuthContext,
) {
  // Same inverted pair as `deactivateMember`; same fix. See the note there.
  const writableBranchIds = branchIdsWithCapability(auth, 'branch:write');
  if (writableBranchIds !== 'all' && writableBranchIds.length === 0) {
    throw new ForbiddenError('Only branch-tier admins can reactivate members');
  }

  const query = db
    .select({ id: members.id, isActive: members.isActive })
    .from(members)
    .where(
      writableBranchIds !== 'all'
        ? and(eq(members.id, memberId), inArray(members.homeBranchId, writableBranchIds))
        : eq(members.id, memberId),
    );

  const [member] = await query;

  if (!member) throw new NotFoundError('Member not found');
  if (member.isActive) throw new ConflictError('Member is already active');

  const [updated] = await db
    .update(members)
    .set({ isActive: true, approvalStatus: 'approved', updatedAt: sql`NOW()` })
    .where(eq(members.id, memberId))
    .returning();

  return updated;
}

// ── Health Records (minor data protection) ────────────────

/**
 * Fetch the member (branch-scoped lookup) and assert the viewer has
 * safeguarding access. Throws NotFound if the member doesn't exist or is out
 * of the viewer's branch scope, Forbidden if access is denied.
 */
async function loadMemberForSafeguarding(
  db: Database,
  memberId: string,
  auth: AuthContext,
  cap: 'safeguarding:read' | 'safeguarding:write' = 'safeguarding:read',
): Promise<SafeguardingSubject & { id: string }> {
  // Resolve by id only — NOT filtered by the viewer's branch. Safeguarding
  // access is branch-independent for a guardian, and scoped to the MEMBER's
  // branch (not the viewer's) for a Safeguarding Lead; both are decided by
  // hasHealthRecordAccess below. Pre-filtering on auth.branchId here would lock
  // out a guardian whose active branch differs from their child's home branch.
  const [member] = await db
    .select({
      id: members.id,
      homeBranchId: members.homeBranchId,
      memberType: members.memberType,
      dateOfBirth: members.dateOfBirth,
    })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.isActive, true)));

  if (!member) throw new NotFoundError('Member not found');

  const guardedMemberIds = await getViewerGuardedMemberIds(db, auth);
  if (!hasHealthRecordAccess(auth, member, guardedMemberIds, cap)) {
    throw new ForbiddenError('You do not have safeguarding access to this member');
  }

  return member;
}

export async function getHealthRecord(
  db: Database,
  memberId: string,
  auth: AuthContext,
): Promise<MemberHealthRecord | null> {
  await loadMemberForSafeguarding(db, memberId, auth);

  const [record] = await db
    .select()
    .from(memberHealthRecords)
    .where(and(eq(memberHealthRecords.memberId, memberId), eq(memberHealthRecords.isActive, true)));

  return (record as MemberHealthRecord | undefined) ?? null;
}

export async function upsertHealthRecord(
  db: Database,
  memberId: string,
  input: {
    medicalConditions?: string | null;
    allergies?: string | null;
    medications?: string | null;
    dietaryNeeds?: string | null;
    additionalNotes?: string | null;
    photoMediaConsent?: boolean | null;
    medicalTreatmentConsent?: boolean | null;
    dataProcessingConsent?: boolean | null;
  },
  auth: AuthContext,
): Promise<MemberHealthRecord> {
  // Writing a health record needs `safeguarding:write`, not merely read — the
  // first place that capability is enforced in the API.
  const member = await loadMemberForSafeguarding(db, memberId, auth, 'safeguarding:write');

  // Stamp consent provenance only when a consent flag is actually provided.
  const consentProvided =
    input.photoMediaConsent !== undefined ||
    input.medicalTreatmentConsent !== undefined ||
    input.dataProcessingConsent !== undefined;

  const consentFields = consentProvided
    ? { consentRecordedBy: auth.memberId, consentDate: sql`CURRENT_DATE` }
    : {};

  // memberId is UNIQUE, so at most one row can exist — the probe intentionally
  // ignores isActive. If a prior record was soft-deleted, reactivating it on
  // upsert is the only valid path (a second insert would violate the unique
  // constraint); hence the unconditional isActive:true on update.
  const [existing] = await db
    .select({ id: memberHealthRecords.id })
    .from(memberHealthRecords)
    .where(eq(memberHealthRecords.memberId, memberId));

  if (existing) {
    const [updated] = await db
      .update(memberHealthRecords)
      .set({ ...input, ...consentFields, isActive: true, updatedAt: sql`NOW()` })
      .where(eq(memberHealthRecords.memberId, memberId))
      .returning();
    return updated as MemberHealthRecord;
  }

  const [created] = await db
    .insert(memberHealthRecords)
    .values({ ...input, ...consentFields, memberId, branchId: member.homeBranchId })
    .returning();
  return created as MemberHealthRecord;
}

/**
 * Safeguarding-review list: active minors (memberType 'child' or DOB under the
 * minor threshold) whose guardian link is missing OR points at a deactivated
 * member. Surfaces minors left without an active responsible adult — e.g. after
 * a guardian is deactivated (which is allowed, not blocked). Branch-scoped and
 * gated to safeguarding access (admin/pastor, or a Safeguarding Lead in the
 * branch) — these viewers may already see minors' protected data.
 */
export async function listUnguardedMinors(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; page: number; limit: number },
) {
  const branchId = query.branchId ?? auth.branchId;

  // A safeguarding surface, so it takes a safeguarding grant scoped to the
  // branch being asked about. It used to accept an UNSCOPED `branch:read`,
  // which let a branch admin of any branch list any other branch's minors.
  if (!authHasCapability(auth, 'safeguarding:read', { kind: 'branch', id: branchId })) {
    throw new ForbiddenError('You need safeguarding access to view this list');
  }

  // "Unguarded" means no active guardian link pointing at an active adult.
  // Before 0056 this was a left join on one column; a minor with two guardians
  // is only unguarded when BOTH are gone, which a single join cannot express.
  const hasLiveGuardian = sql`EXISTS (
    SELECT 1 FROM member_guardians mg
    JOIN members g ON g.id = mg.guardian_member_id
    WHERE mg.member_id = ${members.id}
      AND mg.is_active = true
      AND g.is_active = true
  )`;

  /**
   * A telephone number on the child's own emergency-contact fields.
   *
   * This is the second way a child is reachable, and the queue missed it
   * entirely. A guardian link names another MEMBER and hands them the child's
   * record, so it can only describe an adult who has a login here. A child
   * whose mother attends a different church cannot have one, however complete
   * her details are on file, so that child was flagged in red permanently and
   * no action available to a Safeguarding Lead would ever clear the row. A
   * queue that cannot be worked to zero is a queue that stops being read.
   *
   * The test is the NUMBER, not the name. A name with nobody to ring is not a
   * contact, and treating it as one would close the row on a child the branch
   * still cannot reach. `TRIM` because an empty-ish string is what a form
   * leaves behind, and the column is merely nullable.
   */
  const hasContactNumber = sql`COALESCE(TRIM(${members.emergencyContactPhone}), '') <> ''`;

  /**
   * Built once and shared by the page and the count, rather than written out
   * twice. The two conditions must be the same condition: a count over a
   * different predicate than the rows is a total that describes a population
   * nobody is looking at.
   */
  const queueConditions = [
    eq(members.homeBranchId, branchId),
    eq(members.isActive, true),
    // is a protected minor
    or(
      eq(members.memberType, 'child'),
      sql`${members.dateOfBirth} > (CURRENT_DATE - INTERVAL '${sql.raw(String(MINOR_AGE_THRESHOLD))} years')`,
    ),
    sql`NOT ${hasLiveGuardian}`,
    sql`NOT ${hasContactNumber}`,
  ];

  const rows = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      dateOfBirth: members.dateOfBirth,
      homeBranchId: members.homeBranchId,
      branchName: branches.branchName,
      // Half-recorded contacts. A child WITH a number is not in this queue, so
      // a name here always means there is somebody to ask for and no way to
      // ring them. Finding the number is a different job from finding a
      // guardian and the screen should not make the reader guess which.
      emergencyContactName: members.emergencyContactName,
      // Links that exist regardless of whether the adult is still active. This
      // separates "nobody was ever named" from "everyone named has been
      // deactivated" — different safeguarding problems with different actions.
      linkedGuardianCount: sql<number>`(
        SELECT COUNT(*)::int FROM member_guardians mg
        WHERE mg.member_id = ${members.id} AND mg.is_active = true
      )`,
      guardianNames: sql<string | null>`(
        SELECT string_agg(
                 TRIM(g.first_name || ' ' || COALESCE(g.last_name, '')),
                 ', ' ORDER BY mg.is_primary DESC, g.last_name
               )
        FROM member_guardians mg
        JOIN members g ON g.id = mg.guardian_member_id
        WHERE mg.member_id = ${members.id} AND mg.is_active = true
      )`,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(and(...queueConditions))
    .orderBy(members.lastName, members.firstName)
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);

  /**
   * Counted over the same condition, with no window.
   *
   * The queue is branch-scoped and should be worked down, but nothing makes
   * a branch work it, so it accumulates. It used to be returned whole and
   * the screen rendered every row without a total anywhere, which means a
   * Safeguarding Lead reading fifty children had no way to tell whether
   * fifty was all of them. The count is what makes the page honest.
   */
  const [total] = await db
    .select({ value: count() })
    .from(members)
    .where(and(...queueConditions));

  const data = rows.map((r) => ({
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    dateOfBirth: r.dateOfBirth,
    homeBranchId: r.homeBranchId,
    branchName: r.branchName,
    guardianStatus: (Number(r.linkedGuardianCount) === 0 ? 'none' : 'inactive') as
      | 'none'
      | 'inactive',
    guardianNames: r.guardianNames,
    emergencyContactName: r.emergencyContactName,
  }));

  return paginatedResponse(data, total?.value ?? 0, query.page, query.limit);
}

// ── Dormant minor review (#4 Phase B) ─────────────────────
//
// Minors can't be silently archived — every archive decision needs an
// explicit Safeguarding Lead approval and an audit trail. listDormantMinors
// surfaces children with no recent review (or no review at all) for the SG
// Lead UI to act on; reviewMinor records the decision.

const DORMANT_MINOR_DAYS = 60;        // shell creation older than this
const MINOR_REVIEW_RECHECK_DAYS = 90; // re-prompt after this many days

/**
 * List minors who need Safeguarding Lead review: memberType='child' shells
 * that are dormant (created >60 days ago) and either never reviewed or last
 * reviewed >90 days ago. Children left active stay surfaced until the SG Lead
 * decides — there is no silent expiry.
 */
export async function listDormantMinors(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; page: number; limit: number },
) {
  const branchId = query.branchId ?? auth.branchId;

  // A safeguarding surface, so it takes a safeguarding grant scoped to the
  // branch being asked about. It used to accept an UNSCOPED `branch:read`,
  // which let a branch admin of any branch list any other branch's minors.
  if (!authHasCapability(auth, 'safeguarding:read', { kind: 'branch', id: branchId })) {
    throw new ForbiddenError('You need safeguarding access to view this list');
  }

  const reviewer = alias(members, 'reviewer');
  const rows = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      dateOfBirth: members.dateOfBirth,
      createdAt: members.createdAt,
      safeguardingReviewedAt: members.safeguardingReviewedAt,
      lastDecision: members.safeguardingArchiveDecision,
      reviewerFirstName: reviewer.firstName,
      reviewerLastName: reviewer.lastName,
    })
    .from(members)
    .leftJoin(reviewer, eq(members.safeguardingReviewedBy, reviewer.id))
    .where(
      and(
        eq(members.homeBranchId, branchId),
        eq(members.isActive, true),
        eq(members.memberType, 'child'),
        sql`${members.createdAt} < NOW() - INTERVAL '${sql.raw(String(DORMANT_MINOR_DAYS))} days'`,
        or(
          sql`${members.safeguardingReviewedAt} IS NULL`,
          sql`${members.safeguardingReviewedAt} < NOW() - INTERVAL '${sql.raw(String(MINOR_REVIEW_RECHECK_DAYS))} days'`,
        ),
      ),
    )
    .orderBy(members.createdAt)
    .limit(query.limit)
    .offset((query.page - 1) * query.limit);

  // Counted over the same condition with no window, for the same reason as
  // the unguarded queue above: a review list with no total cannot tell a
  // Safeguarding Lead whether they have seen every child on it.
  const [total] = await db
    .select({ value: count() })
    .from(members)
    .where(
      and(
        eq(members.homeBranchId, branchId),
        eq(members.isActive, true),
        eq(members.memberType, 'child'),
        sql`${members.createdAt} < NOW() - INTERVAL '${sql.raw(String(DORMANT_MINOR_DAYS))} days'`,
        or(
          sql`${members.safeguardingReviewedAt} IS NULL`,
          sql`${members.safeguardingReviewedAt} < NOW() - INTERVAL '${sql.raw(String(MINOR_REVIEW_RECHECK_DAYS))} days'`,
        ),
      ),
    );

  const data = (rows as Array<{
    id: string;
    firstName: string;
    lastName: string;
    dateOfBirth: string | null;
    createdAt: Date | string;
    safeguardingReviewedAt: Date | string | null;
    lastDecision: string | null;
    reviewerFirstName: string | null;
    reviewerLastName: string | null;
  }>).map((r) => ({
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    dateOfBirth: r.dateOfBirth,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    lastReviewedAt: r.safeguardingReviewedAt
      ? (r.safeguardingReviewedAt instanceof Date
          ? r.safeguardingReviewedAt.toISOString()
          : String(r.safeguardingReviewedAt))
      : null,
    lastDecision: r.lastDecision as 'active' | 'archived' | null,
    lastReviewerName:
      r.reviewerFirstName ? `${r.reviewerFirstName} ${r.reviewerLastName ?? ''}`.trim() : null,
  }));

  return paginatedResponse(data, total?.value ?? 0, query.page, query.limit);
}

/**
 * Record a Safeguarding Lead's decision on a dormant minor:
 *   'active'   → mark still-active; the row stays but won't resurface for
 *                another MINOR_REVIEW_RECHECK_DAYS days.
 *   'archived' → soft-delete the row (isActive=false). Reversible by admin.
 *
 * Both branches stamp safeguarding_reviewed_at/by + the decision so the audit
 * trail captures who made the call and when.
 */
export async function reviewMinor(
  db: Database,
  auth: AuthContext,
  memberId: string,
  decision: 'active' | 'archived',
) {
  // Load the row to check it's actually a minor in scope.
  const [row] = await db
    .select({
      id: members.id,
      memberType: members.memberType,
      homeBranchId: members.homeBranchId,
      isActive: members.isActive,
    })
    .from(members)
    .where(eq(members.id, memberId));

  if (!row) throw new NotFoundError('Member not found');
  if (row.memberType !== 'child') {
    throw new ForbiddenError('reviewMinor only applies to memberType="child"');
  }
  if (!row.isActive) {
    throw new ConflictError('Member is already inactive');
  }

  // This archives a child's record, so it takes `safeguarding:write` scoped to
  // the child's own branch. It used to accept an UNSCOPED `branch:read`, which
  // let a branch admin of any branch archive a minor in any other.
  if (!authHasCapability(auth, 'safeguarding:write', { kind: 'branch', id: row.homeBranchId })) {
    throw new ForbiddenError('You need safeguarding access for this branch');
  }

  const [updated] = await db
    .update(members)
    .set({
      safeguardingReviewedAt: new Date(),
      safeguardingReviewedBy: auth.memberId,
      safeguardingArchiveDecision: decision,
      isActive: decision === 'archived' ? false : true,
      updatedAt: sql`NOW()`,
    })
    .where(eq(members.id, memberId))
    .returning();

  return updated;
}

// ── Guardian links ─────────────────────────────────────────
//
// The resolution path for `listUnguardedMinors`. Until these existed that list
// reported a safeguarding problem nobody could fix: the only writes to
// `member_guardians` were `createMemberShell` (always a brand-new member) and
// the first-time-visitor form, which is gated to subjects the submission itself
// minted. A child already on the roll could not be given a guardian at all.
//
// Both operations take `safeguarding:write` scoped to the SUBJECT's home
// branch, because writing a guardian link IS the access-control decision:
// `hasHealthRecordAccess` grants on `guardedMemberIds.has(member.id)`, so
// whoever creates the link is handing that adult the child's unredacted
// directory row plus read AND write on their health record. That belongs with
// safeguarding authority rather than general branch administration — a
// BranchAdmin holds `branch:write` and must not be able to give anybody access
// to a child's health record. It also keeps reading and acting symmetric:
// `listUnguardedMinors` is gated on `safeguarding:read`, so acting on what it
// shows takes `safeguarding:write`.
//
// Scope resolves from the subject's own `homeBranchId`, never `auth.branchId`
// or the URL — the same rule `reviewMinor` and `loadMemberForSafeguarding`
// follow.

/**
 * Load the guarded member and authorise the caller against THEIR branch.
 * Shared by attach and detach so the two cannot drift apart on the gate.
 */
async function loadGuardianLinkSubject(db: Database, auth: AuthContext, memberId: string) {
  const [subject] = await db
    .select({
      id: members.id,
      homeBranchId: members.homeBranchId,
      memberType: members.memberType,
      dateOfBirth: members.dateOfBirth,
      isActive: members.isActive,
    })
    .from(members)
    .where(eq(members.id, memberId));

  if (!subject || !subject.isActive) throw new NotFoundError('Member not found');

  if (
    !authHasCapability(auth, 'safeguarding:write', {
      kind: 'branch',
      id: subject.homeBranchId,
    })
  ) {
    throw new ForbiddenError('You need safeguarding access for this branch');
  }

  return subject;
}

/**
 * Who currently guards this member.
 *
 * Without this the detach endpoint was unreachable by construction: removing a
 * guardian takes that guardian's member id, and nothing in either client could
 * discover it. The unguarded queue carries a comma-joined string of names, and
 * a name is not an id.
 *
 * Note the deliberate asymmetry with the two writes. They gate on
 * `safeguarding:write` over the subject's branch and nothing else, so a parent
 * cannot add a second guardian to their own child; self-asserted guardianship
 * over somebody else's record is the attack this feature has to refuse. The
 * READ goes through `loadMemberForSafeguarding`, which also admits an active
 * guardian of the subject, so a mother can see that the father is linked too.
 * That widens nothing: she already holds the child's whole record.
 *
 * Two different "inactive"s meet here and only one of them filters. A link
 * that was DETACHED is revoked and is left out; nobody needs a list of adults
 * who used to hold a child's record, and the audit trail keeps that. A live
 * link whose ADULT has since been deactivated stays in, carrying
 * `guardianIsActive: false`, because that is exactly what the queue reports as
 * `guardianStatus: 'inactive'` and a screen that dropped those rows would show
 * an empty guardian list beside a chip naming two people.
 */
export async function listGuardians(
  db: Database,
  auth: AuthContext,
  memberId: string,
): Promise<MemberGuardianLink[]> {
  await loadMemberForSafeguarding(db, memberId, auth, 'safeguarding:read');

  const guardian = alias(members, 'guardian_member');
  const guardianBranch = alias(branches, 'guardian_branch');

  const rows = await db
    .select({
      id: memberGuardians.id,
      memberId: memberGuardians.memberId,
      guardianMemberId: memberGuardians.guardianMemberId,
      guardianFirstName: guardian.firstName,
      guardianLastName: guardian.lastName,
      guardianPhotoUrl: guardian.photoUrl,
      guardianBranchName: guardianBranch.branchName,
      guardianIsActive: guardian.isActive,
      relationship: memberGuardians.relationship,
      isPrimary: memberGuardians.isPrimary,
      // No telephone number and no email, on purpose. A guardian link is
      // branch-independent, so this row can name an adult at a branch the
      // reader holds nothing over; carrying their direct line here would hand
      // out a member's contact details through a screen about somebody else.
      // The number to ring in an emergency is on the CHILD's own record.
    })
    .from(memberGuardians)
    .innerJoin(guardian, eq(memberGuardians.guardianMemberId, guardian.id))
    .innerJoin(guardianBranch, eq(guardian.homeBranchId, guardianBranch.id))
    .where(and(eq(memberGuardians.memberId, memberId), eq(memberGuardians.isActive, true)))
    .orderBy(guardian.lastName, guardian.firstName);

  return rows as MemberGuardianLink[];
}

/**
 * Attach an existing member as a guardian of an existing member.
 */
export async function attachGuardian(
  db: Database,
  auth: AuthContext,
  memberId: string,
  input: { guardianMemberId: string; relationship?: string; isPrimary?: boolean },
  ctx?: RequestContext,
) {
  const subject = await loadGuardianLinkSubject(db, auth, memberId);

  // Guardianship is only a modelled concept for protected minors, and every
  // other write path mints a child or a baby. Allowing an adult subject would
  // let a safeguarding holder give a third party standing access to an adult
  // member's health record — `hasHealthRecordAccess` grants on the guardian
  // link without checking minor status. Guardianship over a vulnerable adult
  // would need its own consent story; it is not this feature.
  if (!isMinorMember(subject)) {
    throw new ValidationError('A guardian can only be attached to a member under 16');
  }

  // `linkGuardians` drops a self-link silently, which is right for a form
  // capture (one bad field must not sink the whole submission) and wrong for an
  // explicit request, which would report success for something it did not do.
  // The `member_id <> guardian_member_id` CHECK would refuse it regardless.
  if (input.guardianMemberId === memberId) {
    throw new ValidationError('A member cannot be their own guardian');
  }

  const [guardian] = await db
    .select({
      id: members.id,
      memberType: members.memberType,
      dateOfBirth: members.dateOfBirth,
      isActive: members.isActive,
    })
    .from(members)
    .where(eq(members.id, input.guardianMemberId));

  if (!guardian || !guardian.isActive) throw new NotFoundError('Guardian not found');

  // A minor cannot carry responsibility for another minor, and the link would
  // hand one child sight of another child's health record.
  if (isMinorMember(guardian)) {
    throw new ValidationError('A member under 16 cannot be a guardian');
  }

  // The guardian is deliberately NOT required to share the subject's branch.
  // Guardian access is branch-independent by design (see `hasHealthRecordAccess`)
  // so a parent who attends another branch still reaches their own child. The
  // authority check is on the SUBJECT's branch, because the subject's record is
  // what is being opened up.

  const [existing] = await db
    .select({ id: memberGuardians.id })
    .from(memberGuardians)
    .where(
      and(
        eq(memberGuardians.memberId, memberId),
        eq(memberGuardians.guardianMemberId, input.guardianMemberId),
        eq(memberGuardians.isActive, true),
      ),
    );

  // Without this the partial unique index makes `onConflictDoNothing` a no-op
  // and the caller is told the link was created.
  if (existing) {
    throw new ConflictError('That member is already an active guardian of this member');
  }

  // One primary per member, enforced by `uq_member_guardians_primary`. Promote
  // by demoting: taking over as first contact is an explicit instruction, so
  // stand the previous primary down rather than letting the index reject the
  // insert (which `onConflictDoNothing` would hide). The old link stays active
  // — only its primacy moves.
  if (input.isPrimary === true) {
    await db
      .update(memberGuardians)
      .set({ isPrimary: false, updatedAt: sql`NOW()` })
      .where(
        and(
          eq(memberGuardians.memberId, memberId),
          eq(memberGuardians.isPrimary, true),
          eq(memberGuardians.isActive, true),
        ),
      );
  }

  await linkGuardians(db, memberId, [
    {
      memberId: input.guardianMemberId,
      relationship: input.relationship ?? null,
      // Explicit, so `linkGuardians` does not default a lone link to primary.
      isPrimary: input.isPrimary === true,
    },
  ]);

  const [link] = await db
    .select({
      id: memberGuardians.id,
      memberId: memberGuardians.memberId,
      guardianMemberId: memberGuardians.guardianMemberId,
      relationship: memberGuardians.relationship,
      isPrimary: memberGuardians.isPrimary,
      isActive: memberGuardians.isActive,
    })
    .from(memberGuardians)
    .where(
      and(
        eq(memberGuardians.memberId, memberId),
        eq(memberGuardians.guardianMemberId, input.guardianMemberId),
        eq(memberGuardians.isActive, true),
      ),
    );

  // Awaited, not handed to `ctx.waitUntil`. The Postgres client is per-request
  // inside an AsyncLocalStorage scope, so a deferred write either throws or
  // does I/O on a socket the request no longer owns, and the row vanishes.
  // This is the first mutation in the system that grants access to a child's
  // record; it does not get to be best-effort.
  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.GuardianLinked,
    outcome: AuditOutcome.Success,
    targetType: 'member_guardian',
    targetId: link?.id,
    metadata: {
      guardedMemberId: memberId,
      guardianMemberId: input.guardianMemberId,
      branchId: subject.homeBranchId,
      isPrimary: input.isPrimary === true,
      ...(input.relationship ? { relationship: input.relationship } : {}),
    },
    ...(ctx && { ctx }),
  });

  return link ?? null;
}

/**
 * Deactivate a guardian link. Removing a guardian REVOKES that person's access
 * to the child's record, so it is as much a safeguarding decision as granting
 * it and takes the same capability.
 */
export async function detachGuardian(
  db: Database,
  auth: AuthContext,
  memberId: string,
  guardianMemberId: string,
  ctx?: RequestContext,
) {
  // Note the asymmetry with attach: detach does NOT require the subject to be
  // a minor. A link that should not exist — over an adult, or left behind by
  // older data — has to be removable, and refusing to clean it up because of
  // the subject's age would strand exactly the rows most worth removing.
  const subject = await loadGuardianLinkSubject(db, auth, memberId);

  const [link] = await db
    .select({ id: memberGuardians.id, isPrimary: memberGuardians.isPrimary })
    .from(memberGuardians)
    .where(
      and(
        eq(memberGuardians.memberId, memberId),
        eq(memberGuardians.guardianMemberId, guardianMemberId),
        eq(memberGuardians.isActive, true),
      ),
    );

  if (!link) throw new NotFoundError('Guardian link not found');

  // Deactivate, never delete. Grant resolution filters on `isActive`
  // (`getViewerGuardedMemberIds`), so flipping the flag is what actually
  // revokes access — and destroying the record of who once had sight of a
  // child's data is the opposite of what a safeguarding audit needs.
  const [updated] = await db
    .update(memberGuardians)
    .set({ isActive: false, isPrimary: false, updatedAt: sql`NOW()` })
    .where(eq(memberGuardians.id, link.id))
    .returning();

  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.GuardianUnlinked,
    outcome: AuditOutcome.Success,
    targetType: 'member_guardian',
    targetId: link.id,
    metadata: {
      guardedMemberId: memberId,
      guardianMemberId,
      branchId: subject.homeBranchId,
      wasPrimary: link.isPrimary,
    },
    ...(ctx && { ctx }),
  });

  return updated ?? null;
}

// ── CSV Import / Export ────────────────────────────────────

function parseCSVLine(line: string): string[] {
  const values: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      values.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  values.push(current.trim());
  return values;
}

/**
 * CSV gives absent values as empty strings. Drop them so Zod's `.optional()`
 * applies rather than failing an empty cell against `.uuid()` / `.email()`.
 */
function stripBlanks(row: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(row)) {
    if (v !== '') out[k] = v;
  }
  return out;
}

export async function importMembers(
  db: Database,
  csvText: string,
  auth: AuthContext,
): Promise<{ imported: number; errors: string[] }> {
  const lines = csvText.trim().split('\n');
  if (lines.length < 2) throw new ValidationError('CSV must have a header row and at least one data row');

  const headers = parseCSVLine(lines[0]!);
  const errors: string[] = [];
  let imported = 0;

  for (let i = 1; i < lines.length; i++) {
    const rawLine = lines[i]!.trim();
    if (!rawLine) continue;

    try {
      const values = parseCSVLine(rawLine);
      const row: Record<string, string> = {};
      headers.forEach((h, idx) => {
        row[h] = values[idx] ?? '';
      });

      // Every cell used to go through untouched — the route carried no
      // validator and the service read `row['systemRole']` and
      // `row['homeBranchId']` straight into the insert. Validate the row
      // against the same shape rules the single-create route enforces, and
      // report failures per row so one bad line doesn't sink the file.
      const parsed = importMemberRowSchema.safeParse(stripBlanks(row));
      if (!parsed.success) {
        errors.push(`Row ${i + 1}: ${parsed.error.issues.map((is) => is.message).join('; ')}`);
        continue;
      }
      const data = parsed.data;

      await createMember(
        db,
        {
          firstName: data.firstName,
          lastName: data.lastName,
          email: data.email,
          // A blank column still falls back to the importer's own branch.
          // A named one is honoured only if they have authority over it —
          // `createMember` checks, and throws into the per-row catch below.
          homeBranchId: data.homeBranchId ?? auth.branchId,
          ...(data.phone ? { phone: data.phone } : {}),
          ...(data.gender ? { gender: data.gender } : {}),
          ...(data.dateOfBirth ? { dateOfBirth: data.dateOfBirth } : {}),
          ...(data.middleName ? { middleName: data.middleName } : {}),
          ...(data.address ? { address: data.address } : {}),
          ...(data.city ? { city: data.city } : {}),
          ...(data.postalCode ? { postalCode: data.postalCode } : {}),
          ...(data.emergencyContactName ? { emergencyContactName: data.emergencyContactName } : {}),
          ...(data.emergencyContactPhone ? { emergencyContactPhone: data.emergencyContactPhone } : {}),
          ...(data.emergencyContactRelationship
            ? { emergencyContactRelationship: data.emergencyContactRelationship }
            : {}),
          // No systemRole. A `systemRole` column in the CSV is ignored, not
          // obeyed — it used to let an importer mint admins in bulk.
        },
        auth,
      );
      imported++;
    } catch (err) {
      errors.push(`Row ${i + 1}: ${err instanceof Error ? err.message : 'Unknown error'}`);
    }
  }

  return { imported, errors };
}

function escapeCSV(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s.includes(',') || s.includes('"') || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
}

/**
 * The branches this caller actually holds `branch:write` on.
 *
 * `auth.branchId` is the ACTIVE branch, not the authority branch:
 * `getActiveBranchId` returns `secondaryBranchId` whenever the member is at
 * their secondary branch. Anything that filters on it is asking "where are
 * they standing", when the question is "what may they touch" — and for an
 * export those differ in the dangerous direction, handing a branch admin
 * toggled to a secondary branch that branch's roll.
 *
 * Candidates come from the grants themselves and are then put through the one
 * matcher, so the role→capability mapping is never restated here. A
 * church-scoped grant names no branch and so contributes no candidate, which
 * is right: no church role carries `branch:write`.
 */
function branchesCallerCanWrite(auth: AuthContext): string[] {
  const candidates = new Set<string>();
  for (const grant of auth.grants ?? []) {
    if (grant.scope.kind === 'branch') candidates.add(grant.scope.id);
    if (grant.branchId) candidates.add(grant.branchId);
  }
  return [...candidates].filter((id) =>
    authHasCapability(auth, 'branch:write', { kind: 'branch', id }),
  );
}

export async function exportMembersCsv(
  db: Database,
  auth: AuthContext,
  ctx?: RequestContext,
): Promise<string> {
  let scopeCondition: SQL | undefined;
  if (auth.systemRole !== 'admin') {
    const writable = branchesCallerCanWrite(auth);
    if (writable.length === 0) {
      throw new ForbiddenError('You have no branch to export');
    }
    scopeCondition = inArray(members.homeBranchId, writable);
  }

  const rows = await db
    .select({
      // id / homeBranchId / memberType are not exported — they are what the
      // redaction below keys off. Without them every row went out raw.
      id: members.id,
      homeBranchId: members.homeBranchId,
      memberType: members.memberType,
      firstName: members.firstName,
      lastName: members.lastName,
      email: members.email,
      phone: members.phone,
      gender: members.gender,
      dateOfBirth: members.dateOfBirth,
      address: members.address,
      city: members.city,
      branchName: branches.branchName,
      membershipDate: members.membershipDate,
      emergencyContactName: members.emergencyContactName,
      emergencyContactPhone: members.emergencyContactPhone,
      emergencyContactRelationship: members.emergencyContactRelationship,
      systemRole: members.systemRole,
      approvalStatus: members.approvalStatus,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(and(eq(members.isActive, true), ...(scopeCondition ? [scopeCondition] : [])))
    .orderBy(members.lastName, members.firstName);

  // The export carried NO redaction at all, so a minor's date of birth and
  // emergency contacts left through the CSV even where the directory would
  // have nulled them. Run every row through the same gate the screen uses —
  // the file must never be more generous than the page it came from.
  const guardedMemberIds = await getViewerGuardedMemberIds(db, auth);
  const redacted = rows.map((row) =>
    applyMinorProtection(row, hasDirectoryAccess(auth, row, guardedMemberIds)),
  );

  const headers = [
    'firstName', 'lastName', 'email', 'phone', 'gender', 'dateOfBirth',
    'address', 'city', 'branchName', 'membershipDate', 'emergencyContactName',
    'emergencyContactPhone', 'emergencyContactRelationship', 'systemRole', 'approvalStatus',
  ];

  const lines = [
    headers.join(','),
    ...redacted.map((r) => headers.map((h) => escapeCSV((r as Record<string, unknown>)[h])).join(',')),
  ];

  // A bulk read of the directory is the single highest-value exfiltration path
  // in the system — one request, every member the caller can reach, children
  // included. Article 33 gives 72 hours to decide whether a breach needs
  // reporting, and that decision needs to know who pulled the file and how
  // much of it. Before this, the export left no trace whatsoever.
  //
  // Awaited, not deferred: the Postgres client is per-request inside an
  // AsyncLocalStorage scope, so a `ctx.waitUntil` write either throws or does
  // I/O on a socket the request no longer owns, and the row vanishes.
  //
  // The metadata counts rows and names the scope. It deliberately does not
  // record WHICH members, nor any field value — that would make the audit log
  // a second copy of the directory under a different retention period.
  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.MemberExported,
    outcome: AuditOutcome.Success,
    targetType: 'member_directory',
    metadata: {
      rowCount: redacted.length,
      scope: auth.systemRole === 'admin' ? 'all_branches' : 'granted_branches',
      ...(auth.systemRole === 'admin' ? {} : { branchIds: branchesCallerCanWrite(auth) }),
      format: 'csv',
    },
    ...(ctx && { ctx }),
  });

  return lines.join('\n');
}

export async function switchActiveBranch(
  db: Database,
  auth: AuthContext,
  memberId: string,
  secrets: AuthSecrets,
): Promise<SwitchActiveBranchResponse> {
  // Only the member themselves can toggle their active branch
  if (auth.memberId !== memberId) {
    throw new ForbiddenError('You can only switch your own active branch');
  }

  const [member] = await db
    .select({
      id: members.id,
      homeBranchId: members.homeBranchId,
      secondaryBranchId: members.secondaryBranchId,
      isAtSecondaryBranch: members.isAtSecondaryBranch,
      systemRole: members.systemRole,
      email: members.email,
      tokenVersion: members.tokenVersion,
      activeRole: sql<string>`${auth.activeRole}`,
    })
    .from(members)
    .where(and(eq(members.id, memberId), eq(members.isActive, true)));

  if (!member) throw new NotFoundError('Member not found');

  if (!member.secondaryBranchId) {
    throw new ValidationError('No secondary branch assigned to this member');
  }

  const nextIsAtSecondary = !member.isAtSecondaryBranch;

  await db
    .update(members)
    .set({ isAtSecondaryBranch: nextIsAtSecondary, updatedAt: sql`NOW()` })
    .where(eq(members.id, memberId));

  const activeBranchId = getActiveBranchId({
    homeBranchId: member.homeBranchId,
    secondaryBranchId: member.secondaryBranchId,
    isAtSecondaryBranch: nextIsAtSecondary,
  });

  const authContext: AuthContext = {
    memberId: member.id,
    email: member.email,
    systemRole: member.systemRole as AuthContext['systemRole'],
    branchId: activeBranchId,
    // The branch they BELONG to, which switching does not move. Setting this
    // to `activeBranchId` would mean a member who toggles themselves over to
    // their second branch loses sight of their own, which is the thing the
    // home branch was added to stop.
    homeBranchId: member.homeBranchId,
    activeRole: auth.activeRole,
    branchSystemAdminBranchIds: auth.branchSystemAdminBranchIds,
    branchDataAdminBranchIds: auth.branchDataAdminBranchIds,
    // RBAC Phase 1: grants live outside the JWT; populated per-request.
    grants: [],
  };

  // The member's CURRENT generation, not the default. Minting a generation
  // zero token here for somebody on a later generation would sign them out on
  // their next refresh for doing nothing but switching branch.
  const tokens = await generateTokenPair(authContext, secrets, true, member.tokenVersion);

  return { tokens, isAtSecondaryBranch: nextIsAtSecondary, activeBranchId };
}

/**
 * Remove another member's second factor, as an administrator.
 *
 * This is the recovery path for the one failure the TOTP design cannot
 * recover from on its own: a member who has lost the phone holding their
 * authenticator AND never saved their backup codes. Without it they are
 * locked out permanently, and `docs/security/key-management.md` §9 already
 * described an admin doing this long before anything could.
 *
 * It is a sharp power, so three things are true of it by construction:
 *
 *   - `requireRole('admin')` gates it, not a capability. Removing someone's
 *     second factor is a bigger move than granting them a role, and the
 *     branch-level grant holders who can do the latter should not get this
 *     by inheritance.
 *   - The member is emailed. They cannot consent at the time - being locked
 *     out is the premise - so the notification is the only thing that reaches
 *     them if the reset was not legitimate. It is sent before this function
 *     returns, not queued behind a digest.
 *   - It is audited, including when there was nothing to remove.
 *
 * Stripping a second factor is exactly what an attacker who had taken over an
 * admin account would do before taking over a leader's. The alarm and the
 * record are therefore part of the feature, not decoration on it.
 *
 * **It also ends their existing sessions.** `revokeSessions` bumps the
 * member's token version, which strands every refresh token already minted.
 * An access token already issued keeps working until it expires, at most
 * fifteen minutes, because checking the version on every request would mean
 * a database read per request.
 */
export async function resetMemberMfa(
  db: Database,
  auth: AuthContext,
  memberId: string,
  ctx?: RequestContext,
): Promise<{ hadFactor: boolean }> {
  const [member] = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      isActive: members.isActive,
    })
    .from(members)
    .where(eq(members.id, memberId))
    .limit(1);

  if (!member || !member.isActive) throw new NotFoundError('Member not found');

  // Asked before removing, so the audit row can say which of the two
  // happened. "Nothing to remove" is worth recording: an admin who resets an
  // account that never had a factor is either confused or fishing, and a log
  // that only kept successes could not tell those apart from nothing at all.
  const hadFactor = await hasConfirmedFactor(db, memberId);

  await disableMfa(db, memberId);

  // End their sessions too. The premise of this endpoint is that the member
  // has lost the device holding their authenticator, and "lost" covers
  // "somebody else has it". Removing the factor while leaving a live session
  // on that device would hand the finder an account with one lock fewer.
  await revokeSessions(db, memberId);

  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.MfaReset,
    outcome: AuditOutcome.Success,
    targetType: 'member',
    targetId: memberId,
    // Never any part of the secret. A row carrying it would hand a reader the
    // factor it describes destroying.
    metadata: { outcome: hadFactor ? 'removed' : 'nothing-to-remove' },
    ...(ctx && { ctx }),
  });

  if (hadFactor) {
    try {
      // No actor lookup: the mail no longer names the administrator who did
      // this. See the note above `SecurityRoleGrantedPayload`. The audit row
      // written above carries `auth.memberId`, which is where the answer lives
      // for anyone entitled to ask.
      await dispatchNotification(db, {
        eventType: NotificationEventType.SecurityMfaReset,
        recipientMemberIds: [memberId],
        subjectType: 'member',
        subjectId: memberId,
        payload: {
          occurredAt: new Date(),
          setupUrl: `${process.env['FRONTEND_URL'] ?? 'http://localhost:3002'}/profile/settings/security`,
        },
      });
    } catch {
      // dispatchNotification logs its own failures. Swallowed so a mail
      // outage cannot leave a locked-out member still locked out: the audit
      // row above is already written, which is the part that must not be lost.
    }
  }

  return { hadFactor };
}
