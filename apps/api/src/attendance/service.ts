import { eq, ne, and, count, sql, gte, lte, inArray } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { authHasCapability } from '../lib/grants';
import {
  services,
  serviceAttendance,
  members,
  branches,
  branchDepartments,
  departments,
  departmentMembers,
  fellowships,
  fellowshipMembers,
  fellowshipMeetings,
  fellowshipMeetingAttendance,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  ValidationError,
  paginatedResponse,
} from '@kairos/utils';
import { ADMIN_DEPARTMENT } from '../lib/department-names';
import { createMemberShell } from '../lib/member-shell';
import { authHasAnyCapability, branchIdsVisibleFor, ANY_SCOPE } from '../lib/grants';
import { signQrToken, verifyQrToken } from './self-check-in-qr';
import {
  resolveLeaderScopeMemberIds,
  composeScopeMemberIds,
} from '../lib/leader-scope';

// ── Local auth helpers (per-module, not imported — see CLAUDE.md) ──

function enforceBranchScope(auth: AuthContext, branchId?: string) {
  if (!branchId || branchId === auth.branchId) return;
  // Scoped, NOT scope-less: `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability on ANY branch, so a
  // Branch Admin for one branch passed it for every other one.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return;
  throw new ForbiddenError('You can only access attendance in your branch');
}

/**
 * Whether the caller is an active member of the seeded "Admin" branch_department
 * in the given branch. Used to grant attendance-write authority to admin-desk
 * volunteers rather than to every system leader.
 */
async function isInAdminDepartment(
  db: Database,
  memberId: string,
  branchId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: departmentMembers.id })
    .from(departmentMembers)
    .innerJoin(branchDepartments, eq(departmentMembers.branchDepartmentId, branchDepartments.id))
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(departmentMembers.memberId, memberId),
        eq(departmentMembers.isActive, true),
        eq(branchDepartments.branchId, branchId),
        eq(branchDepartments.isActive, true),
        eq(departments.departmentName, ADMIN_DEPARTMENT),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * Service create/update/delete + attendance writes are gated to:
 *   - system admin / pastor (operational fallback)
 *   - members of the "Admin" branch_department in the target branch (admin-desk volunteers)
 *
 * Any other role (including non-Admin-dept leaders like worship/hospitality leads)
 * gets a Forbidden — leadership of an unrelated department doesn't grant register access.
 */
async function enforceServiceWriter(
  db: Database,
  auth: AuthContext,
  branchId: string,
): Promise<void> {
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return;
  if (await isInAdminDepartment(db, auth.memberId, branchId)) return;
  throw new ForbiddenError(
    'Only admin-desk volunteers (Admin department), pastors, and admins can manage services',
  );
}

/**
 * "Are you any kind of leader at all" — deliberately UNSCOPED, and the only
 * one in this file that is.
 *
 * It takes no branch because it is not deciding which branch you may read;
 * `resolveBranchId` does that on the way in, and `resolveLeaderScopeMemberIds`
 * narrows the rows on the way out. Since PR 128 that narrowing is total: a
 * caller with no grant over the reported branch and no group capability is
 * narrowed to their own rows, so passing this gate on a grant held elsewhere
 * reveals nothing about anywhere else.
 *
 * Scoping it would need a branch argument at nine call sites to make a
 * difference that is already made twice. Left as is, on purpose, and marked
 * for `ANY_SCOPE` when the third argument becomes required.
 */
function enforceReportReader(auth: AuthContext) {
  if (authHasCapability(auth, 'branch:read', ANY_SCOPE) || authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read')) return;
  throw new ForbiddenError('Only leaders, pastors, and admins can view attendance reports');
}

/**
 * Resolve "the member-id scope" for a report given optional department/fellowship filters.
 * Returns null when no filter is present (caller should use the unrestricted member predicate
 * — typically "all active members of the branch"). When at least one filter is set, returns
 * the intersection of matching member IDs.
 *
 * Used by trends / missing-members / summary endpoints (Phase 4c).
 */
async function resolveFilterMemberIds(
  db: Database,
  branchId: string,
  filters: { departmentId?: string; fellowshipId?: string },
): Promise<string[] | null> {
  if (!filters.departmentId && !filters.fellowshipId) return null;

  let deptIds: Set<string> | null = null;
  if (filters.departmentId) {
    const rows = await db
      .select({ memberId: departmentMembers.memberId })
      .from(departmentMembers)
      .innerJoin(branchDepartments, eq(departmentMembers.branchDepartmentId, branchDepartments.id))
      .where(
        and(
          eq(departmentMembers.branchDepartmentId, filters.departmentId),
          eq(departmentMembers.isActive, true),
          eq(branchDepartments.branchId, branchId), // enforce cross-branch isolation
        ),
      );
    deptIds = new Set(rows.map((r) => r.memberId));
  }

  let fellowshipIds: Set<string> | null = null;
  if (filters.fellowshipId) {
    const rows = await db
      .select({ memberId: fellowshipMembers.memberId })
      .from(fellowshipMembers)
      .innerJoin(fellowships, eq(fellowshipMembers.fellowshipId, fellowships.id))
      .where(
        and(
          eq(fellowshipMembers.fellowshipId, filters.fellowshipId),
          eq(fellowshipMembers.isActive, true),
          eq(fellowships.branchId, branchId),
        ),
      );
    fellowshipIds = new Set(rows.map((r) => r.memberId));
  }

  if (deptIds && fellowshipIds) {
    return Array.from(deptIds).filter((id) => fellowshipIds!.has(id));
  }
  return Array.from(deptIds ?? fellowshipIds ?? new Set<string>());
}

/** Resolve which branch a write/report targets, enforcing scope for non-admin/pastor. */
function resolveBranchId(auth: AuthContext, requested?: string): string {
  if (!requested || requested === auth.branchId) return auth.branchId;
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: requested })) {
    return requested;
  }
  throw new ForbiddenError('You can only access attendance in your branch');
}

/** Absolute cutoff for the "engaged member" window — N months back from now. */
function engagedSince(windowMonths: number): Date {
  const d = new Date();
  d.setMonth(d.getMonth() - windowMonths);
  return d;
}

/**
 * Members who attended at least one service in the engagement window,
 * grouped by branch. Present/Late/Virtual all count. Returns a fully
 * populated Map (empty set for a branch with zero attendance) so callers
 * can look up any input branchId without existence checks.
 *
 * "engaged" is our reporting-only counter to the soft-delete `is_active`
 * flag — someone who stopped 8 months ago is still `is_active=true` and
 * would inflate branch-rate denominators. Engagement is the honest denominator
 * for pastoral rate metrics.
 */
async function resolveEngagedMemberIds(
  db: Database,
  branchIds: string[],
  windowMonths: number,
): Promise<Map<string, Set<string>>> {
  const result = new Map<string, Set<string>>();
  branchIds.forEach((b) => result.set(b, new Set()));
  if (branchIds.length === 0 || windowMonths <= 0) return result;

  const since = engagedSince(windowMonths);
  const rows = await db
    .select({
      branchId: services.branchId,
      memberId: serviceAttendance.memberId,
    })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(
      and(
        inArray(services.branchId, branchIds),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    )
    .groupBy(services.branchId, serviceAttendance.memberId);

  for (const row of rows) {
    result.get(row.branchId)?.add(row.memberId);
  }
  return result;
}

// ── Types ──────────────────────────────────────────────────

interface CreateServiceInput {
  branchId?: string;
  serviceDate: string;
  serviceType: string;
  serviceTitle?: string;
  topic?: string;
  preacherId?: string;
  expectedAttendance?: number;
}

interface ListServicesQuery {
  page: number;
  limit: number;
  branchId?: string;
  type?: string;
  dateFrom?: string;
  dateTo?: string;
}

interface AttendanceEntry {
  memberId?: string;
  visitor?: { firstName: string; lastName: string; phone?: string };
  status: 'Present' | 'Late' | 'Virtual';
  arrivalTime?: string;
}

/**
 * Lightweight read used by the web to gate UI without exposing dept membership.
 * Returns whether the caller can record attendance in their (or admin/pastor: a chosen) branch.
 */
export async function canRecordAttendance(
  db: Database,
  auth: AuthContext,
  branchId?: string,
): Promise<{ canRecord: boolean }> {
  if (!auth.branchId) return { canRecord: false };
  const targetBranch = branchId ?? auth.branchId;
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: targetBranch })) {
    return { canRecord: true };
  }
  if (targetBranch !== auth.branchId) return { canRecord: false };
  return { canRecord: await isInAdminDepartment(db, auth.memberId, targetBranch) };
}

// ── Service CRUD ───────────────────────────────────────────

export async function createService(db: Database, auth: AuthContext, data: CreateServiceInput) {
  const branchId = resolveBranchId(auth, data.branchId);
  await enforceServiceWriter(db, auth, branchId);
  const serviceDate = new Date(data.serviceDate);

  // Pre-check the (branchId, serviceDate, serviceType) unique constraint.
  const [existing] = await db
    .select({ id: services.id })
    .from(services)
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.serviceDate, serviceDate),
        eq(services.serviceType, data.serviceType),
      ),
    );
  if (existing) {
    throw new ConflictError('A service of this type already exists at that date/time for this branch');
  }

  try {
    const [created] = await db
      .insert(services)
      .values({
        branchId,
        serviceDate,
        serviceType: data.serviceType,
        serviceTitle: data.serviceTitle ?? null,
        topic: data.topic ?? null,
        preacherId: data.preacherId ?? null,
        expectedAttendance: data.expectedAttendance ?? null,
        createdBy: auth.memberId,
      })
      .returning();
    return created!;
  } catch (err: unknown) {
    // Backstop in case of a race on the unique index.
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
      throw new ConflictError('A service of this type already exists at that date/time for this branch');
    }
    throw err;
  }
}

export async function listServices(db: Database, auth: AuthContext, query: ListServicesQuery) {
  const conditions = [eq(services.isActive, true)];

  // Only a system admin sees services across branches. A branch-scoped grant
  // authorises its own branch and nothing else.
  if (auth.systemRole === 'admin') {
    if (query.branchId) conditions.push(eq(services.branchId, query.branchId));
  } else {
    conditions.push(eq(services.branchId, resolveBranchId(auth, query.branchId)));
  }

  if (query.type) conditions.push(eq(services.serviceType, query.type));
  if (query.dateFrom) conditions.push(gte(services.serviceDate, new Date(query.dateFrom)));
  if (query.dateTo) conditions.push(lte(services.serviceDate, new Date(query.dateTo)));

  const where = and(...conditions);
  const offset = (query.page - 1) * query.limit;

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: services.id,
        branchId: services.branchId,
        branchName: branches.branchName,
        serviceDate: services.serviceDate,
        serviceType: services.serviceType,
        serviceTitle: services.serviceTitle,
        topic: services.topic,
        preacherId: services.preacherId,
        expectedAttendance: services.expectedAttendance,
        createdBy: services.createdBy,
        isActive: services.isActive,
        createdAt: services.createdAt,
        updatedAt: services.updatedAt,
      })
      .from(services)
      .leftJoin(branches, eq(services.branchId, branches.id))
      .where(where)
      .orderBy(sql`${services.serviceDate} DESC`)
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(services).where(where),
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

export async function getService(db: Database, auth: AuthContext, id: string) {
  const [svc] = await db
    .select({
      id: services.id,
      branchId: services.branchId,
      branchName: branches.branchName,
      serviceDate: services.serviceDate,
      serviceType: services.serviceType,
      serviceTitle: services.serviceTitle,
      topic: services.topic,
      preacherId: services.preacherId,
      preacherFirstName: members.firstName,
      preacherLastName: members.lastName,
      expectedAttendance: services.expectedAttendance,
      createdBy: services.createdBy,
      isActive: services.isActive,
      createdAt: services.createdAt,
      updatedAt: services.updatedAt,
    })
    .from(services)
    .leftJoin(branches, eq(services.branchId, branches.id))
    .leftJoin(members, eq(services.preacherId, members.id))
    .where(and(eq(services.id, id), eq(services.isActive, true)));

  if (!svc) throw new NotFoundError('Service');
  enforceBranchScope(auth, svc.branchId);

  // Task #33 follow-up: single query yields total + per-category breakdown.
  // Inner join to members is safe because members are soft-deleted (never
  // hard-deleted) so every attendance row still resolves to a member row.
  // Priority: confirmed Member wins over memberType; otherwise partition by
  // memberType so the four sub-counts sum to total.
  //
  // These four read `membership_class_completed`, the flag, and NOT the
  // timestamp beside it. They are the only place in the API that restates
  // `isRealMember()` as inline SQL rather than calling it, because a COUNT
  // over a CASE cannot take a `SQL` condition the way a WHERE can. That makes
  // them the one spot where the definition of "Member" can drift from the
  // helper, so they are named here and covered by a test: migration 0073 made
  // the date nullable for a Member whose branch never recorded it, and had
  // these stayed on `IS NOT NULL` every such person would have been counted a
  // returner on this one screen while counting as a Member everywhere else.
  const [counts] = await db
    .select({
      value: count(),
      members: sql<number>`COUNT(CASE WHEN ${members.membershipClassCompleted} THEN 1 END)`,
      returners: sql<number>`COUNT(CASE WHEN NOT ${members.membershipClassCompleted} AND ${members.memberType} = 'attendee' THEN 1 END)`,
      visitors: sql<number>`COUNT(CASE WHEN NOT ${members.membershipClassCompleted} AND ${members.memberType} = 'visitor' THEN 1 END)`,
      children: sql<number>`COUNT(CASE WHEN NOT ${members.membershipClassCompleted} AND ${members.memberType} = 'child' THEN 1 END)`,
    })
    .from(serviceAttendance)
    .innerJoin(members, eq(serviceAttendance.memberId, members.id))
    .where(eq(serviceAttendance.serviceId, id));

  const preacherName =
    svc.preacherFirstName && svc.preacherLastName
      ? `${svc.preacherFirstName} ${svc.preacherLastName}`
      : null;

  return {
    ...svc,
    preacherName,
    recordedCount: counts?.value ?? 0,
    categoryBreakdown: {
      members: Number(counts?.members ?? 0),
      returners: Number(counts?.returners ?? 0),
      visitors: Number(counts?.visitors ?? 0),
      children: Number(counts?.children ?? 0),
    },
  };
}

export async function updateService(
  db: Database,
  auth: AuthContext,
  id: string,
  data: Record<string, unknown>,
) {
  const existing = await getService(db, auth, id);
  await enforceServiceWriter(db, auth, existing.branchId);

  const set: Record<string, unknown> = { ...data, updatedAt: new Date() };
  if (typeof data.serviceDate === 'string') set.serviceDate = new Date(data.serviceDate);

  // If the update touches any part of the unique key, re-check for a collision
  // with a DIFFERENT service so the edit returns a 409 rather than a raw 23505/500.
  const touchesUniqueKey =
    'serviceDate' in data || 'serviceType' in data || 'branchId' in data;
  if (touchesUniqueKey) {
    const nextBranchId = (set.branchId as string) ?? existing.branchId;
    const nextDate = (set.serviceDate as Date) ?? existing.serviceDate;
    const nextType = (set.serviceType as string) ?? existing.serviceType;
    const [clash] = await db
      .select({ id: services.id })
      .from(services)
      .where(
        and(
          eq(services.branchId, nextBranchId),
          eq(services.serviceDate, nextDate),
          eq(services.serviceType, nextType),
          ne(services.id, existing.id),
        ),
      );
    if (clash) {
      throw new ConflictError('A service of this type already exists at that date/time for this branch');
    }
  }

  try {
    const [updated] = await db
      .update(services)
      .set(set)
      .where(eq(services.id, existing.id))
      .returning();
    return updated!;
  } catch (err: unknown) {
    if (err && typeof err === 'object' && 'code' in err && (err as { code?: string }).code === '23505') {
      throw new ConflictError('A service of this type already exists at that date/time for this branch');
    }
    throw err;
  }
}

export async function deleteService(db: Database, auth: AuthContext, id: string) {
  const existing = await getService(db, auth, id);
  await enforceServiceWriter(db, auth, existing.branchId);

  const [deleted] = await db
    .update(services)
    .set({ isActive: false, updatedAt: new Date() })
    .where(eq(services.id, existing.id))
    .returning();

  return deleted!;
}

// ── Roster ─────────────────────────────────────────────────

export async function getServiceRoster(
  db: Database,
  auth: AuthContext,
  serviceId: string,
  query: { page: number; limit: number; search?: string },
) {
  const svc = await getService(db, auth, serviceId);

  // The roll is every active member of the service's branch. `search` and
  // `page` narrow what comes back; neither may narrow the summary counts
  // below, which describe the whole roll call.
  const rollConditions = [
    eq(members.isActive, true),
    eq(members.homeBranchId, svc.branchId),
  ];
  const conditions = [...rollConditions];
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      sql`(${members.firstName} ILIKE ${term} OR ${members.lastName} ILIKE ${term})`,
    );
  }
  const where = and(...conditions);
  const roll = and(...rollConditions);
  const offset = (query.page - 1) * query.limit;

  const [roster, [matched], rollCount, [present]] = await Promise.all([
    db
      .select({
        memberId: members.id,
        firstName: members.firstName,
        lastName: members.lastName,
        photoUrl: members.photoUrl,
      })
      .from(members)
      .where(where)
      .orderBy(members.lastName, members.firstName)
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(members).where(where),
    // Without a search the matched count IS the roll count, so don't pay
    // for the same count twice on every page of a roll call.
    query.search
      ? db.select({ value: count() }).from(members).where(roll)
      : Promise.resolve(null),
    // How many of the roll are already recorded. Joined to `members` with
    // the same conditions so the numerator and the denominator count the
    // same population: a recorded row for someone who has since left the
    // branch must not push "checked in" past "roster".
    db
      .select({ value: count() })
      .from(serviceAttendance)
      .innerJoin(members, eq(members.id, serviceAttendance.memberId))
      .where(and(eq(serviceAttendance.serviceId, serviceId), roll)),
  ]);

  // Current recorded statuses for these members on this service.
  const memberIds = roster.map((r) => r.memberId);
  const recorded =
    memberIds.length > 0
      ? await db
          .select({ memberId: serviceAttendance.memberId, attendanceStatus: serviceAttendance.attendanceStatus })
          .from(serviceAttendance)
          .where(
            and(eq(serviceAttendance.serviceId, serviceId), inArray(serviceAttendance.memberId, memberIds)),
          )
      : [];
  const statusByMember = new Map(recorded.map((r) => [r.memberId, r.attendanceStatus]));

  const matchedTotal = matched!.value;
  const rollTotal = rollCount ? rollCount[0]!.value : matchedTotal;

  return {
    data: roster.map((r) => ({ ...r, status: statusByMember.get(r.memberId) ?? null })),
    meta: {
      page: query.page,
      limit: query.limit,
      total: matchedTotal,
      totalPages: Math.ceil(matchedTotal / query.limit),
    },
    /**
     * The whole roll call, independent of `page` and `search`.
     *
     * Both check-in desks show these as running totals. Deriving them from
     * the rows a client happens to have loaded made "Roster" grow as you
     * scrolled and collapse as you typed, which reads as people appearing
     * and vanishing mid-roll-call.
     */
    summary: {
      roster: rollTotal,
      checkedIn: present!.value,
    },
  };
}

// ── Record attendance (bulk upsert) ────────────────────────

export async function recordAttendance(
  db: Database,
  auth: AuthContext,
  serviceId: string,
  body: { entries: AttendanceEntry[] },
) {
  const svc = await getService(db, auth, serviceId);
  await enforceServiceWriter(db, auth, svc.branchId);

  const rows: {
    serviceId: string;
    memberId: string;
    attendanceStatus: string;
    arrivalTime: Date | null;
    isFirstTimeVisitor: boolean;
    recordedBy: string;
  }[] = [];

  for (const entry of body.entries) {
    const arrivalTime = entry.arrivalTime ? new Date(entry.arrivalTime) : null;

    if (entry.memberId) {
      rows.push({
        serviceId,
        memberId: entry.memberId,
        attendanceStatus: entry.status,
        arrivalTime,
        isFirstTimeVisitor: false,
        recordedBy: auth.memberId,
      });
      continue;
    }

    const visitor = entry.visitor!;
    let resolvedMemberId: string | null = null;
    let isFirstTimeVisitor = true;

    if (visitor.phone && visitor.phone.trim().length > 0) {
      const [match] = await db
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.phone, visitor.phone),
            eq(members.isActive, true),
            eq(members.homeBranchId, svc.branchId),
          ),
        );
      if (match) {
        resolvedMemberId = match.id;
        isFirstTimeVisitor = false;
      }
    }

    if (!resolvedMemberId) {
      resolvedMemberId = await createMemberShell(db, svc.branchId, {
        firstName: visitor.firstName,
        lastName: visitor.lastName,
        phone: visitor.phone ?? null,
        memberType: 'visitor',
      });
      isFirstTimeVisitor = true;
    }

    rows.push({
      serviceId,
      memberId: resolvedMemberId,
      attendanceStatus: entry.status,
      arrivalTime,
      isFirstTimeVisitor,
      recordedBy: auth.memberId,
    });
  }

  // Bulk upsert against the composite PK (serviceId, memberId).
  await db
    .insert(serviceAttendance)
    .values(rows)
    .onConflictDoUpdate({
      target: [serviceAttendance.serviceId, serviceAttendance.memberId],
      set: {
        attendanceStatus: sql`EXCLUDED.attendance_status`,
        arrivalTime: sql`EXCLUDED.arrival_time`,
        recordedBy: sql`EXCLUDED.recorded_by`,
        updatedAt: sql`CURRENT_TIMESTAMP`,
      },
    });

  return { recorded: rows.length };
}

// ── Self-check-in ─────────────────────────────────────────
//
// The signed-in member records their own attendance. Guardrails against
// fraud/backdating live on the branch: an admin sets a window
// [startTime − openMinutesBefore, startTime + closeMinutesAfter] plus a late
// threshold. Idempotent — repeat calls inside the window return the existing
// row rather than 409, so a jittery tap doesn't upset the caller.

export interface SelfCheckInResult {
  serviceId: string;
  memberId: string;
  status: 'Present' | 'Late';
  arrivalTime: string;
  alreadyCheckedIn: boolean;
}

/**
 * Self-check-in core — window math + idempotency + insert.
 *
 * Deliberately NOT exported. It used to have a public pass-through,
 * `selfCheckIn`, behind an honour-system endpoint that let a member record
 * themselves present from anywhere. The row it wrote was indistinguishable
 * from a QR-verified one, so its existence made every attendance row
 * unverifiable. Both are gone.
 *
 * The only caller is `selfCheckInWithQrToken`, which proves the member was at
 * the desk before it gets here. Any new caller must carry its own proof of
 * presence, or record the lack of it in the row.
 */
async function performSelfCheckIn(
  db: Database,
  auth: AuthContext,
  serviceId: string,
): Promise<SelfCheckInResult> {
  // Grab the service + its branch's self-check-in config in one query so
  // the window math + gates run against the same snapshot.
  const [row] = await db
    .select({
      serviceId: services.id,
      serviceDate: services.serviceDate,
      isActive: services.isActive,
      branchId: services.branchId,
      enabled: branches.selfCheckInEnabled,
      openBefore: branches.selfCheckInOpenMinutesBefore,
      closeAfter: branches.selfCheckInCloseMinutesAfter,
      lateAfter: branches.selfCheckInLateAfterMinutes,
    })
    .from(services)
    .innerJoin(branches, eq(services.branchId, branches.id))
    .where(eq(services.id, serviceId))
    .limit(1);

  if (!row || !row.isActive) throw new NotFoundError('Service');

  // Cross-branch attempt: your home branch is your check-in scope, and a
  // caller holding `branch:read` ANYWHERE may check in anywhere.
  //
  // Deliberately UNSCOPED, confirmed by the user: self check-in stays open
  // across branches. This writes exactly one row, the caller's own attendance,
  // for a service they are physically standing in. Someone with branch-tier
  // authority visiting a satellite should be able to mark themselves present
  // without an usher. The worst a wrongly-scoped grant buys here is recording
  // your own attendance at a service you attended.
  //
  // Marked for `ANY_SCOPE` when the third argument becomes required. Pinned
  // by a test so a later sweep does not "fix" it by accident.
  if (row.branchId !== auth.branchId && !authHasCapability(auth, 'branch:read', ANY_SCOPE)) {
    throw new ForbiddenError('You can only self-check-in at your home branch');
  }

  if (!row.enabled) {
    throw new ForbiddenError(
      'Self check-in is turned off for this branch. Ask an usher to record you.',
    );
  }

  const now = new Date();
  const start = new Date(row.serviceDate);
  const opensAt = new Date(start.getTime() - row.openBefore * 60_000);
  const closesAt = new Date(start.getTime() + row.closeAfter * 60_000);
  const lateAt = new Date(start.getTime() + row.lateAfter * 60_000);

  if (now < opensAt) {
    const minsUntil = Math.ceil((opensAt.getTime() - now.getTime()) / 60_000);
    throw new ForbiddenError(
      `Self check-in isn't open yet. It opens in ${minsUntil} minute${minsUntil === 1 ? '' : 's'}.`,
    );
  }
  if (now > closesAt) {
    throw new ForbiddenError(
      'Self check-in has closed for this service. Ask an usher to record you.',
    );
  }

  // Idempotent: return the existing row if the member already checked in.
  const [existing] = await db
    .select({
      status: serviceAttendance.attendanceStatus,
      arrivalTime: serviceAttendance.arrivalTime,
    })
    .from(serviceAttendance)
    .where(
      and(
        eq(serviceAttendance.serviceId, serviceId),
        eq(serviceAttendance.memberId, auth.memberId),
      ),
    )
    .limit(1);
  if (existing) {
    return {
      serviceId,
      memberId: auth.memberId,
      status: existing.status as 'Present' | 'Late',
      arrivalTime: (existing.arrivalTime ?? now).toISOString(),
      alreadyCheckedIn: true,
    };
  }

  const status: 'Present' | 'Late' = now > lateAt ? 'Late' : 'Present';

  await db.insert(serviceAttendance).values({
    serviceId,
    memberId: auth.memberId,
    attendanceStatus: status,
    arrivalTime: now,
    isFirstTimeVisitor: false,
    recordedBy: auth.memberId,
  });

  return {
    serviceId,
    memberId: auth.memberId,
    status,
    arrivalTime: now.toISOString(),
    alreadyCheckedIn: false,
  };
}

// ── Rotating QR (admin desk shows; member scans) ──────────
//
// Stateless HMAC — see self-check-in-qr.ts. Admin desk polls `generateQrToken`
// every ~30s; the member's scan lands on `selfCheckInWithQrToken` which
// verifies the signature, then defers to `performSelfCheckIn` for the actual
// business logic (window math, Late threshold, idempotency).

export interface QrTokenPayload {
  token: string;
  /** ms epoch when the current bucket ends. Client should poll before then. */
  expiresAt: number;
  /** Client can encode `kairos://check-in/{serviceId}/{token}` for the QR. */
  serviceId: string;
}

export async function generateQrToken(
  db: Database,
  auth: AuthContext,
  serviceId: string,
  secret: string,
): Promise<QrTokenPayload> {
  // Reuse getService — it enforces branch scope + soft-delete for us.
  const svc = await getService(db, auth, serviceId);
  // Only admin-desk writers can display the QR (branch:read admin, pastor,
  // or Admin-dept volunteer). Everyone else gets a 403.
  await enforceServiceWriter(db, auth, svc.branchId);

  const signed = await signQrToken(secret, serviceId);
  return { token: signed.token, expiresAt: signed.expiresAt, serviceId };
}

export async function selfCheckInWithQrToken(
  db: Database,
  auth: AuthContext,
  serviceId: string,
  token: string,
  secret: string,
): Promise<SelfCheckInResult> {
  try {
    await verifyQrToken(secret, serviceId, token);
  } catch (err) {
    throw new ForbiddenError(
      err instanceof Error && err.message ? err.message : 'QR token is invalid',
    );
  }
  return performSelfCheckIn(db, auth, serviceId);
}

/**
 * Small helper the mobile Check-in tab uses to pick a service without
 * duplicating window math client-side. Returns the services on the caller's
 * home branch today whose window is currently open, most-relevant first.
 */
export interface CheckInCandidate {
  serviceId: string;
  serviceDate: string;
  serviceType: string;
  serviceTitle: string | null;
  windowOpensAt: string;
  windowClosesAt: string;
  lateAfterAt: string;
  status: 'open' | 'opens-soon' | 'closed';
  minutesUntilOpen: number | null;
}

export async function listSelfCheckInCandidates(
  db: Database,
  auth: AuthContext,
): Promise<CheckInCandidate[]> {
  const branchId = auth.branchId;
  if (!branchId) return [];

  // "Today" spans a wide window so we still surface a 9am service at 7pm
  // ("closed") for the UI to explain, and a 9am service at 6am ("opens-soon").
  const today = new Date();
  const startOfDay = new Date(today);
  startOfDay.setHours(0, 0, 0, 0);
  const endOfDay = new Date(today);
  endOfDay.setHours(23, 59, 59, 999);

  const rows = await db
    .select({
      serviceId: services.id,
      serviceDate: services.serviceDate,
      serviceType: services.serviceType,
      serviceTitle: services.serviceTitle,
      enabled: branches.selfCheckInEnabled,
      openBefore: branches.selfCheckInOpenMinutesBefore,
      closeAfter: branches.selfCheckInCloseMinutesAfter,
      lateAfter: branches.selfCheckInLateAfterMinutes,
    })
    .from(services)
    .innerJoin(branches, eq(services.branchId, branches.id))
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, startOfDay),
        lte(services.serviceDate, endOfDay),
      ),
    )
    .orderBy(services.serviceDate);

  const now = Date.now();
  return rows
    .filter((r) => r.enabled)
    .map((r) => {
      const start = new Date(r.serviceDate).getTime();
      const opensAt = start - r.openBefore * 60_000;
      const closesAt = start + r.closeAfter * 60_000;
      const lateAt = start + r.lateAfter * 60_000;
      let status: CheckInCandidate['status'];
      let minutesUntilOpen: number | null = null;
      if (now < opensAt) {
        status = 'opens-soon';
        minutesUntilOpen = Math.ceil((opensAt - now) / 60_000);
      } else if (now > closesAt) {
        status = 'closed';
      } else {
        status = 'open';
      }
      return {
        serviceId: r.serviceId,
        serviceDate: new Date(r.serviceDate).toISOString(),
        serviceType: r.serviceType,
        serviceTitle: r.serviceTitle,
        windowOpensAt: new Date(opensAt).toISOString(),
        windowClosesAt: new Date(closesAt).toISOString(),
        lateAfterAt: new Date(lateAt).toISOString(),
        status,
        minutesUntilOpen,
      };
    });
}

/** The statuses the register tallies, so a status with nobody in it reads 0. */
const ATTENDANCE_TALLY_STATUSES = ['Present', 'Late', 'Virtual'] as const;

export type AttendanceTally = Record<(typeof ATTENDANCE_TALLY_STATUSES)[number], number>;

export async function listAttendance(
  db: Database,
  auth: AuthContext,
  serviceId: string,
  query: { page: number; limit: number; status?: 'Present' | 'Late' | 'Virtual' },
) {
  await getService(db, auth, serviceId);

  // `service` scopes the tally, `where` scopes the page and its total. The
  // two differ only by `status`, which is the point: filtering to Late must
  // not make the summary describe the late arrivals alone.
  const service = eq(serviceAttendance.serviceId, serviceId);
  const where = query.status
    ? and(service, eq(serviceAttendance.attendanceStatus, query.status))
    : service;
  const offset = (query.page - 1) * query.limit;

  const [rows, [total], tallyRows] = await Promise.all([
    db
      .select({
        serviceId: serviceAttendance.serviceId,
        memberId: serviceAttendance.memberId,
        memberFirstName: members.firstName,
        memberLastName: members.lastName,
        attendanceStatus: serviceAttendance.attendanceStatus,
        arrivalTime: serviceAttendance.arrivalTime,
        isFirstTimeVisitor: serviceAttendance.isFirstTimeVisitor,
        recordedBy: serviceAttendance.recordedBy,
        recordedAt: serviceAttendance.recordedAt,
      })
      .from(serviceAttendance)
      .innerJoin(members, eq(serviceAttendance.memberId, members.id))
      .where(where)
      .orderBy(members.lastName, members.firstName)
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(serviceAttendance).where(where),
    // The tally, over the WHOLE service rather than the page. The register
    // screens counted these client-side, which was right only while the list
    // was complete: paged, the tally and the total would both describe fifty
    // people instead of the service.
    db
      .select({ attendanceStatus: serviceAttendance.attendanceStatus, value: count() })
      .from(serviceAttendance)
      .where(service)
      .groupBy(serviceAttendance.attendanceStatus),
  ]);

  const summary = Object.fromEntries(
    ATTENDANCE_TALLY_STATUSES.map((s) => [s, 0]),
  ) as AttendanceTally;
  for (const r of tallyRows as Array<{ attendanceStatus: string; value: number }>) {
    if ((ATTENDANCE_TALLY_STATUSES as readonly string[]).includes(r.attendanceStatus)) {
      summary[r.attendanceStatus as keyof AttendanceTally] = r.value;
    }
  }

  return { ...paginatedResponse(rows, total!.value, query.page, query.limit), summary };
}

// ── Reports ────────────────────────────────────────────────

export async function getAttendanceTrends(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; weeks: number; departmentId?: string; fellowshipId?: string },
) {
  enforceReportReader(auth);
  const branchId = resolveBranchId(auth, query.branchId);
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  const [explicitFilterIds, leaderScopeIds] = await Promise.all([
    resolveFilterMemberIds(db, branchId, {
      departmentId: query.departmentId,
      fellowshipId: query.fellowshipId,
    }),
    resolveLeaderScopeMemberIds(db, auth, branchId),
  ]);
  const filterIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);
  if (filterIds !== null && filterIds.length === 0) {
    return [] as { weekStart: string; attendees: number; serviceCount: number }[];
  }

  const conditions = [
    eq(services.branchId, branchId),
    eq(services.isActive, true),
    gte(services.serviceDate, since),
  ];
  if (filterIds !== null) {
    conditions.push(inArray(serviceAttendance.memberId, filterIds));
  }

  // Per ISO week: `attendees` = raw check-ins (sum of attendance rows across
  // every service that week — someone at both Sunday AM and Midweek counts
  // twice); `distinctAttendees` = unique humans that week. Gap between the
  // two = multi-service attenders, i.e. how deeply engaged the regulars are.
  // Present/Late/Virtual all count as attended.
  const rows = await db
    .select({
      weekStart: sql<string>`to_char(date_trunc('week', ${services.serviceDate}), 'YYYY-MM-DD')`,
      attendees: sql<number>`COUNT(${serviceAttendance.memberId})`,
      distinctAttendees: sql<number>`COUNT(DISTINCT ${serviceAttendance.memberId})`,
      serviceCount: sql<number>`COUNT(DISTINCT ${services.id})`,
    })
    .from(services)
    .leftJoin(serviceAttendance, eq(serviceAttendance.serviceId, services.id))
    .where(and(...conditions))
    .groupBy(sql`date_trunc('week', ${services.serviceDate})`)
    .orderBy(sql`date_trunc('week', ${services.serviceDate})`);

  return rows.map((r) => ({
    weekStart: r.weekStart,
    attendees: Number(r.attendees),
    distinctAttendees: Number(r.distinctAttendees),
    serviceCount: Number(r.serviceCount),
  }));
}

export async function getMissingMembers(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; services?: number; departmentId?: string; fellowshipId?: string },
) {
  enforceReportReader(auth);
  const recentCount = query.services ?? 4;

  // Determine the set of branches to compute for. Admin/pastor with
  // branch:read + no explicit filter → all active branches (mirrors the
  // Attendance-by-branch tile on the same page). Otherwise fall back to
  // the single-branch resolution that enforces scope.
  // Across ALL branches is a system-admin view. No branch-scoped grant can
  // authorise an aggregate that spans branches it has no reach over.
  const canReadAcrossBranches = auth.systemRole === 'admin';
  const isAllBranches = canReadAcrossBranches && !query.branchId;
  let targetBranchIds: string[];
  if (isAllBranches) {
    const activeBranches = await db
      .select({ id: branches.id })
      .from(branches)
      .where(eq(branches.isActive, true));
    if (activeBranches.length === 0) {
      return [] as {
        memberId: string;
        firstName: string;
        lastName: string;
        servicesConsidered: number;
        missedStreak: number;
      }[];
    }
    targetBranchIds = activeBranches.map((b) => b.id);
  } else {
    targetBranchIds = [resolveBranchId(auth, query.branchId)];
  }

  // Per-branch: last N services on that branch, ordered most-recent first
  // (a global ORDER BY across branches would let the busiest branch swallow
  // the window and hide members from quieter branches).
  const perBranchServices = await Promise.all(
    targetBranchIds.map(async (bId) => {
      const rows = await db
        .select({ id: services.id })
        .from(services)
        .where(and(eq(services.branchId, bId), eq(services.isActive, true)))
        .orderBy(sql`${services.serviceDate} DESC`)
        .limit(recentCount);
      return { branchId: bId, serviceIds: rows.map((r) => r.id) };
    }),
  );

  const leaderScopeIds = await resolveLeaderScopeMemberIds(db, auth, auth.branchId);
  if (leaderScopeIds !== null && leaderScopeIds.length === 0) {
    return [] as {
      memberId: string;
      firstName: string;
      lastName: string;
      servicesConsidered: number;
      missedStreak: number;
    }[];
  }

  // Per branch: (1) list active members in scope, (2) load their attendance
  // rows across the window, (3) compute each member's consecutive-most-recent
  // absence streak in JS. Streak-of-0 (present at the most recent service in
  // scope) drops off the list.
  const perBranchRows = await Promise.all(
    perBranchServices.map(async ({ branchId, serviceIds }) => {
      const explicitFilterIds = isAllBranches
        ? null
        : await resolveFilterMemberIds(db, branchId, {
            departmentId: query.departmentId,
            fellowshipId: query.fellowshipId,
          });
      const filterIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);
      if (filterIds !== null && filterIds.length === 0) return [];

      const baseConditions = [
        eq(members.isActive, true),
        eq(members.homeBranchId, branchId),
      ];
      if (filterIds !== null) baseConditions.push(inArray(members.id, filterIds));

      const memberRows = await db
        .select({
          memberId: members.id,
          firstName: members.firstName,
          lastName: members.lastName,
        })
        .from(members)
        .where(and(...baseConditions));

      if (memberRows.length === 0) return [];

      // No services on this branch → treat every active member as fully
      // missing (streak equals window size, but window has no anchor so we
      // report 1 to keep the sort meaningful and avoid a divide-by-zero look).
      if (serviceIds.length === 0) {
        return memberRows.map((r) => ({
          memberId: r.memberId,
          firstName: r.firstName,
          lastName: r.lastName,
          servicesConsidered: 0,
          missedStreak: 1,
        }));
      }

      const memberIds = memberRows.map((m) => m.memberId);
      const attendance = await db
        .select({
          memberId: serviceAttendance.memberId,
          serviceId: serviceAttendance.serviceId,
        })
        .from(serviceAttendance)
        .where(
          and(
            inArray(serviceAttendance.memberId, memberIds),
            inArray(serviceAttendance.serviceId, serviceIds),
          ),
        );

      const attendedBy = new Map<string, Set<string>>();
      for (const row of attendance) {
        let set = attendedBy.get(row.memberId);
        if (!set) {
          set = new Set();
          attendedBy.set(row.memberId, set);
        }
        set.add(row.serviceId);
      }

      // serviceIds is ordered DESC (most recent first). Streak = leading
      // count of services this member missed before the first hit.
      return memberRows
        .map((m) => {
          const attended = attendedBy.get(m.memberId) ?? new Set<string>();
          let streak = 0;
          for (const sid of serviceIds) {
            if (attended.has(sid)) break;
            streak++;
          }
          return {
            memberId: m.memberId,
            firstName: m.firstName,
            lastName: m.lastName,
            servicesConsidered: serviceIds.length,
            missedStreak: streak,
          };
        })
        .filter((m) => m.missedStreak > 0);
    }),
  );

  const merged = perBranchRows.flat();
  merged.sort((a, b) => {
    if (a.missedStreak !== b.missedStreak) return b.missedStreak - a.missedStreak;
    const ln = a.lastName.localeCompare(b.lastName);
    return ln !== 0 ? ln : a.firstName.localeCompare(b.firstName);
  });
  return merged;
}

/**
 * Cohort comparison — returns members "present in A" and "absent from B" across
 * any 2 multi-selects of services. ANY/ALL semantics per set:
 *   - ANY: attended at least one service in the set
 *   - ALL: attended every service in the set
 * Single-select inputs collapse: ANY and ALL produce the same answer.
 *
 * Both sets must belong to the caller's branch (admin can cross-branch).
 */
export async function getCohortDiff(
  db: Database,
  auth: AuthContext,
  query: {
    presentInServiceIds: string[];
    absentFromServiceIds: string[];
    presentMode: 'any' | 'all';
    absentMode: 'any' | 'all';
    branchId?: string;
  },
) {
  enforceReportReader(auth);
  // Cross-branch admins (branch:read) MUST pass an explicit branchId — the
  // compare API is single-branch and silently narrowing to auth.branchId
  // produced the "One or more services are outside the caller branch" bug
  // that the /attendance/reports page hit when the outer filter defaulted
  // to "All branches". Fail loudly instead of falling back.
  // The question here is "can this caller reach more than one branch", not
  // "do they hold the capability anywhere", so the answer is the SET. A Data
  // Admin over Chatham whose home is Bristol reaches two branches and must
  // say which; a plain member reaches one and should not be asked.
  const reachable = branchIdsVisibleFor(auth, 'branch:read');
  if ((reachable === 'all' || reachable.length > 1) && !query.branchId) {
    throw new ValidationError('branchId is required. Pick a branch to compare cohorts within');
  }
  const branchId = resolveBranchId(auth, query.branchId);

  // Validate that every referenced service belongs to the scoped branch.
  const allServiceIds = [
    ...new Set([...query.presentInServiceIds, ...query.absentFromServiceIds]),
  ];
  if (allServiceIds.length > 0) {
    const validServices = await db
      .select({ id: services.id })
      .from(services)
      .where(
        and(
          inArray(services.id, allServiceIds),
          eq(services.branchId, branchId),
          eq(services.isActive, true),
        ),
      );
    if (validServices.length !== allServiceIds.length) {
      throw new ForbiddenError('One or more services are outside the caller branch');
    }
  }

  // Build the "present in A" memberId set.
  let presentMemberIds: Set<string> | null = null;
  if (query.presentInServiceIds.length > 0) {
    if (query.presentMode === 'all') {
      // Members who attended every service in A.
      const rows = await db
        .select({
          memberId: serviceAttendance.memberId,
          c: count(serviceAttendance.serviceId),
        })
        .from(serviceAttendance)
        .where(inArray(serviceAttendance.serviceId, query.presentInServiceIds))
        .groupBy(serviceAttendance.memberId);
      presentMemberIds = new Set(
        rows
          .filter((r) => Number(r.c) === query.presentInServiceIds.length)
          .map((r) => r.memberId),
      );
    } else {
      // ANY: attended at least one service in A.
      const rows = await db
        .select({ memberId: serviceAttendance.memberId })
        .from(serviceAttendance)
        .where(inArray(serviceAttendance.serviceId, query.presentInServiceIds));
      presentMemberIds = new Set(rows.map((r) => r.memberId));
    }
  }

  // Build the "absent from B" memberId predicate.
  // ANY-absent: there exists at least one service in B the member didn't attend.
  // ALL-absent (default semantic per UI): the member attended none of B.
  let absentMemberIds: Set<string> | null = null;
  if (query.absentFromServiceIds.length > 0) {
    if (query.absentMode === 'any') {
      // Members for whom at least one service in B has NO attendance row.
      // Simplest read: take ALL members who appeared in B, count their distinct
      // services in B, keep those whose count < |B|. Then UNION with members
      // who appeared in NONE of B (the next bucket).
      const rows = await db
        .select({
          memberId: serviceAttendance.memberId,
          c: count(serviceAttendance.serviceId),
        })
        .from(serviceAttendance)
        .where(inArray(serviceAttendance.serviceId, query.absentFromServiceIds))
        .groupBy(serviceAttendance.memberId);
      const partialAttendees = new Set(
        rows
          .filter((r) => Number(r.c) < query.absentFromServiceIds.length)
          .map((r) => r.memberId),
      );
      // Plus everyone who appeared in zero services of B — we infer this from
      // the full active-member set in branch.
      const allMembers = await db
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.isActive, true),
            eq(members.homeBranchId, branchId),
          ),
        );
      const attendedAtLeastOne = new Set(rows.map((r) => r.memberId));
      const noneOfB = allMembers
        .map((m) => m.id)
        .filter((id) => !attendedAtLeastOne.has(id));
      absentMemberIds = new Set([...partialAttendees, ...noneOfB]);
    } else {
      // ALL-absent: members who attended NONE of B.
      const attendedB = await db
        .select({ memberId: serviceAttendance.memberId })
        .from(serviceAttendance)
        .where(inArray(serviceAttendance.serviceId, query.absentFromServiceIds))
        .groupBy(serviceAttendance.memberId);
      const attendedSet = new Set(attendedB.map((r) => r.memberId));
      const allMembers = await db
        .select({ id: members.id })
        .from(members)
        .where(
          and(
            eq(members.isActive, true),
            eq(members.homeBranchId, branchId),
          ),
        );
      absentMemberIds = new Set(
        allMembers.map((m) => m.id).filter((id) => !attendedSet.has(id)),
      );
    }
  }

  // Intersect the two predicates. If only one was provided, the other is "any".
  let resultIds: string[];
  if (presentMemberIds && absentMemberIds) {
    resultIds = Array.from(presentMemberIds).filter((id) => absentMemberIds!.has(id));
  } else if (presentMemberIds) {
    resultIds = Array.from(presentMemberIds);
  } else if (absentMemberIds) {
    resultIds = Array.from(absentMemberIds);
  } else {
    resultIds = [];
  }

  if (resultIds.length === 0) return { members: [] };

  // Hydrate names for the result list.
  const rows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
    })
    .from(members)
    .where(and(inArray(members.id, resultIds), eq(members.isActive, true)))
    .orderBy(members.lastName, members.firstName);

  return { members: rows };
}

/**
 * Personal attendance snapshot for the caller — rate over a window, status split
 * (Present-on-time / Late / Virtual / Missed), streak, last attended service,
 * and a per-service history. Open to any authenticated member; branch-scoped to
 * the caller's homeBranchId.
 */
export async function getMyAttendance(
  db: Database,
  auth: AuthContext,
  query: { weeks: number },
) {
  if (!auth.branchId) {
    return {
      windowWeeks: query.weeks,
      servicesInWindow: 0,
      attendedCount: 0,
      rate: 0,
      presentOnTimeCount: 0,
      lateCount: 0,
      virtualCount: 0,
      missedCount: 0,
      currentStreak: { kind: 'attended' as const, length: 0 },
      lastAttendedAt: null as string | null,
      lastService: null as null | { id: string; serviceDate: string; serviceType: string; serviceTitle: string | null },
      history: [] as Array<{ serviceId: string; serviceDate: string; serviceType: string; status: string | null }>,
    };
  }
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  // All services in the caller's branch within the window.
  const svcRows = await db
    .select({
      id: services.id,
      serviceDate: services.serviceDate,
      serviceType: services.serviceType,
      serviceTitle: services.serviceTitle,
    })
    .from(services)
    .where(
      and(
        eq(services.branchId, auth.branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    )
    .orderBy(services.serviceDate);

  const servicesInWindow = svcRows.length;
  if (servicesInWindow === 0) {
    return {
      windowWeeks: query.weeks,
      servicesInWindow: 0,
      attendedCount: 0,
      rate: 0,
      presentOnTimeCount: 0,
      lateCount: 0,
      virtualCount: 0,
      missedCount: 0,
      currentStreak: { kind: 'attended' as const, length: 0 },
      lastAttendedAt: null,
      lastService: null,
      history: [],
    };
  }

  // Caller's attendance rows in the window.
  const attRows = await db
    .select({
      serviceId: serviceAttendance.serviceId,
      attendanceStatus: serviceAttendance.attendanceStatus,
      arrivalTime: serviceAttendance.arrivalTime,
      recordedAt: serviceAttendance.recordedAt,
    })
    .from(serviceAttendance)
    .where(
      and(
        eq(serviceAttendance.memberId, auth.memberId),
        inArray(
          serviceAttendance.serviceId,
          svcRows.map((s) => s.id),
        ),
      ),
    );
  const attBySvc = new Map(attRows.map((a) => [a.serviceId, a]));

  // Build per-service history, oldest first.
  const history = svcRows.map((s) => ({
    serviceId: s.id,
    serviceDate: s.serviceDate.toISOString(),
    serviceType: s.serviceType,
    status: attBySvc.get(s.id)?.attendanceStatus ?? null,
  }));

  // Status split.
  let presentOnTimeCount = 0;
  let lateCount = 0;
  let virtualCount = 0;
  let missedCount = 0;
  for (const h of history) {
    if (h.status === 'Present') presentOnTimeCount++;
    else if (h.status === 'Late') lateCount++;
    else if (h.status === 'Virtual') virtualCount++;
    else missedCount++;
  }
  const attendedCount = presentOnTimeCount + lateCount + virtualCount;
  const rate = attendedCount / servicesInWindow;

  // Current streak — walk from most recent service backwards.
  let streakKind: 'attended' | 'missed' = 'attended';
  let streakLength = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const attended = !!history[i]!.status;
    if (streakLength === 0) {
      streakKind = attended ? 'attended' : 'missed';
      streakLength = 1;
      continue;
    }
    const sameKind = streakKind === 'attended' ? attended : !attended;
    if (sameKind) streakLength++;
    else break;
  }

  // Last attended service.
  let lastAttendedAt: string | null = null;
  let lastService: null | { id: string; serviceDate: string; serviceType: string; serviceTitle: string | null } = null;
  for (let i = svcRows.length - 1; i >= 0; i--) {
    const s = svcRows[i]!;
    if (attBySvc.has(s.id)) {
      lastAttendedAt = s.serviceDate.toISOString();
      lastService = {
        id: s.id,
        serviceDate: s.serviceDate.toISOString(),
        serviceType: s.serviceType,
        serviceTitle: s.serviceTitle,
      };
      break;
    }
  }

  return {
    windowWeeks: query.weeks,
    servicesInWindow,
    attendedCount,
    rate,
    presentOnTimeCount,
    lateCount,
    virtualCount,
    missedCount,
    currentStreak: { kind: streakKind, length: streakLength },
    lastAttendedAt,
    lastService,
    history,
  };
}

/**
 * Department attendance report — service-attendance breakdown for the members
 * of a branch_department over a window. Used by the dept leader / admin / pastor
 * to see how their team is engaging with Sunday/midweek/special services.
 *
 * Visibility: dept lead / deputy / admin / pastor.
 */
export async function getDepartmentAttendance(
  db: Database,
  auth: AuthContext,
  branchDepartmentId: string,
  query: { weeks: number },
) {
  // Load the branch_department + its global department name, and enforce scope.
  const [bd] = await db
    .select({
      id: branchDepartments.id,
      branchId: branchDepartments.branchId,
      leadMemberId: branchDepartments.leadMemberId,
      deputyMemberId: branchDepartments.deputyMemberId,
      isActive: branchDepartments.isActive,
      departmentName: departments.departmentName,
      branchName: branches.branchName,
    })
    .from(branchDepartments)
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .innerJoin(branches, eq(branchDepartments.branchId, branches.id))
    .where(eq(branchDepartments.id, branchDepartmentId))
    .limit(1);
  if (!bd) throw new NotFoundError('Branch department');
  if (!bd.isActive) throw new NotFoundError('Branch department');
  enforceBranchScope(auth, bd.branchId);
  const isLeadOrDeputy =
    bd.leadMemberId === auth.memberId || bd.deputyMemberId === auth.memberId;
  // Scoped to THIS department's branch. `enforceBranchScope` above already
  // refuses a department in a branch the caller cannot read, so what this arm
  // adds is the caller's OWN branch: scope-less, a grant over somewhere else
  // opened the attendance of a department at home they lead nothing in.
  if (
    !authHasCapability(auth, 'branch:read', { kind: 'branch', id: bd.branchId }) &&
    !isLeadOrDeputy
  ) {
    throw new ForbiddenError('Only the department lead/deputy or branch admin can view this');
  }

  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  // Active dept member roster (the denominator + per-row breakdown).
  const memberRows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
    })
    .from(departmentMembers)
    .innerJoin(members, eq(departmentMembers.memberId, members.id))
    .where(
      and(
        eq(departmentMembers.branchDepartmentId, branchDepartmentId),
        eq(departmentMembers.isActive, true),
        eq(members.isActive, true),
      ),
    )
    .orderBy(members.lastName, members.firstName);

  // Services in window for the branch.
  const svcRows = await db
    .select({ id: services.id, serviceDate: services.serviceDate })
    .from(services)
    .where(
      and(
        eq(services.branchId, bd.branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    )
    .orderBy(services.serviceDate);

  const totalServices = svcRows.length;
  const memberIds = memberRows.map((r) => r.memberId);

  // Per-(member, status) counts for the dept inside the window.
  let attendanceCounts: { memberId: string; attendanceStatus: string; c: number }[] = [];
  let lastAttended: Map<string, Date> = new Map();
  if (memberIds.length > 0 && totalServices > 0) {
    const serviceIds = svcRows.map((s) => s.id);
    const rows = await db
      .select({
        memberId: serviceAttendance.memberId,
        attendanceStatus: serviceAttendance.attendanceStatus,
        c: count(),
      })
      .from(serviceAttendance)
      .where(
        and(
          inArray(serviceAttendance.serviceId, serviceIds),
          inArray(serviceAttendance.memberId, memberIds),
        ),
      )
      .groupBy(serviceAttendance.memberId, serviceAttendance.attendanceStatus);
    attendanceCounts = rows.map((r) => ({
      memberId: r.memberId,
      attendanceStatus: r.attendanceStatus,
      c: Number(r.c),
    }));

    // Last attended timestamp per member.
    const lastRows = await db
      .select({
        memberId: serviceAttendance.memberId,
        serviceDate: services.serviceDate,
      })
      .from(serviceAttendance)
      .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
      .where(
        and(
          inArray(serviceAttendance.serviceId, serviceIds),
          inArray(serviceAttendance.memberId, memberIds),
        ),
      );
    for (const r of lastRows) {
      const prev = lastAttended.get(r.memberId);
      if (!prev || r.serviceDate > prev) lastAttended.set(r.memberId, r.serviceDate);
    }
  }

  // Aggregate per-member rate from counts.
  const perMember = memberRows.map((m) => {
    const my = attendanceCounts.filter((r) => r.memberId === m.memberId);
    const present = my.find((r) => r.attendanceStatus === 'Present')?.c ?? 0;
    const late = my.find((r) => r.attendanceStatus === 'Late')?.c ?? 0;
    const virtualc = my.find((r) => r.attendanceStatus === 'Virtual')?.c ?? 0;
    const attendedCount = present + late + virtualc;
    const rate = totalServices === 0 ? 0 : attendedCount / totalServices;
    const last = lastAttended.get(m.memberId);
    return {
      memberId: m.memberId,
      firstName: m.firstName,
      lastName: m.lastName,
      attendedCount,
      lateCount: late,
      totalServices,
      rate,
      lastAttendedAt: last ? last.toISOString() : null,
    };
  });

  // Dept-level distinctAttendees and rate.
  const distinctAttendees = new Set(attendanceCounts.map((r) => r.memberId)).size;
  const activeMembers = memberRows.length;
  const deptRate = activeMembers === 0 ? 0 : distinctAttendees / activeMembers;

  // Weekly trend — distinct attendees per ISO week.
  let trend: { weekStart: string; attendees: number }[] = [];
  if (memberIds.length > 0 && totalServices > 0) {
    const serviceIds = svcRows.map((s) => s.id);
    const trendRows = await db
      .select({
        // to_char, not sql<Date>: a raw fragment skips Drizzle's type mapper,
        // so casting here makes the annotation true instead of hopeful.
        weekStart: sql<string>`to_char(date_trunc('week', ${services.serviceDate}), 'YYYY-MM-DD')`.as(
          'week_start',
        ),
        attendees: sql<number>`COUNT(DISTINCT ${serviceAttendance.memberId})`.as('attendees'),
      })
      .from(serviceAttendance)
      .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
      .where(
        and(
          inArray(serviceAttendance.serviceId, serviceIds),
          inArray(serviceAttendance.memberId, memberIds),
        ),
      )
      .groupBy(sql`date_trunc('week', ${services.serviceDate})`)
      .orderBy(sql`date_trunc('week', ${services.serviceDate})`);
    trend = trendRows.map((r) => ({
      weekStart: new Date(r.weekStart).toISOString(),
      attendees: Number(r.attendees),
    }));
  }

  // Sort per-member roster by rate ascending so concerning members surface first.
  perMember.sort((a, b) => a.rate - b.rate);

  return {
    department: {
      id: bd.id,
      name: bd.departmentName,
      branchName: bd.branchName,
    },
    windowWeeks: query.weeks,
    totalServices,
    distinctAttendees,
    activeMembers,
    rate: deptRate,
    members: perMember,
    trend,
  };
}

/**
 * Fellowship attendance report — combines TWO attendance streams for the
 * fellowship's active members:
 *   - service attendance (Sunday/midweek/special church services)
 *   - fellowship-meeting attendance (the fellowship's own roll-call meetings)
 *
 * Visibility: fellowship leader / co-leader / admin / pastor.
 */
export async function getFellowshipAttendance(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  query: { weeks: number },
) {
  const [fs] = await db
    .select({
      id: fellowships.id,
      branchId: fellowships.branchId,
      fellowshipName: fellowships.fellowshipName,
      leaderId: fellowships.leaderId,
      coLeaderId: fellowships.coLeaderId,
      isActive: fellowships.isActive,
      branchName: branches.branchName,
    })
    .from(fellowships)
    .innerJoin(branches, eq(fellowships.branchId, branches.id))
    .where(eq(fellowships.id, fellowshipId))
    .limit(1);
  if (!fs) throw new NotFoundError('Fellowship');
  if (!fs.isActive) throw new NotFoundError('Fellowship');
  enforceBranchScope(auth, fs.branchId);
  const isLeadOrCo = fs.leaderId === auth.memberId || fs.coLeaderId === auth.memberId;
  // Scoped to THIS fellowship's branch — same reasoning as
  // `getDepartmentAttendance` above.
  if (
    !authHasCapability(auth, 'branch:read', { kind: 'branch', id: fs.branchId }) &&
    !isLeadOrCo
  ) {
    throw new ForbiddenError('Only the fellowship leader or branch admin can view this');
  }

  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  // Active fellowship members.
  const memberRows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
    })
    .from(fellowshipMembers)
    .innerJoin(members, eq(fellowshipMembers.memberId, members.id))
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.isActive, true),
        eq(members.isActive, true),
      ),
    )
    .orderBy(members.lastName, members.firstName);
  const memberIds = memberRows.map((r) => r.memberId);
  const activeMembers = memberRows.length;

  // ── Services side ───────────────────────────────────────
  const svcRows = await db
    .select({ id: services.id })
    .from(services)
    .where(
      and(
        eq(services.branchId, fs.branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    );
  const totalServices = svcRows.length;
  let svcAttended: Map<string, number> = new Map();
  let svcDistinct = 0;
  let svcTrend: { weekStart: string; attendees: number }[] = [];
  if (memberIds.length > 0 && totalServices > 0) {
    const sids = svcRows.map((s) => s.id);
    const rows = await db
      .select({
        memberId: serviceAttendance.memberId,
        c: count(),
      })
      .from(serviceAttendance)
      .where(
        and(
          inArray(serviceAttendance.serviceId, sids),
          inArray(serviceAttendance.memberId, memberIds),
        ),
      )
      .groupBy(serviceAttendance.memberId);
    for (const r of rows) svcAttended.set(r.memberId, Number(r.c));
    svcDistinct = svcAttended.size;
    const trendRows = await db
      .select({
        // to_char, not sql<Date>: a raw fragment skips Drizzle's type mapper,
        // so casting here makes the annotation true instead of hopeful.
        weekStart: sql<string>`to_char(date_trunc('week', ${services.serviceDate}), 'YYYY-MM-DD')`.as(
          'week_start',
        ),
        attendees: sql<number>`COUNT(DISTINCT ${serviceAttendance.memberId})`.as('attendees'),
      })
      .from(serviceAttendance)
      .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
      .where(
        and(
          inArray(serviceAttendance.serviceId, sids),
          inArray(serviceAttendance.memberId, memberIds),
        ),
      )
      .groupBy(sql`date_trunc('week', ${services.serviceDate})`)
      .orderBy(sql`date_trunc('week', ${services.serviceDate})`);
    svcTrend = trendRows.map((r) => ({
      weekStart: new Date(r.weekStart).toISOString(),
      attendees: Number(r.attendees),
    }));
  }
  const svcRate = activeMembers === 0 ? 0 : svcDistinct / activeMembers;

  // ── Meetings side ───────────────────────────────────────
  const mtgRows = await db
    .select({ id: fellowshipMeetings.id, meetingDate: fellowshipMeetings.meetingDate })
    .from(fellowshipMeetings)
    .where(
      and(
        eq(fellowshipMeetings.fellowshipId, fellowshipId),
        gte(fellowshipMeetings.meetingDate, since),
      ),
    )
    .orderBy(fellowshipMeetings.meetingDate);
  const totalMeetings = mtgRows.length;
  let mtgAttended: Map<string, number> = new Map();
  let mtgDistinct = 0;
  let lastMeeting: null | { id: string; date: string; attended: number; total: number } = null;
  if (memberIds.length > 0 && totalMeetings > 0) {
    const mids = mtgRows.map((m) => m.id);
    const rows = await db
      .select({
        memberId: fellowshipMeetingAttendance.memberId,
        c: count(),
      })
      .from(fellowshipMeetingAttendance)
      .where(
        and(
          inArray(fellowshipMeetingAttendance.meetingId, mids),
          inArray(fellowshipMeetingAttendance.memberId, memberIds),
          eq(fellowshipMeetingAttendance.attendanceStatus, 'Present'),
        ),
      )
      .groupBy(fellowshipMeetingAttendance.memberId);
    for (const r of rows) mtgAttended.set(r.memberId, Number(r.c));
    mtgDistinct = mtgAttended.size;

    // Last-meeting attendance breakdown
    const lastMtg = mtgRows[mtgRows.length - 1]!;
    const lastAttRows = await db
      .select({ c: count() })
      .from(fellowshipMeetingAttendance)
      .where(
        and(
          eq(fellowshipMeetingAttendance.meetingId, lastMtg.id),
          eq(fellowshipMeetingAttendance.attendanceStatus, 'Present'),
        ),
      );
    lastMeeting = {
      id: lastMtg.id,
      date: lastMtg.meetingDate.toISOString(),
      attended: Number(lastAttRows[0]?.c ?? 0),
      total: activeMembers,
    };
  }
  const mtgRate = activeMembers === 0 ? 0 : mtgDistinct / activeMembers;

  // Per-member combined breakdown.
  const perMember = memberRows.map((m) => {
    const sAtt = svcAttended.get(m.memberId) ?? 0;
    const mAtt = mtgAttended.get(m.memberId) ?? 0;
    return {
      memberId: m.memberId,
      firstName: m.firstName,
      lastName: m.lastName,
      serviceAttendedCount: sAtt,
      serviceRate: totalServices === 0 ? 0 : sAtt / totalServices,
      meetingAttendedCount: mAtt,
      meetingRate: totalMeetings === 0 ? 0 : mAtt / totalMeetings,
    };
  });
  // Sort ascending by service rate (concerning first), then meeting rate.
  perMember.sort((a, b) => a.serviceRate - b.serviceRate || a.meetingRate - b.meetingRate);

  return {
    fellowship: {
      id: fs.id,
      name: fs.fellowshipName,
      branchName: fs.branchName,
    },
    windowWeeks: query.weeks,
    activeMembers,
    services: {
      totalServices,
      distinctAttendees: svcDistinct,
      rate: svcRate,
      trend: svcTrend,
    },
    meetings: {
      totalMeetings,
      distinctAttendees: mtgDistinct,
      rate: mtgRate,
      lastMeeting,
    },
    members: perMember,
  };
}

export async function getAttendanceByBranch(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; weeks: number; engagedWindowMonths?: number },
) {
  enforceReportReader(auth);
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);
  const engagedWindow = query.engagedWindowMonths ?? 3;

  // Metric (defined here): attendanceRate = distinct attendees over the recent
  // period / count of active 'member'-type members in the branch. Capped at 1.0
  // when visitors push distinct attendees above the active-member count.
  //
  // Computed with three plain grouped queries merged in JS rather than
  // correlated scalar subqueries: embedding Drizzle column refs in a raw `sql`
  // subquery rendered them unqualified (so `branches.id` resolved to the inner
  // table's own id, breaking the correlation) and couldn't encode the Date bound.
  const branchConditions = [eq(branches.isActive, true)];
  if (auth.systemRole !== 'admin') {
    branchConditions.push(eq(branches.id, auth.branchId));
  } else if (query.branchId) {
    branchConditions.push(eq(branches.id, query.branchId));
  }

  const branchRows = await db
    .select({ id: branches.id, branchName: branches.branchName })
    .from(branches)
    .where(and(...branchConditions))
    .orderBy(branches.branchName);

  if (branchRows.length === 0) return [];
  const branchIds = branchRows.map((b) => b.id);

  // Leader scope auto-narrows to the caller's led groups. Only applies when
  // the caller has fellowship/dept:read but not branch:read — admin/pastor
  // get null and the report renders branch-wide as before. Because this
  // report is cross-branch but the leader scope is single-branch, we use
  // auth.branchId for the resolution.
  const leaderScopeIds = await resolveLeaderScopeMemberIds(db, auth, auth.branchId);
  if (leaderScopeIds !== null && leaderScopeIds.length === 0) return [];

  // Active 'member'-type counts per branch (soft-delete flag — kept alongside
  // engaged for context; not used as rate denominator).
  const memberCountConditions = [
    eq(members.isActive, true),
    inArray(members.homeBranchId, branchIds),
  ];
  if (leaderScopeIds !== null) {
    memberCountConditions.push(inArray(members.id, leaderScopeIds));
  }
  const memberCounts = await db
    .select({ branchId: members.homeBranchId, value: count() })
    .from(members)
    .where(and(...memberCountConditions))
    .groupBy(members.homeBranchId);
  const activeByBranch = new Map(memberCounts.map((r) => [r.branchId, Number(r.value)]));

  // Distinct attendees per branch over the recent window (Present/Late/Virtual
  // all count). Uses gte() with a Date — the same encoder path as the trends query.
  const attendeeCountConditions = [
    eq(services.isActive, true),
    gte(services.serviceDate, since),
    inArray(services.branchId, branchIds),
  ];
  if (leaderScopeIds !== null) {
    attendeeCountConditions.push(inArray(serviceAttendance.memberId, leaderScopeIds));
  }
  const attendeeCounts = await db
    .select({
      branchId: services.branchId,
      value: sql<number>`COUNT(DISTINCT ${serviceAttendance.memberId})`,
    })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(and(...attendeeCountConditions))
    .groupBy(services.branchId);
  const attendeesByBranch = new Map(attendeeCounts.map((r) => [r.branchId, Number(r.value)]));

  // Engaged denominator per branch. Filter to the leader scope so a Youth
  // leader sees engaged-in-Youth, not engaged-in-branch.
  const engagedByBranchRaw = await resolveEngagedMemberIds(db, branchIds, engagedWindow);
  const engagedByBranch = new Map<string, number>();
  for (const [bId, memberSet] of engagedByBranchRaw) {
    if (leaderScopeIds !== null) {
      const scope = new Set(leaderScopeIds);
      let n = 0;
      for (const m of memberSet) if (scope.has(m)) n++;
      engagedByBranch.set(bId, n);
    } else {
      engagedByBranch.set(bId, memberSet.size);
    }
  }

  return branchRows.map((b) => {
    const active = activeByBranch.get(b.id) ?? 0;
    const engaged = engagedByBranch.get(b.id) ?? 0;
    const attended = attendeesByBranch.get(b.id) ?? 0;
    // Rate uses engaged as denominator — the honest "of the people we're
    // actually reaching, what fraction came in the last window". Falls back
    // to active when engaged is zero to avoid a divide-by-zero display.
    const denom = engaged > 0 ? engaged : active;
    const rate = denom > 0 ? Math.min(1, attended / denom) : 0;
    return {
      branchId: b.id,
      branchName: b.branchName,
      activeMembers: active,
      engagedMembers: engaged,
      distinctAttendees: attended,
      attendanceRate: Math.round(rate * 1000) / 1000,
    };
  });
}

// Dashboard summary feeding the two Mission Control donuts: the Present/Late/
// Virtual status split and the distinct-attendees ÷ active-members rate.
// Readable by any authenticated role and branch-scoped — admin sees all branches
// (or query.branchId), everyone else (pastor/leader/member) is pinned to their
// own branch — so it's safe to surface on the member dashboard.
export async function getAttendanceSummary(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; weeks: number; departmentId?: string; fellowshipId?: string },
) {
  const scopeBranchId = auth.systemRole === 'admin' ? query.branchId : auth.branchId;
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  const serviceConditions = [eq(services.isActive, true), gte(services.serviceDate, since)];
  if (scopeBranchId) serviceConditions.push(eq(services.branchId, scopeBranchId));

  // Leader scope + optional dept/fellowship query filter, intersected.
  const [explicitFilterIds, leaderScopeIds] = await Promise.all([
    scopeBranchId
      ? resolveFilterMemberIds(db, scopeBranchId, {
          departmentId: query.departmentId,
          fellowshipId: query.fellowshipId,
        })
      : Promise.resolve(null),
    scopeBranchId
      ? resolveLeaderScopeMemberIds(db, auth, scopeBranchId)
      : Promise.resolve(null),
  ]);
  const filterIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);
  if (filterIds !== null && filterIds.length === 0) {
    return {
      statusBreakdown: { present: 0, late: 0, virtual: 0, total: 0 },
      rate: { distinctAttendees: 0, activeMembers: 0, rate: 0 },
    };
  }
  if (filterIds !== null) {
    serviceConditions.push(inArray(serviceAttendance.memberId, filterIds));
  }

  // 1) Status split (Present/Late/Virtual) — one row per status.
  const statusRows = await db
    .select({ status: serviceAttendance.attendanceStatus, value: count() })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(and(...serviceConditions))
    .groupBy(serviceAttendance.attendanceStatus);
  const statusMap = new Map(statusRows.map((r) => [r.status, Number(r.value)]));
  const present = statusMap.get('Present') ?? 0;
  const late = statusMap.get('Late') ?? 0;
  const virtual = statusMap.get('Virtual') ?? 0;

  // 2) Distinct attendees over the window (rate numerator).
  const distinctRows = await db
    .select({ value: sql<number>`COUNT(DISTINCT ${serviceAttendance.memberId})` })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(and(...serviceConditions));
  const distinctAttendees = Number(distinctRows[0]?.value ?? 0);

  // 3) Active 'member'-type count in scope (rate denominator).
  // When filtered, the denominator collapses to the filter set size.
  let activeMembers: number;
  if (filterIds !== null) {
    activeMembers = filterIds.length;
  } else {
    const activeConditions = [eq(members.isActive, true)];
    if (scopeBranchId) activeConditions.push(eq(members.homeBranchId, scopeBranchId));
    const activeRows = await db.select({ value: count() }).from(members).where(and(...activeConditions));
    activeMembers = Number(activeRows[0]?.value ?? 0);
  }

  const rate = activeMembers > 0 ? Math.min(1, distinctAttendees / activeMembers) : 0;

  return {
    statusBreakdown: { present, late, virtual, total: present + late + virtual },
    rate: {
      distinctAttendees,
      activeMembers,
      rate: Math.round(rate * 1000) / 1000,
    },
  };
}

// ── Heatmap ────────────────────────────────────────────────

/**
 * Attendance heatmap — rows of members × columns of the last N services on
 * one branch. Cells encode Present/Late/Virtual/absent. Sorting is left to
 * the client; response includes attendedCount / attendancePct / missedStreak
 * so the client can order without a second call.
 *
 * Per-branch only (a global cross-branch heatmap has no coherent column
 * ordering — different branches meet on different days).
 */
export async function getAttendanceHeatmap(
  db: Database,
  auth: AuthContext,
  query: {
    branchId: string;
    weeks: number;
    departmentId?: string;
    fellowshipId?: string;
    engagedWindowMonths: number;
    engagedOnly: boolean;
  },
) {
  enforceReportReader(auth);
  const branchId = resolveBranchId(auth, query.branchId);

  // 1) Columns: last N services in the branch, chronological ASC so the
  // rightmost column is the most recent (typical timeline reading order).
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);
  const serviceRows = await db
    .select({
      id: services.id,
      serviceDate: services.serviceDate,
      serviceType: services.serviceType,
      serviceTitle: services.serviceTitle,
    })
    .from(services)
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    )
    .orderBy(sql`${services.serviceDate} ASC`);

  const serviceIdList = serviceRows.map((s) => s.id);
  // Most-recent-first order used for streak computation.
  const serviceIdListDesc = [...serviceIdList].reverse();

  // 2) Row scope: leader-scope ∩ explicit dept/fellowship filter ∩ engaged?
  const [explicitFilterIds, leaderScopeIds] = await Promise.all([
    resolveFilterMemberIds(db, branchId, {
      departmentId: query.departmentId,
      fellowshipId: query.fellowshipId,
    }),
    resolveLeaderScopeMemberIds(db, auth, branchId),
  ]);
  let scopedIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);
  if (scopedIds !== null && scopedIds.length === 0) {
    return {
      services: serviceRows.map((s) => ({
        id: s.id,
        serviceDate: s.serviceDate.toISOString(),
        serviceType: s.serviceType,
        serviceTitle: s.serviceTitle,
      })),
      members: [],
    };
  }

  if (query.engagedOnly) {
    const engagedMap = await resolveEngagedMemberIds(db, [branchId], query.engagedWindowMonths);
    const engaged = engagedMap.get(branchId) ?? new Set<string>();
    if (scopedIds === null) {
      scopedIds = Array.from(engaged);
    } else {
      scopedIds = scopedIds.filter((id) => engaged.has(id));
    }
    if (scopedIds.length === 0) {
      return {
        services: serviceRows.map((s) => ({
          id: s.id,
          serviceDate: s.serviceDate.toISOString(),
          serviceType: s.serviceType,
          serviceTitle: s.serviceTitle,
        })),
        members: [],
      };
    }
  }

  const memberConds = [eq(members.isActive, true), eq(members.homeBranchId, branchId)];
  if (scopedIds !== null) memberConds.push(inArray(members.id, scopedIds));
  const memberRows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
    })
    .from(members)
    .where(and(...memberConds))
    .orderBy(members.lastName, members.firstName);

  if (memberRows.length === 0 || serviceIdList.length === 0) {
    return {
      services: serviceRows.map((s) => ({
        id: s.id,
        serviceDate: s.serviceDate.toISOString(),
        serviceType: s.serviceType,
        serviceTitle: s.serviceTitle,
      })),
      members: memberRows.map((m) => ({
        memberId: m.memberId,
        firstName: m.firstName,
        lastName: m.lastName,
        cells: [] as ('present' | 'late' | 'virtual' | 'absent')[],
        attendedCount: 0,
        servicesConsidered: serviceIdList.length,
        attendancePct: 0,
        missedStreak: serviceIdList.length,
      })),
    };
  }

  // 3) Attendance rows for the window and scope.
  const memberIds = memberRows.map((m) => m.memberId);
  const attRows = await db
    .select({
      memberId: serviceAttendance.memberId,
      serviceId: serviceAttendance.serviceId,
      status: serviceAttendance.attendanceStatus,
    })
    .from(serviceAttendance)
    .where(
      and(
        inArray(serviceAttendance.memberId, memberIds),
        inArray(serviceAttendance.serviceId, serviceIdList),
      ),
    );

  const statusByMember = new Map<string, Map<string, 'present' | 'late' | 'virtual'>>();
  for (const r of attRows) {
    let inner = statusByMember.get(r.memberId);
    if (!inner) {
      inner = new Map();
      statusByMember.set(r.memberId, inner);
    }
    inner.set(
      r.serviceId,
      r.status === 'Late' ? 'late' : r.status === 'Virtual' ? 'virtual' : 'present',
    );
  }

  const members2 = memberRows.map((m) => {
    const inner = statusByMember.get(m.memberId);
    const cells = serviceIdList.map<'present' | 'late' | 'virtual' | 'absent'>((sid) =>
      inner?.get(sid) ?? 'absent',
    );
    const attendedCount = cells.filter((c) => c !== 'absent').length;
    const attendancePct =
      serviceIdList.length > 0
        ? Math.round((attendedCount / serviceIdList.length) * 1000) / 1000
        : 0;
    // Streak: consecutive most-recent absences.
    let streak = 0;
    for (const sid of serviceIdListDesc) {
      if (inner?.has(sid)) break;
      streak++;
    }
    return {
      memberId: m.memberId,
      firstName: m.firstName,
      lastName: m.lastName,
      cells,
      attendedCount,
      servicesConsidered: serviceIdList.length,
      attendancePct,
      missedStreak: streak,
    };
  });

  return {
    services: serviceRows.map((s) => ({
      id: s.id,
      serviceDate: s.serviceDate.toISOString(),
      serviceType: s.serviceType,
      serviceTitle: s.serviceTitle,
    })),
    members: members2,
  };
}

// ── Frequency buckets ──────────────────────────────────────

/**
 * Bucket engaged members by attendance ratio over the engagement window:
 *   weekly     ≥75%
 *   biweekly   ≥40% and <75%
 *   monthly    ≥15% and <40%
 *   occasional  >0% and <15%
 *   dormant    on the active roll but zero attendance in the window
 *
 * Denominator = distinct services on the branch in the window. Filters:
 * leader scope + explicit dept/fellowship.
 */
export async function getFrequencyBuckets(
  db: Database,
  auth: AuthContext,
  query: {
    branchId?: string;
    engagedWindowMonths: number;
    departmentId?: string;
    fellowshipId?: string;
  },
) {
  enforceReportReader(auth);
  const branchId = resolveBranchId(auth, query.branchId);
  const since = engagedSince(query.engagedWindowMonths);

  const [explicitFilterIds, leaderScopeIds] = await Promise.all([
    resolveFilterMemberIds(db, branchId, {
      departmentId: query.departmentId,
      fellowshipId: query.fellowshipId,
    }),
    resolveLeaderScopeMemberIds(db, auth, branchId),
  ]);
  const scopedIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);

  const bucketsEmpty = (window: number, considered: number, engaged = 0) => ({
    windowMonths: window,
    servicesConsidered: considered,
    engagedMembers: engaged,
    buckets: [
      { key: 'weekly' as const, label: 'Weekly', members: 0, description: 'Attended ≥75% of services in the window' },
      { key: 'biweekly' as const, label: 'Biweekly', members: 0, description: 'Attended 40–74% of services' },
      { key: 'monthly' as const, label: 'Monthly', members: 0, description: 'Attended 15–39% of services' },
      { key: 'occasional' as const, label: 'Occasional', members: 0, description: 'Attended <15% of services (at least once)' },
      { key: 'dormant' as const, label: 'Dormant', members: 0, description: 'On the active roll but no attendance in the window' },
    ],
  });

  // 1) Denominator: how many services on the branch in the window.
  const serviceRows = await db
    .select({ id: services.id })
    .from(services)
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
      ),
    );
  const totalServices = serviceRows.length;
  if (totalServices === 0) return bucketsEmpty(query.engagedWindowMonths, 0);

  // 2) Population: active members on the branch (filtered).
  const memberConds = [eq(members.isActive, true), eq(members.homeBranchId, branchId)];
  if (scopedIds !== null) memberConds.push(inArray(members.id, scopedIds));
  const memberRows = await db
    .select({ id: members.id })
    .from(members)
    .where(and(...memberConds));
  if (memberRows.length === 0) return bucketsEmpty(query.engagedWindowMonths, totalServices);

  // 3) Per-member attendance counts over the window.
  const memberIds = memberRows.map((m) => m.id);
  const attRows = await db
    .select({
      memberId: serviceAttendance.memberId,
      value: sql<number>`COUNT(DISTINCT ${serviceAttendance.serviceId})`,
    })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.isActive, true),
        gte(services.serviceDate, since),
        inArray(serviceAttendance.memberId, memberIds),
      ),
    )
    .groupBy(serviceAttendance.memberId);

  const countByMember = new Map(attRows.map((r) => [r.memberId, Number(r.value)]));

  let weekly = 0, biweekly = 0, monthly = 0, occasional = 0, dormant = 0, engaged = 0;
  for (const m of memberIds) {
    const c = countByMember.get(m) ?? 0;
    if (c === 0) { dormant++; continue; }
    engaged++;
    const ratio = c / totalServices;
    if (ratio >= 0.75) weekly++;
    else if (ratio >= 0.4) biweekly++;
    else if (ratio >= 0.15) monthly++;
    else occasional++;
  }

  const shell = bucketsEmpty(query.engagedWindowMonths, totalServices, engaged);
  const counts: Record<string, number> = { weekly, biweekly, monthly, occasional, dormant };
  for (const b of shell.buckets) {
    b.members = counts[b.key] ?? 0;
  }
  return shell;
}

// ── First-time vs returning per week ───────────────────────

/**
 * For each of the last N weeks: how many attendees were first-time (their
 * earliest attendance record on this branch is inside the week), vs
 * returning (they'd attended before that week). Real growth signal —
 * distinguishes reaching new people from same-regulars showing up.
 */
export async function getFirstTimeReturning(
  db: Database,
  auth: AuthContext,
  query: {
    branchId?: string;
    weeks: number;
    departmentId?: string;
    fellowshipId?: string;
  },
) {
  enforceReportReader(auth);
  const branchId = resolveBranchId(auth, query.branchId);
  const since = new Date(Date.now() - query.weeks * 7 * 24 * 60 * 60 * 1000);

  const [explicitFilterIds, leaderScopeIds] = await Promise.all([
    resolveFilterMemberIds(db, branchId, {
      departmentId: query.departmentId,
      fellowshipId: query.fellowshipId,
    }),
    resolveLeaderScopeMemberIds(db, auth, branchId),
  ]);
  const scopedIds = composeScopeMemberIds(leaderScopeIds, explicitFilterIds);
  if (scopedIds !== null && scopedIds.length === 0) {
    return [] as { weekStart: string; firstTime: number; returning: number }[];
  }

  // 1) In-window attendance rows.
  const attConds = [
    eq(services.branchId, branchId),
    eq(services.isActive, true),
    gte(services.serviceDate, since),
  ];
  if (scopedIds !== null) attConds.push(inArray(serviceAttendance.memberId, scopedIds));

  const attRows = await db
    .select({
      memberId: serviceAttendance.memberId,
      weekStart: sql<string>`to_char(date_trunc('week', ${services.serviceDate}), 'YYYY-MM-DD')`,
    })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(and(...attConds))
    .groupBy(serviceAttendance.memberId, sql`date_trunc('week', ${services.serviceDate})`);

  if (attRows.length === 0) return [];

  // 2) Earliest-ever attendance date per member on this branch (used to
  // classify a week's attendees as first-time vs returning). Only members
  // present in the window matter — restrict for cheapness.
  const attendedMemberIds = Array.from(new Set(attRows.map((r) => r.memberId)));
  const earliestRows = await db
    .select({
      memberId: serviceAttendance.memberId,
      earliestWeek: sql<string>`to_char(date_trunc('week', MIN(${services.serviceDate})), 'YYYY-MM-DD')`,
    })
    .from(serviceAttendance)
    .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
    .where(
      and(
        eq(services.branchId, branchId),
        eq(services.isActive, true),
        inArray(serviceAttendance.memberId, attendedMemberIds),
      ),
    )
    .groupBy(serviceAttendance.memberId);
  const earliestByMember = new Map(earliestRows.map((r) => [r.memberId, r.earliestWeek]));

  // 3) Roll up: per week, count first-time vs returning.
  const byWeek = new Map<string, { firstTime: number; returning: number }>();
  for (const row of attRows) {
    const entry = byWeek.get(row.weekStart) ?? { firstTime: 0, returning: 0 };
    const earliest = earliestByMember.get(row.memberId);
    if (earliest && earliest === row.weekStart) entry.firstTime++;
    else entry.returning++;
    byWeek.set(row.weekStart, entry);
  }

  return Array.from(byWeek.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([weekStart, v]) => ({ weekStart, ...v }));
}
