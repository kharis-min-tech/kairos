import { eq, and, or, count, sql, exists, gte, desc } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { authHasCapability } from '../lib/grants';
import {
  fellowships,
  fellowshipMembers,
  fellowshipMeetings,
  fellowshipMeetingAttendance,
  memberFollowups,
  fellowshipJoinRequests,
  members,
  branches,
  newBelieverEnrollments,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  ValidationError,
  sendJoinRequestReceivedEmail,
  sendJoinRequestApprovedEmail,
  sendJoinRequestRejectedEmail,
  logger,
  paginatedResponse,
} from '@kairos/utils';
import { enforceScopeAllows } from '../lib/scope';
import {
  endBranchAssignmentsOnGroupJoin,
  endFellowshipAssignmentsOnLeave,
} from '../followups/handoff-service';
import { syncFellowshipLeaderGrants } from '../lib/role-sync';
import { authHasAnyCapability, directoryBranch, holdsBranchGrant, ANY_SCOPE } from '../lib/grants';
import { dispatchNotification } from '../notifications/service';
import {
  resolveBranchAuthority,
  resolveFellowshipLeaders,
} from '../notifications/recipients';
import { NotificationEventType } from '@kairos/types';
import type { ListMeetingsQuery } from './schemas';

function joinRequestPortalUrl(fellowshipId: string): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/fellowships/${fellowshipId}`;
}

function enforceBranchScope(auth: AuthContext, branchId: string) {
  if (branchId === auth.branchId) return;
  // Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability over ANY branch, so a
  // grant over one branch passed this check for every other one. A grant is
  // effective only where it was granted; the model is attendance/service.ts.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return;
  throw new ForbiddenError('You can only access fellowships in your branch');
}

/**
 * Gate writes that require fellowship leadership.
 *
 * Three ways through, in order: a platform admin (`systemRole === 'admin'`,
 * short-circuited inside the matcher); a caller holding `branch:read` over
 * THIS fellowship's branch; or the fellowship's own lead / co-lead.
 *
 * There is no longer a "pastors always pass" tier — `systemRole` is
 * `'admin' | 'member'` and pastoral authority arrives as a grant like any
 * other. `enforceScopeAllows` on the lead path is dormant: nothing mints
 * `auth.scope` since the role switcher was removed, so it is a no-op kept
 * alive by tests that construct a scope by hand.
 */
function enforceLeaderOrAbove(
  auth: AuthContext,
  fellowship: { id: string; branchId: string; leaderId: string | null; coLeaderId: string | null },
) {
  // Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability over ANY branch, so a
  // grant over one branch passed this check for every other one. A grant is
  // effective only where it was granted; the model is attendance/service.ts.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId })) return;
  if (
    authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read') &&
    (fellowship.leaderId === auth.memberId || fellowship.coLeaderId === auth.memberId)
  ) {
    enforceScopeAllows(auth, 'fellowship', fellowship.id);
    return;
  }
  throw new ForbiddenError('Only fellowship leaders or above can perform this action');
}

/**
 * Gate a branch-tier write on the branch it actually targets.
 *
 * Called AFTER the row is loaded, because the target branch is a fact about
 * the row. That reorders one error: an id that does not exist now answers 404
 * where it used to answer 403. The disclosure is bounded — the route's own
 * `requireCapability('branch:write', ANY_SCOPE)` already turns away a caller who can
 * write to no branch at all, so the only caller who reaches the 404 is one
 * who administers some branch — and the alternative, a scope-less check
 * before the load, is the bug this sweep exists to remove.
 */
function enforceBranchWrite(auth: AuthContext, branchId: string) {
  if (!authHasCapability(auth, 'branch:write', { kind: 'branch', id: branchId })) {
    throw new ForbiddenError('You can only manage fellowships in a branch you administer');
  }
}

// ── Fellowship CRUD ────────────────────────────────────────

export async function listFellowships(
  db: Database,
  auth: AuthContext,
  query: { page: number; limit: number; fellowshipType?: string; branchId?: string; memberId?: string },
) {
  const conditions = [eq(fellowships.isActive, true)];

  // One branch at a time, and the caller chooses which. See
  // `directoryBranch` for the table; the short version is that a Branch Data
  // Admin for Chatham whose home is Bristol gets Bristol by default and
  // Chatham when they ask for it, and never the two pooled together.
  const target = directoryBranch(auth, 'branch:read', query.branchId);
  if (target === null) {
    throw new ForbiddenError('You can only browse fellowships in your own branch or one you administer');
  }
  if (target !== 'all') {
    conditions.push(eq(fellowships.branchId, target));
  }

  // Leaders see only fellowships they lead or co-lead. Gated on holding no
  // branch grant at all, because a grant-holder who also leads a fellowship
  // holds the wider read of the two and narrowing them to their own group
  // would be a downgrade.
  if (
    !holdsBranchGrant(auth, 'branch:read') &&
    authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read')
  ) {
    conditions.push(
      or(
        eq(fellowships.leaderId, auth.memberId),
        eq(fellowships.coLeaderId, auth.memberId),
      )!,
    );
  }

  if (query.fellowshipType) {
    conditions.push(eq(fellowships.fellowshipType, query.fellowshipType));
  }

  if (query.memberId) {
    conditions.push(
      exists(
        db
          .select({ one: sql`1` })
          .from(fellowshipMembers)
          .where(
            and(
              eq(fellowshipMembers.fellowshipId, fellowships.id),
              eq(fellowshipMembers.memberId, query.memberId),
              eq(fellowshipMembers.isActive, true),
            ),
          ),
      ),
    );
  }

  const where = and(...conditions);
  const offset = (query.page - 1) * query.limit;

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: fellowships.id,
        fellowshipName: fellowships.fellowshipName,
        branchId: fellowships.branchId,
        branchName: branches.branchName,
        fellowshipType: fellowships.fellowshipType,
        description: fellowships.description,
        leaderId: fellowships.leaderId,
        leaderFirstName: members.firstName,
        leaderLastName: members.lastName,
        coLeaderId: fellowships.coLeaderId,
        meetingSchedule: fellowships.meetingSchedule,
        isActive: fellowships.isActive,
        createdAt: fellowships.createdAt,
        updatedAt: fellowships.updatedAt,
      })
      .from(fellowships)
      .leftJoin(branches, eq(fellowships.branchId, branches.id))
      .leftJoin(members, eq(fellowships.leaderId, members.id))
      .where(where)
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(fellowships).where(where),
  ]);

  return {
    data: rows,
    meta: {
      page: query.page,
      limit: query.limit,
      total: total!.value,
      totalPages: Math.ceil(total!.value / query.limit),
    },
  };
}

export async function getFellowship(db: Database, auth: AuthContext, id: string) {
  const [fellowship] = await db
    .select({
      id: fellowships.id,
      fellowshipName: fellowships.fellowshipName,
      branchId: fellowships.branchId,
      branchName: branches.branchName,
      fellowshipType: fellowships.fellowshipType,
      description: fellowships.description,
      leaderId: fellowships.leaderId,
      coLeaderId: fellowships.coLeaderId,
      meetingSchedule: fellowships.meetingSchedule,
      meetingDay: fellowships.meetingDay,
      meetingTime: fellowships.meetingTime,
      address: fellowships.address,
      city: fellowships.city,
      postalCode: fellowships.postalCode,
      latitude: fellowships.latitude,
      longitude: fellowships.longitude,
      country: fellowships.country,
      isActive: fellowships.isActive,
      createdAt: fellowships.createdAt,
      updatedAt: fellowships.updatedAt,
    })
    .from(fellowships)
    .leftJoin(branches, eq(fellowships.branchId, branches.id))
    .where(and(eq(fellowships.id, id), eq(fellowships.isActive, true)));

  if (!fellowship) throw new NotFoundError('Fellowship not found');
  enforceBranchScope(auth, fellowship.branchId);
  return fellowship;
}

/**
 * `getFellowship` plus the two facts the detail SCREEN needs: how many members
 * there are, and whether this caller may see who they are.
 *
 * Separate from `getFellowship` on purpose. That function is the module's
 * load-and-authorize helper — a dozen service functions call it before a write
 * — so the two extra queries belong on the route boundary that needs them,
 * not on every caller that only wanted the row and a branch check.
 *
 * The roster endpoint returns `[]` both when a fellowship is empty and when the
 * caller may not see it. Shipping the verdict beside the count is what lets the
 * client say "4 members, visible once you join" instead of reporting a
 * permission decision as a fact about the fellowship.
 */
export async function getFellowshipDetail(db: Database, auth: AuthContext, id: string) {
  const fellowship = await getFellowship(db, auth, id);

  const [[tally], rosterAccess] = await Promise.all([
    db
      .select({ value: count() })
      .from(fellowshipMembers)
      .where(
        and(
          eq(fellowshipMembers.fellowshipId, fellowship.id),
          eq(fellowshipMembers.isActive, true),
        ),
      ),
    resolveFellowshipRosterAccess(db, auth, fellowship),
  ]);

  return { ...fellowship, memberCount: tally!.value, rosterAccess };
}

export async function createFellowship(
  db: Database,
  auth: AuthContext,
  data: {
    fellowshipName: string;
    branchId: string;
    fellowshipType: string;
    description?: string;
    leaderId?: string;
    coLeaderId?: string;
    meetingSchedule?: string;
    meetingDay?: string;
    meetingTime?: string;
    address?: string;
    city?: string;
    postalCode?: string;
    latitude?: number | null;
    longitude?: number | null;
    country?: string;
  },
) {
  // Scoped, and deliberately BEFORE the branch-exists lookup: the target
  // branch arrives in the request body, so it is known without reading
  // anything, and a caller with no grant over it must not be able to use the
  // error to learn whether that branch exists.
  //
  // `branch:write` rather than `branch:read`, because creating a fellowship is
  // a write. The switch is unobservable through any grant that can exist
  // today — every role carrying one carries the other — which is pinned by an
  // invariant test in packages/types/src/rbac.test.ts rather than here.
  if (!authHasCapability(auth, 'branch:write', { kind: 'branch', id: data.branchId })) {
    throw new ForbiddenError('You can only create fellowships in a branch you administer');
  }

  // Validate branch exists
  const [branch] = await db
    .select({ id: branches.id })
    .from(branches)
    .where(and(eq(branches.id, data.branchId), eq(branches.isActive, true)));
  if (!branch) throw new ValidationError('Branch not found');

  // Validate leader if provided
  if (data.leaderId) {
    const [leader] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.id, data.leaderId), eq(members.isActive, true)));
    if (!leader) throw new ValidationError('Leader member not found');
  }

  const [fellowship] = await db
    .insert(fellowships)
    .values({
      fellowshipName: data.fellowshipName,
      branchId: data.branchId,
      fellowshipType: data.fellowshipType,
      description: data.description,
      leaderId: data.leaderId,
      coLeaderId: data.coLeaderId,
      meetingSchedule: data.meetingSchedule,
      meetingDay: data.meetingDay,
      meetingTime: data.meetingTime,
      address: data.address ?? null,
      city: data.city ?? null,
      postalCode: data.postalCode ?? null,
      latitude: data.latitude ?? null,
      longitude: data.longitude ?? null,
      country: data.country,
    })
    .returning();

  // Auto-join leader as fellowship member
  if (data.leaderId) {
    await db.insert(fellowshipMembers).values({
      fellowshipId: fellowship!.id,
      memberId: data.leaderId,
    });
    // A new leader is in a group now, same as anybody else the queue handed on.
    await endBranchAssignmentsOnGroupJoin(db, auth, data.leaderId);
  }

  // RBAC Phase 3c: mirror leader/co-leader FKs into member_roles. The
  // partial unique index handles concurrent inserts; nothing to await
  // serially here beyond the helper's own work.
  const leaderMemberIds = [data.leaderId, data.coLeaderId].filter((m): m is string => !!m);
  await syncFellowshipLeaderGrants(db, {
    fellowshipId: fellowship!.id,
    branchId: data.branchId,
    leaderMemberIds,
  });

  return fellowship!;
}

export async function updateFellowship(
  db: Database,
  auth: AuthContext,
  id: string,
  data: Record<string, unknown>,
) {
  const existing = await getFellowship(db, auth, id);
  enforceBranchWrite(auth, existing.branchId);

  // A fellowship cannot change branch. It is not a cross-branch move that
  // needs more authority, it is not a thing that happens: a fellowship is a
  // group of people who meet in one place, so "the same fellowship, in a
  // different branch" names nothing real. Close one and open another.
  //
  // `updateFellowshipSchema` is `createFellowshipSchema.partial()`, so the
  // request still CARRIES an optional `branchId`, and both edit forms send
  // the current one back as part of the whole object. So an identical value
  // is a no-op and only a DIFFERENT one is refused. `branchId` is then
  // stripped from the write, so the column cannot be touched even if a
  // future caller slips past the check above.
  if (typeof data.branchId === 'string' && data.branchId !== existing.branchId) {
    throw new ValidationError(
      'A fellowship cannot be moved to another branch. Close this one and create a new fellowship in the other branch.',
    );
  }
  const writable: Record<string, unknown> = { ...data };
  delete writable.branchId;

  const [updated] = await db
    .update(fellowships)
    .set({ ...writable, updatedAt: new Date() })
    .where(eq(fellowships.id, existing.id))
    .returning();

  // RBAC Phase 3c: if leader/co-leader changed, sync member_roles. We always
  // sync if either field appears in `data` — easier to reason about than
  // tracking deltas, and idempotent.
  if ('leaderId' in data || 'coLeaderId' in data) {
    const leaderMemberIds = [updated!.leaderId, updated!.coLeaderId].filter(
      (m): m is string => !!m,
    );
    await syncFellowshipLeaderGrants(db, {
      fellowshipId: updated!.id,
      branchId: updated!.branchId,
      leaderMemberIds,
    });
  }

  return updated!;
}

export async function deactivateFellowship(db: Database, auth: AuthContext, id: string) {
  const existing = await getFellowship(db, auth, id);
  enforceBranchWrite(auth, existing.branchId);

  // Soft-deactivate all fellowship members first
  await db
    .update(fellowshipMembers)
    .set({ isActive: false, leaveDate: sql`CURRENT_DATE` })
    .where(and(eq(fellowshipMembers.fellowshipId, existing.id), eq(fellowshipMembers.isActive, true)));

  const [deactivated] = await db
    .update(fellowships)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(fellowships.id, existing.id))
    .returning();

  // RBAC Phase 3c: deactivating the fellowship deactivates the FellowshipLeader
  // grants attached to it. The FK itself stays — the grants are what gate
  // capability checks.
  await syncFellowshipLeaderGrants(db, {
    fellowshipId: deactivated!.id,
    branchId: deactivated!.branchId,
    leaderMemberIds: [],
  });

  return deactivated!;
}

// ── Fellowship Members ─────────────────────────────────────

/**
 * How much of a fellowship's roster this caller may see. The department
 * module's twin carries the full rationale; the short version is that the
 * roster and the detail endpoint must reach the SAME verdict, because the
 * detail response now tells the client whether a list is worth asking for.
 *
 *   full  → branch-tier read, or `fellowship:read` on this fellowship
 *   peer  → an active member of the fellowship, and nothing more
 *   none  → everyone else
 */
export type RosterAccess = 'full' | 'peer' | 'none';

export async function resolveFellowshipRosterAccess(
  db: Database,
  auth: AuthContext,
  fellowship: { id: string; branchId: string },
): Promise<RosterAccess> {
  // `branch:read` scoped to THIS fellowship's branch. Scope-less, a grant
  // over one branch opened every roster in the church — names, phone
  // numbers, membership status.
  if (
    authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId }) ||
    authHasCapability(auth, 'fellowship:read', { kind: 'fellowship', id: fellowship.id })
  ) {
    return 'full';
  }

  const [activeMembership] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowship.id),
        eq(fellowshipMembers.memberId, auth.memberId),
        eq(fellowshipMembers.isActive, true),
      ),
    );
  return activeMembership ? 'peer' : 'none';
}

/**
 * The only fields a peer member receives: who is in the fellowship, and
 * nothing about them. An allowlist for the same reason the department twin and
 * `DIRECTORY_CORE_FIELDS` are — a column added later is withheld by default.
 *
 * The previous projection nulled `nbStage` alone and shipped the rest, so
 * `notes` went out to every peer. On a fellowship membership that field is
 * written only by a holder of `fellowship:write`, which makes it leadership
 * commentary about a member.
 */
const ROSTER_CORE_FIELDS = [
  'id',
  'fellowshipId',
  'memberId',
  'memberFirstName',
  'memberLastName',
  'memberPhotoUrl',
  'isActive',
] as const;

type RosterCoreKey = (typeof ROSTER_CORE_FIELDS)[number];

function projectRosterRow<T extends { memberId: string } & Record<string, unknown>>(
  row: T,
  full: boolean,
  selfMemberId: string,
): Partial<T> & Pick<T, Extract<keyof T, RosterCoreKey>> {
  // Your own row always comes back whole. You are a peer to everyone else on
  // the roster and entitled to your own record — the "My department" and "My
  // fellowship" screens read the caller's own row off this list to show their
  // join date and probation status, and narrowing it would hide a member's
  // own membership from them.
  if (full || row.memberId === selfMemberId) return row;
  const core = {} as Record<string, unknown>;
  for (const field of ROSTER_CORE_FIELDS) {
    if (field in row) core[field] = row[field];
  }
  return core as Partial<T> & Pick<T, Extract<keyof T, RosterCoreKey>>;
}

export async function listFellowshipMembers(db: Database, auth: AuthContext, fellowshipId: string) {
  const fellowship = await getFellowship(db, auth, fellowshipId);

  const access = await resolveFellowshipRosterAccess(db, auth, fellowship);
  if (access === 'none') return [];
  const isPrivileged = access === 'full';

  const rows = await db
    .select({
      id: fellowshipMembers.id,
      fellowshipId: fellowshipMembers.fellowshipId,
      memberId: fellowshipMembers.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      memberPhotoUrl: members.photoUrl,
      joinDate: fellowshipMembers.joinDate,
      isActive: fellowshipMembers.isActive,
      notes: fellowshipMembers.notes,
      // Joined NB enrollment for the current branch — null for members with no active enrollment.
      // Surfaced to the fellowship leader/co-leader (and admin/pastor) as a "NB Stage" chip.
      nbStage: newBelieverEnrollments.stage,
    })
    .from(fellowshipMembers)
    .innerJoin(members, eq(fellowshipMembers.memberId, members.id))
    .leftJoin(
      newBelieverEnrollments,
      and(
        eq(newBelieverEnrollments.memberId, members.id),
        eq(newBelieverEnrollments.branchId, fellowship.branchId),
        eq(newBelieverEnrollments.isActive, true),
      ),
    )
    .where(
      and(eq(fellowshipMembers.fellowshipId, fellowship.id), eq(fellowshipMembers.isActive, true)),
    );

  // A peer sees who is in the fellowship and nothing else.
  return rows.map((r) => projectRosterRow(r, isPrivileged, auth.memberId));
}

export async function addFellowshipMember(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  data: { memberId: string; notes?: string },
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  // Validate member exists
  const [member] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId, secondaryBranchId: members.secondaryBranchId, isAtSecondaryBranch: members.isAtSecondaryBranch })
    .from(members)
    .where(and(eq(members.id, data.memberId), eq(members.isActive, true)));
  if (!member) throw new NotFoundError('Member not found');

  // Check branch consistency — allow home branch or active secondary branch
  const memberActiveBranchId =
    member.isAtSecondaryBranch && member.secondaryBranchId !== null
      ? member.secondaryBranchId
      : member.homeBranchId;
  if (memberActiveBranchId !== fellowship.branchId) {
    throw new ValidationError('Member must be in the same branch as the fellowship');
  }

  // Check for duplicate active membership
  const [existing] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.memberId, data.memberId),
        eq(fellowshipMembers.isActive, true),
      ),
    );
  if (existing) throw new ConflictError('Member is already in this fellowship');

  // Cross-fellowship type constraint: one fellowship per type per branch
  const [crossConflict] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .innerJoin(fellowships, eq(fellowshipMembers.fellowshipId, fellowships.id))
    .where(
      and(
        eq(fellowshipMembers.memberId, data.memberId),
        eq(fellowshipMembers.isActive, true),
        eq(fellowships.fellowshipType, fellowship.fellowshipType),
        eq(fellowships.branchId, fellowship.branchId!),
      ),
    )
    .limit(1);
  if (crossConflict) {
    throw new ConflictError(`Member is already in a ${fellowship.fellowshipType} fellowship in this branch`);
  }

  const [record] = await db
    .insert(fellowshipMembers)
    .values({
      fellowshipId,
      memberId: data.memberId,
      notes: data.notes,
    })
    .returning();

  // The branch follow-up queue is the people in NO group, so joining one takes
  // them off it: the Follow-Up Team's job on them is done and their assignees
  // are told. The history stays. Awaited rather than floated because CF
  // Workers cancel un-awaited promises the moment the response returns.
  await endBranchAssignmentsOnGroupJoin(db, auth, data.memberId);

  return record!;
}

export async function removeFellowshipMember(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  memberId: string,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  const [record] = await db
    .update(fellowshipMembers)
    .set({ isActive: false, leaveDate: sql`CURRENT_DATE` })
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.memberId, memberId),
        eq(fellowshipMembers.isActive, true),
      ),
    )
    .returning();

  if (!record) throw new NotFoundError('Fellowship member not found');

  // An assignment that outlived membership would be a dangling grant: the
  // follow-up service already refuses to log on a non-member, so it would
  // confer the contact details and nothing else.
  await endFellowshipAssignmentsOnLeave(db, auth, fellowshipId, memberId);

  return record;
}

// ── Fellowship Meetings ────────────────────────────────────

export async function listMeetings(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  query: ListMeetingsQuery,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  const conditions = [eq(fellowshipMeetings.fellowshipId, fellowship.id)];
  if (query.from) conditions.push(sql`${fellowshipMeetings.meetingDate} >= ${query.from}`);
  if (query.to) conditions.push(sql`${fellowshipMeetings.meetingDate} <= ${query.to}`);
  const where = and(...conditions);
  const offset = (query.page - 1) * query.limit;

  const [rows, [total]] = await Promise.all([
    db
      .select()
      .from(fellowshipMeetings)
      .where(where)
      .orderBy(sql`${fellowshipMeetings.meetingDate} DESC`)
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(fellowshipMeetings).where(where),
  ]);

  return paginatedResponse(rows, total!.value, query.page, query.limit);
}

/**
 * One meeting by id, within a fellowship the caller may read.
 *
 * `getFellowship` carries the access check, and the meeting is matched on
 * both ids so a meeting belonging to a different fellowship cannot resolve
 * through one the caller happens to have access to.
 */
export async function getMeeting(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  meetingId: string,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);

  const [meeting] = await db
    .select()
    .from(fellowshipMeetings)
    .where(
      and(
        eq(fellowshipMeetings.id, meetingId),
        eq(fellowshipMeetings.fellowshipId, fellowship.id),
      ),
    )
    .limit(1);

  if (!meeting) throw new NotFoundError('Meeting not found');
  return meeting;
}

export async function createMeeting(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  data: {
    meetingDate: string;
    meetingTitle?: string;
    meetingTopic?: string;
    meetingNotes?: string;
    location?: string;
    durationMinutes?: number;
  },
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  const [meeting] = await db
    .insert(fellowshipMeetings)
    .values({
      fellowshipId: fellowship.id,
      meetingDate: new Date(data.meetingDate),
      meetingTitle: data.meetingTitle,
      meetingTopic: data.meetingTopic,
      meetingNotes: data.meetingNotes,
      location: data.location,
      durationMinutes: data.durationMinutes,
      createdBy: auth.memberId,
    })
    .returning();

  return meeting!;
}

export async function updateMeeting(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  meetingId: string,
  data: Record<string, unknown>,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  const [meeting] = await db
    .update(fellowshipMeetings)
    .set({ ...data, updatedAt: new Date() })
    .where(and(eq(fellowshipMeetings.id, meetingId), eq(fellowshipMeetings.fellowshipId, fellowshipId)))
    .returning();

  if (!meeting) throw new NotFoundError('Meeting not found');
  return meeting;
}

// ── Attendance ─────────────────────────────────────────────

export async function recordAttendance(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  meetingId: string,
  records: { memberId: string; attendanceStatus: string; notes?: string }[],
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  // Verify the meeting belongs to this fellowship
  const [meeting] = await db
    .select({ id: fellowshipMeetings.id })
    .from(fellowshipMeetings)
    .where(and(eq(fellowshipMeetings.id, meetingId), eq(fellowshipMeetings.fellowshipId, fellowshipId)));
  if (!meeting) throw new NotFoundError('Meeting not found');

  // Upsert attendance records
  const values = records.map((r) => ({
    meetingId,
    memberId: r.memberId,
    attendanceStatus: r.attendanceStatus,
    notes: r.notes,
    recordedBy: auth.memberId,
  }));

  await db
    .insert(fellowshipMeetingAttendance)
    .values(values)
    .onConflictDoUpdate({
      target: [fellowshipMeetingAttendance.meetingId, fellowshipMeetingAttendance.memberId],
      set: {
        attendanceStatus: sql`EXCLUDED.attendance_status`,
        notes: sql`EXCLUDED.notes`,
        recordedBy: sql`EXCLUDED.recorded_by`,
        recordedAt: sql`CURRENT_TIMESTAMP`,
      },
    });
}

export async function getMeetingAttendance(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  meetingId: string,
) {
  await getFellowship(db, auth, fellowshipId);

  return db
    .select({
      meetingId: fellowshipMeetingAttendance.meetingId,
      memberId: fellowshipMeetingAttendance.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      attendanceStatus: fellowshipMeetingAttendance.attendanceStatus,
      notes: fellowshipMeetingAttendance.notes,
      recordedAt: fellowshipMeetingAttendance.recordedAt,
    })
    .from(fellowshipMeetingAttendance)
    .innerJoin(members, eq(fellowshipMeetingAttendance.memberId, members.id))
    .where(eq(fellowshipMeetingAttendance.meetingId, meetingId));
}

// ── Fellowship aggregate stats (analytics) ─────────────────
//
// Single round-trip aggregation for the reports page — replaces the 4
// list-endpoint fan-out (members / meetings / followups / join-requests)
// the FellowshipReportPanel previously stitched together client-side.
// Visibility: fellowship leader / co-leader / pastor / admin.

export async function getFellowshipStats(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  const isLeadOrCo =
    fellowship.leaderId === auth.memberId || fellowship.coLeaderId === auth.memberId;
  if (
    !authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId }) &&
    !isLeadOrCo
  ) {
    throw new ForbiddenError('Only the fellowship lead/co-lead or branch admin can view this');
  }

  const ninetyDaysAgo = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const thirtyDaysAgo = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);

  const memberRows = await db
    .select({
      total: count(),
      active: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipMembers.isActive} = true)::int`,
    })
    .from(fellowshipMembers)
    .where(eq(fellowshipMembers.fellowshipId, fellowshipId));
  const totalMembers = Number(memberRows[0]?.total ?? 0);
  const activeMembers = Number(memberRows[0]?.active ?? 0);

  const meetingRows = await db
    .select({
      // Already a 'YYYY-MM-DD' string by the time it lands, so the consumer
      // below needs no Date round-trip and no cast.
      week: sql<string>`to_char(date_trunc('week', ${fellowshipMeetings.meetingDate}), 'YYYY-MM-DD')`.as(
        'w',
      ),
      c: count(),
    })
    .from(fellowshipMeetings)
    .where(
      and(
        eq(fellowshipMeetings.fellowshipId, fellowshipId),
        gte(fellowshipMeetings.meetingDate, ninetyDaysAgo),
      ),
    )
    .groupBy(sql`date_trunc('week', ${fellowshipMeetings.meetingDate})`)
    .orderBy(sql`date_trunc('week', ${fellowshipMeetings.meetingDate})`);

  let meetingsLast90d = 0;
  const meetingsByWeek = meetingRows.map((r) => {
    const c = Number(r.c);
    meetingsLast90d += c;
    return {
      week: r.week,
      count: c,
    };
  });

  const followupRows = await db
    .select({
      total: count(),
      closed: sql<number>`COUNT(*) FILTER (WHERE LOWER(${memberFollowups.contactStatus}) IN ('completed', 'closed'))::int`,
    })
    .from(memberFollowups)
    .where(eq(memberFollowups.fellowshipId, fellowshipId));
  const totalFollowups = Number(followupRows[0]?.total ?? 0);
  const closedFollowups = Number(followupRows[0]?.closed ?? 0);

  const joinRows = await db
    .select({
      recent: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipJoinRequests.createdAt} >= ${thirtyDaysAgo} AND ${fellowshipJoinRequests.status} != 'rejected')::int`,
      pending: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipJoinRequests.status} = 'pending')::int`,
    })
    .from(fellowshipJoinRequests)
    .where(eq(fellowshipJoinRequests.fellowshipId, fellowshipId));
  const recentJoinRequests = Number(joinRows[0]?.recent ?? 0);
  const pendingJoinRequests = Number(joinRows[0]?.pending ?? 0);

  return {
    fellowship: {
      id: fellowship.id,
      name: fellowship.fellowshipName,
      branchName: fellowship.branchName,
    },
    members: {
      total: totalMembers,
      active: activeMembers,
      inactive: Math.max(0, totalMembers - activeMembers),
    },
    meetings: {
      last90d: meetingsLast90d,
      byWeek: meetingsByWeek,
    },
    followups: {
      total: totalFollowups,
      open: Math.max(0, totalFollowups - closedFollowups),
      closed: closedFollowups,
    },
    joinRequests: {
      recent30d: recentJoinRequests,
      pending: pendingJoinRequests,
    },
  };
}

export async function getAttendanceSummary(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);

  const stats = await db
    .select({
      meetingId: fellowshipMeetingAttendance.meetingId,
      meetingDate: fellowshipMeetings.meetingDate,
      total: count(),
      present: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipMeetingAttendance.attendanceStatus} = 'Present')`,
      absent: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipMeetingAttendance.attendanceStatus} = 'Absent')`,
      excused: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipMeetingAttendance.attendanceStatus} = 'Excused')`,
      late: sql<number>`COUNT(*) FILTER (WHERE ${fellowshipMeetingAttendance.attendanceStatus} = 'Late')`,
    })
    .from(fellowshipMeetingAttendance)
    .innerJoin(
      fellowshipMeetings,
      eq(fellowshipMeetingAttendance.meetingId, fellowshipMeetings.id),
    )
    .where(eq(fellowshipMeetings.fellowshipId, fellowship.id))
    .groupBy(fellowshipMeetingAttendance.meetingId, fellowshipMeetings.meetingDate)
    .orderBy(sql`${fellowshipMeetings.meetingDate} DESC`);

  return stats;
}

// ── Fellowship Join Requests ───────────────────────────────

export async function createJoinRequest(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  data: { notes?: string },
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);

  const [activeMembership] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.memberId, auth.memberId),
        eq(fellowshipMembers.isActive, true),
      ),
    );
  if (activeMembership) throw new ConflictError('You are already a member of this fellowship');

  // Check if previously removed from this fellowship
  const [previousMembership] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.memberId, auth.memberId),
        eq(fellowshipMembers.isActive, false),
      ),
    );
  if (previousMembership) throw new ConflictError('You cannot request to join this fellowship at this time, please contact Admin');

  const [pendingRequest] = await db
    .select({ id: fellowshipJoinRequests.id })
    .from(fellowshipJoinRequests)
    .where(
      and(
        eq(fellowshipJoinRequests.fellowshipId, fellowshipId),
        eq(fellowshipJoinRequests.memberId, auth.memberId),
        eq(fellowshipJoinRequests.status, 'pending'),
      ),
    );
  if (pendingRequest) throw new ConflictError('You already have a pending join request for this fellowship');

  // Cross-fellowship type constraint
  const [crossConflict] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .innerJoin(fellowships, eq(fellowshipMembers.fellowshipId, fellowships.id))
    .where(
      and(
        eq(fellowshipMembers.memberId, auth.memberId),
        eq(fellowshipMembers.isActive, true),
        eq(fellowships.fellowshipType, fellowship.fellowshipType),
        eq(fellowships.branchId, fellowship.branchId!),
      ),
    )
    .limit(1);
  if (crossConflict) {
    throw new ConflictError(`You are already in a ${fellowship.fellowshipType} fellowship in this branch`);
  }

  const [request] = await db
    .insert(fellowshipJoinRequests)
    .values({ fellowshipId, memberId: auth.memberId, notes: data.notes })
    .returning();

  // Fire confirmation email to requester — non-blocking, transactional
  const [requester] = await db
    .select({ email: members.email, firstName: members.firstName, lastName: members.lastName })
    .from(members)
    .where(eq(members.id, auth.memberId));
  if (requester?.email) {
    // Await: CF Workers cancel un-awaited promises when the response
    // returns, so a floating .catch(...) never runs and no email is sent.
    try {
      await sendJoinRequestReceivedEmail(
        requester.email,
        requester.firstName,
        fellowship.fellowshipName,
      );
    } catch (err) {
      logger.warn('sendJoinRequestReceivedEmail failed', {
        memberId: auth.memberId,
        fellowshipName: fellowship.fellowshipName,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  // Workflow notification to leadership chain
  const [branchAuth, fellowshipLeaders] = await Promise.all([
    resolveBranchAuthority(db, fellowship.branchId!),
    resolveFellowshipLeaders(db, fellowshipId),
  ]);
  const requesterName = requester
    ? `${requester.firstName} ${requester.lastName ?? ''}`.trim()
    : 'A member';
  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowFellowshipJoinRequestReceived,
    recipientMemberIds: [...branchAuth, ...fellowshipLeaders],
    branchId: fellowship.branchId!,
    subjectType: 'fellowship_join_request',
    subjectId: request!.id,
    payload: {
      requesterName,
      targetName: fellowship.fellowshipName,
      targetKind: 'fellowship',
      portalUrl: joinRequestPortalUrl(fellowshipId),
    },
  });

  return request!;
}

/**
 * The caller's own fellowship applications, across every fellowship.
 *
 * `listJoinRequests` below is the leader's view and enforces leader-or-above,
 * so a member had no way to read back a request they had just made. Mobile
 * and web both worked around that with local component state, which meant
 * reopening the app offered "request to join" again and the retry died on the
 * duplicate-request conflict. This is the counterpart to
 * `/api/departments/me/join-requests`.
 *
 * No scope check: the filter IS `memberId = auth.memberId`, so the caller can
 * only ever see their own rows.
 */
export async function listMyJoinRequests(db: Database, auth: AuthContext) {
  return db
    .select({
      id: fellowshipJoinRequests.id,
      fellowshipId: fellowshipJoinRequests.fellowshipId,
      memberId: fellowshipJoinRequests.memberId,
      status: fellowshipJoinRequests.status,
      notes: fellowshipJoinRequests.notes,
      reviewedBy: fellowshipJoinRequests.reviewedBy,
      reviewedAt: fellowshipJoinRequests.reviewedAt,
      createdAt: fellowshipJoinRequests.createdAt,
      updatedAt: fellowshipJoinRequests.updatedAt,
      fellowshipName: fellowships.fellowshipName,
      branchId: fellowships.branchId,
      branchName: branches.branchName,
    })
    .from(fellowshipJoinRequests)
    .innerJoin(fellowships, eq(fellowshipJoinRequests.fellowshipId, fellowships.id))
    .innerJoin(branches, eq(fellowships.branchId, branches.id))
    .where(eq(fellowshipJoinRequests.memberId, auth.memberId))
    .orderBy(desc(fellowshipJoinRequests.createdAt));
}

export async function listJoinRequests(db: Database, auth: AuthContext, fellowshipId: string) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  return db
    .select({
      id: fellowshipJoinRequests.id,
      fellowshipId: fellowshipJoinRequests.fellowshipId,
      memberId: fellowshipJoinRequests.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      memberPhotoUrl: members.photoUrl,
      status: fellowshipJoinRequests.status,
      notes: fellowshipJoinRequests.notes,
      reviewedBy: fellowshipJoinRequests.reviewedBy,
      reviewedAt: fellowshipJoinRequests.reviewedAt,
      createdAt: fellowshipJoinRequests.createdAt,
      updatedAt: fellowshipJoinRequests.updatedAt,
    })
    .from(fellowshipJoinRequests)
    .innerJoin(members, eq(fellowshipJoinRequests.memberId, members.id))
    .where(
      and(
        eq(fellowshipJoinRequests.fellowshipId, fellowship.id),
        eq(fellowshipJoinRequests.status, 'pending'),
      ),
    )
    .orderBy(fellowshipJoinRequests.createdAt);
}

export async function reviewJoinRequest(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  requestId: string,
  data: { status: 'approved' | 'rejected'; notes?: string },
) {
  const fellowship = await getFellowship(db, auth, fellowshipId);
  enforceLeaderOrAbove(auth, fellowship);

  const [request] = await db
    .select()
    .from(fellowshipJoinRequests)
    .where(
      and(
        eq(fellowshipJoinRequests.id, requestId),
        eq(fellowshipJoinRequests.fellowshipId, fellowshipId),
        eq(fellowshipJoinRequests.status, 'pending'),
      ),
    );
  if (!request) throw new NotFoundError('Join request not found or already reviewed');

  const [updated] = await db
    .update(fellowshipJoinRequests)
    .set({
      status: data.status,
      notes: data.notes ?? request.notes,
      reviewedBy: auth.memberId,
      reviewedAt: new Date(),
      updatedAt: new Date(),
    })
    .where(eq(fellowshipJoinRequests.id, requestId))
    .returning();

  if (data.status === 'approved') {
    // Check if member already has a record in this fellowship (e.g. previously left)
    const [existing] = await db
      .select({ id: fellowshipMembers.id })
      .from(fellowshipMembers)
      .where(
        and(
          eq(fellowshipMembers.fellowshipId, fellowshipId),
          eq(fellowshipMembers.memberId, request.memberId),
        ),
      );
    if (existing) {
      await db
        .update(fellowshipMembers)
        .set({ isActive: true, leaveDate: null, updatedAt: new Date() })
        .where(eq(fellowshipMembers.id, existing.id));
    } else {
      await db
        .insert(fellowshipMembers)
        .values({ fellowshipId, memberId: request.memberId });
    }
    await endBranchAssignmentsOnGroupJoin(db, auth, request.memberId);
  }

  // Fire outcome email — non-blocking, transactional
  const [reviewee] = await db
    .select({ email: members.email, firstName: members.firstName })
    .from(members)
    .where(eq(members.id, request.memberId));
  if (reviewee?.email) {
    const sendFn =
      data.status === 'approved'
        ? sendJoinRequestApprovedEmail
        : sendJoinRequestRejectedEmail;
    try {
      await sendFn(reviewee.email, reviewee.firstName, fellowship.fellowshipName);
    } catch (err) {
      logger.warn('Join request decision email failed', {
        memberId: request.memberId,
        fellowshipName: fellowship.fellowshipName,
        decision: data.status,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowFellowshipJoinRequestDecided,
    recipientMemberIds: [request.memberId],
    branchId: fellowship.branchId!,
    subjectType: 'fellowship_join_request',
    subjectId: request.id,
    payload: {
      targetName: fellowship.fellowshipName,
      targetKind: 'fellowship',
      decision: data.status,
      portalUrl: joinRequestPortalUrl(fellowshipId),
    },
  });

  return updated!;
}

// ── Map data (gracefully handles missing location columns) ──

export async function listFellowshipsForMap(db: Database, _auth: AuthContext) {
  try {
    // Prefer the fellowship's own lat/lng; if unset, fall back to the parent
     // branch's coords so a fellowship without its own address still lands on
     // the map. COALESCE keeps the response shape stable — callers only look at
     // `latitude`/`longitude`.
    const rows = await db.execute(sql`
      SELECT
        f.id,
        f.fellowship_name AS "fellowshipName",
        f.branch_id AS "branchId",
        b.branch_name AS "branchName",
        f.fellowship_type AS "fellowshipType",
        f.description,
        f.meeting_schedule AS "meetingSchedule",
        f.meeting_day AS "meetingDay",
        f.meeting_time AS "meetingTime",
        COALESCE(f.latitude, b.latitude) AS "latitude",
        COALESCE(f.longitude, b.longitude) AS "longitude",
        f.country
      FROM fellowships f
      LEFT JOIN branches b ON f.branch_id = b.id
      WHERE f.is_active = true
        AND (
          (f.latitude IS NOT NULL AND f.longitude IS NOT NULL)
          OR (b.latitude IS NOT NULL AND b.longitude IS NOT NULL)
        )
    `);
    // postgres-js `db.execute` returns the RowList (an array) directly.
    return rows;
  } catch {
    // If columns don't exist yet (migration not run), return empty
    return [];
  }
}
