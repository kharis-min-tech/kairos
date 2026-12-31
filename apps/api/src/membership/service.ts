import { eq, and, or, asc, desc, ilike, inArray, sql, count, lte } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import {
  membershipCohorts,
  membershipInterest,
  membershipSessions,
  membershipEnrollments,
  membershipSessionRecords,
  members,
  branches,
  memberRoles,
  roles,
  serviceAttendance,
} from '@kairos/database';
import type {
  AuthContext,
  MembershipEndedEnrollmentStatus,
  MembershipGraduationReadiness,
  MembershipSessionNumber,
  MembershipWithdrawnReason,
} from '@kairos/types';
import {
  CHURCH_SCOPE,
  LIVE_ENROLLMENT_STATUS,
  MEMBERSHIP_INTEREST_WINDOW_DAYS,
  NotificationEventType,
  evaluateGraduationReadiness,
  isLiveEnrollment,
} from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ConflictError,
  ValidationError,
  paginatedResponse,
} from '@kairos/utils';
import { logger } from '@kairos/utils';
import {
  authHasAnyCapability,
  authHasCapability,
  branchIdsWithCapability,
  ANY_SCOPE,
} from '../lib/grants';
import { resolveLeaderScopeMemberIds } from '../lib/leader-scope';
import { setMembershipClassCompleted } from '../members/service';
import { dispatchNotification } from '../notifications/service';
import { resolveMainPastor } from '../notifications/recipients';
import type { z } from 'zod';
import type {
  createCohortSchema,
  updateCohortSchema,
  listCohortsQuerySchema,
  upsertSessionSchema,
  admitMembersSchema,
  listInterestQuerySchema,
  saveSessionRecordsSchema,
  recordFinalTestSchema,
  recordInductionSchema,
  graduateSchema,
  withdrawEnrollmentSchema,
  listEnrollmentsQuerySchema,
} from './schemas';

// ── Authority ─────────────────────────────────────────────────────────────
//
// Membership cohorts are CHURCH-WIDE, so the branch, fellowship and department
// scopes used everywhere else in the API cannot express authority over them.
// Migration 0048 added a fourth scope kind for exactly this — `church` — and
// one role that uses it, `MembershipAdmin`, carrying `membership:admin`.
//
// EVERY administrative action on this module is that one capability: creating
// and editing cohorts, scheduling sessions, running the interest pool,
// admitting people, marking, graduating. There is no read/write split,
// because the surfaces a plain member needs (browse cohorts, express
// interest, see their own progress) are gated on nothing at all.
//
// Marking used to be delegated to a `membership_cohort_teachers` row. It is
// not any more: admins mark. Teaching is per SESSION, not per cohort, because
// different people teach different sessions of the same cohort — see
// `membershipSessions.teacherId`. A session teacher gets no permissions from
// being named there; it records who taught, nothing else.
//
// Do not reintroduce a branch-scoped membership role. A branch scope cannot
// describe a church-wide cohort, which is the whole reason `church` exists.

function enforceMembershipAdmin(auth: AuthContext): void {
  if (!authHasCapability(auth, 'membership:admin', CHURCH_SCOPE)) {
    throw new ForbiddenError('Only membership admins can administer the membership class');
  }
}

/** Whether the caller may see a whole roster / the pool, without throwing. */
function isMembershipAdmin(auth: AuthContext): boolean {
  return authHasCapability(auth, 'membership:admin', CHURCH_SCOPE);
}

/**
 * Which branch ids the caller can see membership state for as a Champion.
 * Sourced from RBAC grants: any active `membership:branch:read` capability
 * they hold contributes its branch. Empty when they aren't a Champion.
 */
function championBranchIds(auth: AuthContext): string[] {
  const grants = auth.grants ?? [];
  const ids = new Set<string>();
  for (const g of grants) {
    if (g.role !== 'MembershipChampion') continue;
    if (g.scope?.kind !== 'branch') continue;
    if (typeof g.scope.id === 'string') ids.add(g.scope.id);
  }
  return Array.from(ids);
}

// ── Cohorts ───────────────────────────────────────────────────────────────

/**
 * The cohort list, with its enrolment and graduation counts.
 *
 * Membership admins only. Somebody on the waiting list should not be sizing up
 * intakes they cannot put themselves into: admission is the admin team's
 * judgement call, not a queue position. Both clients already gated the query
 * on that capability, but the endpoint did not, so the counts were readable by
 * any signed-in member straight from the API. The `_auth` this used to take
 * was the tell.
 *
 * A member's own cohort is reached through `getCohort` from their enrolment,
 * which has its own check; this is the whole-programme view.
 */
export async function listCohorts(
  db: Database,
  auth: AuthContext,
  query: z.infer<typeof listCohortsQuerySchema>,
) {
  enforceMembershipAdmin(auth);
  const page = query.page ?? 1;
  const limit = query.limit ?? 25;

  const conditions = [];
  if (!query.includeInactive) conditions.push(eq(membershipCohorts.isActive, true));
  if (query.status) conditions.push(eq(membershipCohorts.status, query.status));
  if (query.enrolmentOpen !== undefined) {
    conditions.push(eq(membershipCohorts.enrolmentOpen, query.enrolmentOpen));
  }
  const where = conditions.length ? and(...conditions) : undefined;

  const rows = await db
    .select({
      cohort: membershipCohorts,
      enrolledCount: sql<number>`(
        SELECT COUNT(*)::int FROM ${membershipEnrollments}
        WHERE ${membershipEnrollments.cohortId} = ${membershipCohorts.id}
          AND ${membershipEnrollments.status} = 'enrolled'
      )`,
      graduatedCount: sql<number>`(
        SELECT COUNT(*)::int FROM ${membershipEnrollments}
        WHERE ${membershipEnrollments.cohortId} = ${membershipCohorts.id}
          AND ${membershipEnrollments.status} = 'graduated'
      )`,
      sessionCount: sql<number>`(
        SELECT COUNT(*)::int FROM ${membershipSessions}
        WHERE ${membershipSessions.cohortId} = ${membershipCohorts.id}
      )`,
    })
    .from(membershipCohorts)
    .where(where)
    .orderBy(desc(membershipCohorts.startDate))
    .limit(limit)
    .offset((page - 1) * limit);

  const [total] = await db.select({ value: count() }).from(membershipCohorts).where(where);

  return {
    cohorts: rows.map((r) => ({
      ...r.cohort,
      enrolledCount: r.enrolledCount,
      graduatedCount: r.graduatedCount,
      sessionCount: r.sessionCount,
    })),
    pagination: {
      page,
      limit,
      total: total?.value ?? 0,
      totalPages: Math.ceil((total?.value ?? 0) / limit),
    },
  };
}

export async function getCohort(db: Database, _auth: AuthContext, cohortId: string) {
  const [cohort] = await db
    .select()
    .from(membershipCohorts)
    .where(eq(membershipCohorts.id, cohortId))
    .limit(1);
  if (!cohort) throw new NotFoundError('Cohort not found');

  // Teachers come back on the sessions, not on the cohort: each session names
  // whoever is teaching it, and that varies within a single cohort.
  const sessions = await listSessions(db, cohortId);

  return { ...cohort, sessions };
}

export async function createCohort(
  db: Database,
  auth: AuthContext,
  input: z.infer<typeof createCohortSchema>,
) {
  enforceMembershipAdmin(auth);
  await assertNameFree(db, input.name, null);

  const [created] = await db
    .insert(membershipCohorts)
    .values({
      name: input.name.trim(),
      description: input.description ?? null,
      startDate: input.startDate,
      graduationDate: input.graduationDate ?? null,
      finalTestDeadline: input.finalTestDeadline ?? null,
      status: input.status ?? 'planned',
      enrolmentOpen: input.enrolmentOpen ?? true,
      homeworkPassMark: input.homeworkPassMark ?? 50,
      quizPassMark: input.quizPassMark ?? 50,
      finalTestPassMark: input.finalTestPassMark ?? 50,
      notes: input.notes ?? null,
      createdBy: auth.memberId,
    })
    .returning();

  return created;
}

export async function updateCohort(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  input: z.infer<typeof updateCohortSchema>,
) {
  enforceMembershipAdmin(auth);
  const cohort = await requireCohort(db, cohortId);
  if (input.name && input.name.trim().toLowerCase() !== cohort.name.toLowerCase()) {
    await assertNameFree(db, input.name, cohortId);
  }

  const [updated] = await db
    .update(membershipCohorts)
    .set({
      ...(input.name !== undefined ? { name: input.name.trim() } : {}),
      ...(input.description !== undefined ? { description: input.description } : {}),
      ...(input.startDate !== undefined ? { startDate: input.startDate } : {}),
      ...(input.graduationDate !== undefined ? { graduationDate: input.graduationDate } : {}),
      ...(input.finalTestDeadline !== undefined
        ? { finalTestDeadline: input.finalTestDeadline }
        : {}),
      ...(input.status !== undefined ? { status: input.status } : {}),
      ...(input.enrolmentOpen !== undefined ? { enrolmentOpen: input.enrolmentOpen } : {}),
      ...(input.homeworkPassMark !== undefined
        ? { homeworkPassMark: input.homeworkPassMark }
        : {}),
      ...(input.quizPassMark !== undefined ? { quizPassMark: input.quizPassMark } : {}),
      ...(input.finalTestPassMark !== undefined
        ? { finalTestPassMark: input.finalTestPassMark }
        : {}),
      ...(input.notes !== undefined ? { notes: input.notes } : {}),
      updatedAt: sql`NOW()`,
    })
    .where(eq(membershipCohorts.id, cohortId))
    .returning();

  return updated;
}

/** Soft delete, matching the rest of the codebase. History is never removed. */
export async function archiveCohort(db: Database, auth: AuthContext, cohortId: string) {
  enforceMembershipAdmin(auth);
  await requireCohort(db, cohortId);

  const [{ value: openCount } = { value: 0 }] = await db
    .select({ value: count() })
    .from(membershipEnrollments)
    .where(
      and(
        eq(membershipEnrollments.cohortId, cohortId),
        eq(membershipEnrollments.status, LIVE_ENROLLMENT_STATUS),
      ),
    );
  if (openCount > 0) {
    throw new ConflictError(
      `Cohort still has ${openCount} enrolled member${openCount === 1 ? '' : 's'}. Graduate or withdraw them first.`,
    );
  }

  const [updated] = await db
    .update(membershipCohorts)
    .set({ isActive: false, status: 'cancelled', updatedAt: sql`NOW()` })
    .where(eq(membershipCohorts.id, cohortId))
    .returning();
  return updated;
}

// ── The interest pool ─────────────────────────────────────────────────────
//
// Enrolment is not self-service. A member expresses interest, which puts them
// in a church-wide pool belonging to no cohort, and an admin later admits
// them into a specific intake. See `membershipInterest` in the schema.

/**
 * Settle the pool before anybody looks at it.
 *
 * Lapsing is materialised rather than computed at read time, which means it
 * has to be driven by something. That something is this function, called at
 * the top of every pool read and write. No cron: a scheduled sweep can fail
 * to run and leave the table lying, whereas nothing can observe the pool here
 * without first settling it.
 *
 * Idempotent, and cheap — `idx_membership_interest_expiry` is partial on
 * `status = 'waiting'`, so settled rows are not even in the index.
 */
async function lapseExpiredInterest(db: Database): Promise<void> {
  const newlyLapsed = await db
    .update(membershipInterest)
    .set({ status: 'lapsed', updatedAt: sql`NOW()` })
    .where(
      and(
        eq(membershipInterest.status, 'waiting'),
        lte(membershipInterest.expiresAt, sql`NOW()`),
      ),
    )
    .returning({
      memberId: membershipInterest.memberId,
      branchId: membershipInterest.branchId,
    });

  // Second pass — archive rows that have been in status 'lapsed' for a grace
  // window. 30 days lets an admin catch a fresh lapse (or the ex-waiter
  // re-express interest without the old row lingering) before the entry
  // disappears from every active pool surface. Follows the schema-wide
  // `isActive: false` soft-delete convention (migration 0050 reconciled
  // 0049's earlier `archived_at` shape).
  await db
    .update(membershipInterest)
    .set({ isActive: false, updatedAt: sql`NOW()` })
    .where(
      and(
        eq(membershipInterest.status, 'lapsed'),
        eq(membershipInterest.isActive, true),
        lte(membershipInterest.expiresAt, sql`NOW() - INTERVAL '30 days'`),
      ),
    );

  // Notify branch pastor + Champions of each fresh lapse. The 30-day
  // grace-to-archive is intentionally silent — archival is bookkeeping;
  // lapsing is the pastoral event.
  for (const row of newlyLapsed) {
    void notifyMembershipInterestEnded(db, row.memberId, row.branchId, 'lapsed').catch(
      (err) => logger.error('membership: lapse notification failed', {
        memberId: row.memberId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

/**
 * Express interest in the membership class. The caller's own action; needs no
 * capability, only an approved account.
 *
 * Re-expressing after a lapse or a withdrawal is a NEW row, not a revival of
 * the old one. That is the point of the whole design: the wait restarts, so
 * somebody who drifted away for a season does not silently keep their place
 * in the queue ahead of people who have been turning up.
 */
export async function expressInterest(
  db: Database,
  auth: AuthContext,
  data: {
    preferredClassDay?: string;
    startedAttendingOn?: string;
    attendsAnotherChurch?: boolean;
  } = {},
) {
  await lapseExpiredInterest(db);

  const [me] = await db
    .select({
      homeBranchId: members.homeBranchId,
      // The FLAG, not the date. A member recorded by the onboarding backfill
      // with no remembered date is just as confirmed as one with a date, and
      // keying this guard off the timestamp would invite them to express
      // interest in a class they already sat.
      completed: members.membershipClassCompleted,
    })
    .from(members)
    .where(eq(members.id, auth.memberId))
    .limit(1);
  if (!me) throw new NotFoundError('Member not found');
  if (me.completed) {
    throw new ConflictError('You have already completed the membership class');
  }

  const [openEnrolment] = await db
    .select({ id: membershipEnrollments.id })
    .from(membershipEnrollments)
    .where(
      and(
        eq(membershipEnrollments.memberId, auth.memberId),
        eq(membershipEnrollments.status, LIVE_ENROLLMENT_STATUS),
      ),
    )
    .limit(1);
  if (openEnrolment) {
    throw new ConflictError('You are already enrolled in a membership cohort');
  }

  const [existing] = await db
    .select({ id: membershipInterest.id })
    .from(membershipInterest)
    .where(
      and(
        eq(membershipInterest.memberId, auth.memberId),
        eq(membershipInterest.status, 'waiting'),
      ),
    )
    .limit(1);
  if (existing) {
    throw new ConflictError('You are already on the membership class list');
  }

  const [created] = await db
    .insert(membershipInterest)
    .values({
      memberId: auth.memberId,
      branchId: me.homeBranchId,
      status: 'waiting',
      expiresAt: sql`NOW() + ${`${MEMBERSHIP_INTEREST_WINDOW_DAYS} days`}::interval`,
      preferredClassDay: data.preferredClassDay,
      startedAttendingOn: data.startedAttendingOn,
      attendsAnotherChurch: data.attendsAnotherChurch,
    })
    .returning();

  // Notify the branch pastor so they have a window to raise any concerns
  // before the membership admin team admits this person from the pool.
  // Fire-and-forget: the sign-up flow itself must not fail on a notification
  // problem, and every failure is logged inside dispatchNotification.
  void notifyMembershipInterestExpressed(db, auth.memberId, me.homeBranchId).catch(
    (err) => logger.error('membership: interest-expressed notification failed', {
      memberId: auth.memberId,
      error: err instanceof Error ? err.message : String(err),
    }),
  );

  return created;
}

/**
 * Everyone who receives the membership lifecycle notifications for a member
 * of `branchId`:
 *   - The Main Pastor of that branch (identity, via branch_leadership)
 *   - Every active Membership Champion of that branch (RBAC grant)
 *
 * Membership admins are deliberately NOT included: the pool page + cohort
 * detail are their home surfaces and pushing an email per lifecycle event
 * would be noise. Set-uniqued in case a Champion is also the Main Pastor.
 */
async function branchMembershipNotifyRecipients(
  db: Database,
  branchId: string,
): Promise<string[]> {
  const [pastors, champions] = await Promise.all([
    // Shared with the safeguarding path rather than hand-written twice: the
    // same query lived here and was about to be written a third time for the
    // aged-out-child alert.
    resolveMainPastor(db, branchId),
    db
      .select({ memberId: memberRoles.memberId })
      .from(memberRoles)
      .innerJoin(roles, eq(memberRoles.roleId, roles.id))
      .where(
        and(
          eq(roles.roleName, 'Membership Champion'),
          eq(memberRoles.branchId, branchId),
          eq(memberRoles.scopeKind, 'branch'),
          eq(memberRoles.scopeId, branchId),
          eq(memberRoles.isActive, true),
        ),
      ),
  ]);

  const ids = new Set<string>(pastors);
  for (const c of champions) if (c.memberId) ids.add(c.memberId);
  return Array.from(ids);
}

async function notifyMembershipInterestExpressed(
  db: Database,
  memberId: string,
  branchId: string | null,
): Promise<void> {
  if (!branchId) return;

  const [candidate] = await db
    .select({ firstName: members.firstName, lastName: members.lastName })
    .from(members)
    .where(eq(members.id, memberId))
    .limit(1);
  if (!candidate) return;

  const [branch] = await db
    .select({ branchName: branches.branchName })
    .from(branches)
    .where(eq(branches.id, branchId))
    .limit(1);
  if (!branch) return;

  const recipientMemberIds = await branchMembershipNotifyRecipients(db, branchId);
  if (recipientMemberIds.length === 0) return;

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowMembershipInterestExpressed,
    recipientMemberIds,
    branchId,
    subjectType: 'membership_interest',
    subjectId: memberId,
    payload: {
      candidateName: `${candidate.firstName} ${candidate.lastName}`.trim() || 'A member',
      branchName: branch.branchName,
      poolUrl: buildPoolUrl(),
    },
  });
}

async function notifyMembershipCohortAdmitted(
  db: Database,
  memberId: string,
  cohortId: string,
): Promise<void> {
  const [row] = await db
    .select({
      firstName: members.firstName,
      lastName: members.lastName,
      branchId: members.homeBranchId,
      branchName: branches.branchName,
      cohortName: membershipCohorts.name,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .innerJoin(membershipCohorts, eq(membershipCohorts.id, cohortId))
    .where(eq(members.id, memberId))
    .limit(1);
  if (!row?.branchId) return;

  const recipientMemberIds = await branchMembershipNotifyRecipients(db, row.branchId);
  if (recipientMemberIds.length === 0) return;

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowMembershipCohortAdmitted,
    recipientMemberIds,
    branchId: row.branchId,
    subjectType: 'membership_enrollment',
    subjectId: memberId,
    payload: {
      candidateName: `${row.firstName} ${row.lastName}`.trim() || 'A member',
      cohortName: row.cohortName,
      branchName: row.branchName,
      portalUrl: buildCohortUrl(cohortId),
    },
  });
}

async function notifyMembershipCohortGraduated(
  db: Database,
  memberId: string,
  cohortId: string,
): Promise<void> {
  const [row] = await db
    .select({
      firstName: members.firstName,
      lastName: members.lastName,
      branchId: members.homeBranchId,
      branchName: branches.branchName,
      cohortName: membershipCohorts.name,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .innerJoin(membershipCohorts, eq(membershipCohorts.id, cohortId))
    .where(eq(members.id, memberId))
    .limit(1);
  if (!row?.branchId) return;

  const recipientMemberIds = await branchMembershipNotifyRecipients(db, row.branchId);
  if (recipientMemberIds.length === 0) return;

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowMembershipCohortGraduated,
    recipientMemberIds,
    branchId: row.branchId,
    subjectType: 'membership_enrollment',
    subjectId: memberId,
    payload: {
      candidateName: `${row.firstName} ${row.lastName}`.trim() || 'A member',
      cohortName: row.cohortName,
      branchName: row.branchName,
      portalUrl: buildCohortUrl(cohortId),
    },
  });
}

async function notifyMembershipInterestEnded(
  db: Database,
  memberId: string,
  branchId: string | null,
  reason: 'withdrawn' | 'lapsed',
): Promise<void> {
  if (!branchId) return;

  const [row] = await db
    .select({
      firstName: members.firstName,
      lastName: members.lastName,
      branchName: branches.branchName,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(eq(members.id, memberId))
    .limit(1);
  if (!row) return;

  const recipientMemberIds = await branchMembershipNotifyRecipients(db, branchId);
  if (recipientMemberIds.length === 0) return;

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowMembershipInterestEnded,
    recipientMemberIds,
    branchId,
    subjectType: 'membership_interest',
    subjectId: memberId,
    payload: {
      candidateName: `${row.firstName} ${row.lastName}`.trim() || 'A member',
      branchName: row.branchName,
      reason,
      portalUrl: buildPoolUrl(),
    },
  });
}

function buildPoolUrl(): string {
  const base = (typeof process !== 'undefined' && process.env?.PORTAL_URL) || 'https://ikharis.kharis.org';
  return `${base.replace(/\/$/, '')}/membership/interest`;
}

function buildCohortUrl(cohortId: string): string {
  const base = (typeof process !== 'undefined' && process.env?.PORTAL_URL) || 'https://ikharis.kharis.org';
  return `${base.replace(/\/$/, '')}/membership/${cohortId}`;
}

/** Take yourself back out of the pool. Terminal: re-joining makes a new row. */
export async function withdrawInterest(db: Database, auth: AuthContext) {
  await lapseExpiredInterest(db);

  const [updated] = await db
    .update(membershipInterest)
    .set({ status: 'withdrawn', updatedAt: sql`NOW()` })
    .where(
      and(
        eq(membershipInterest.memberId, auth.memberId),
        eq(membershipInterest.status, 'waiting'),
      ),
    )
    .returning();
  if (!updated) throw new NotFoundError('You are not on the membership class list');

  void notifyMembershipInterestEnded(db, auth.memberId, updated.branchId, 'withdrawn').catch(
    (err) => logger.error('membership: withdraw notification failed', {
      memberId: auth.memberId,
      error: err instanceof Error ? err.message : String(err),
    }),
  );

  return updated;
}

/**
 * The admin's view of the pool.
 *
 * Carries `waitingDays` and `recentAttendanceCount` alongside each name
 * because admission is a judgement call, not a queue: the admin needs to see
 * both who has waited longest and who has actually been around lately.
 * Ordered oldest-first so the longest wait leads.
 */
export async function listInterest(
  db: Database,
  auth: AuthContext,
  query: z.infer<typeof listInterestQuerySchema>,
) {
  enforceMembershipAdmin(auth);
  await lapseExpiredInterest(db);

  const page = query.page ?? 1;
  const limit = query.limit ?? 25;

  const conditions = [
    eq(membershipInterest.status, query.status ?? 'waiting'),
    // Archived rows disappear from the pool page. They still exist for audit
    // — see the sweep in lapseExpiredInterest and migration 0050.
    eq(membershipInterest.isActive, true),
  ];
  if (query.branchId) conditions.push(eq(membershipInterest.branchId, query.branchId));
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(ilike(members.firstName, term), ilike(members.lastName, term)) ?? sql`TRUE`,
    );
  }
  const where = and(...conditions);

  const rows = await db
    .select({
      interest: membershipInterest,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      memberEmail: members.email,
      memberPhone: members.phone,
      branchName: branches.branchName,
      waitingDays: sql<number>`
        EXTRACT(DAY FROM NOW() - ${membershipInterest.expressedAt})::int
      `,
      recentAttendanceCount: sql<number>`(
        SELECT COUNT(*)::int FROM ${serviceAttendance}
        WHERE ${serviceAttendance.memberId} = ${membershipInterest.memberId}
          AND ${serviceAttendance.recordedAt} >= NOW() - INTERVAL '90 days'
      )`,
    })
    .from(membershipInterest)
    .innerJoin(members, eq(membershipInterest.memberId, members.id))
    .leftJoin(branches, eq(membershipInterest.branchId, branches.id))
    .where(where)
    .orderBy(asc(membershipInterest.expressedAt))
    .limit(limit)
    .offset((page - 1) * limit);

  const [total] = await db
    .select({ value: count() })
    .from(membershipInterest)
    .innerJoin(members, eq(membershipInterest.memberId, members.id))
    .where(where);

  return {
    interest: rows.map((r) => ({
      ...r.interest,
      memberFirstName: r.memberFirstName,
      memberLastName: r.memberLastName,
      memberEmail: r.memberEmail,
      memberPhone: r.memberPhone,
      branchName: r.branchName,
      waitingDays: r.waitingDays,
      recentAttendanceCount: r.recentAttendanceCount,
    })),
    pagination: {
      page,
      limit,
      total: total?.value ?? 0,
      totalPages: Math.ceil((total?.value ?? 0) / limit),
    },
  };
}

// ── Sessions ──────────────────────────────────────────────────────────────

export async function listSessions(db: Database, cohortId: string) {
  const rows = await db
    .select({
      session: membershipSessions,
      teacherFirstName: members.firstName,
      teacherLastName: members.lastName,
    })
    .from(membershipSessions)
    .leftJoin(members, eq(membershipSessions.teacherId, members.id))
    .where(eq(membershipSessions.cohortId, cohortId))
    .orderBy(asc(membershipSessions.sessionNumber));

  return rows.map((r) => ({
    ...r.session,
    sessionNumber: r.session.sessionNumber as MembershipSessionNumber,
    teacherFirstName: r.teacherFirstName,
    teacherLastName: r.teacherLastName,
  }));
}

/**
 * Sessions are addressed by their number within the cohort, so this is an
 * upsert rather than a create — there is exactly one session 3 per cohort and
 * scheduling it twice should move it, not duplicate it.
 */
export async function upsertSession(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  input: z.infer<typeof upsertSessionSchema>,
) {
  enforceMembershipAdmin(auth);
  await requireCohort(db, cohortId);

  const [row] = await db
    .insert(membershipSessions)
    .values({
      cohortId,
      sessionNumber: input.sessionNumber,
      title: input.title,
      sessionDate: input.sessionDate ? new Date(input.sessionDate) : null,
      location: input.location ?? null,
      teacherId: input.teacherId ?? null,
      notes: input.notes ?? null,
    })
    .onConflictDoUpdate({
      target: [membershipSessions.cohortId, membershipSessions.sessionNumber],
      set: {
        title: input.title,
        sessionDate: input.sessionDate ? new Date(input.sessionDate) : null,
        location: input.location ?? null,
        teacherId: input.teacherId ?? null,
        notes: input.notes ?? null,
        updatedAt: sql`NOW()`,
      },
    })
    .returning();

  return row;
}

// ── Admission ─────────────────────────────────────────────────────────────

/**
 * Admit people from the pool into a cohort. The ONLY way into a cohort.
 *
 * Members named here who hold a waiting pool entry have it closed as
 * `admitted` in the same breath, so nobody sits in the pool and a cohort at
 * once. Members with no pool entry are still admitted — that is the
 * paper-signup case, where somebody put their name down in person — and their
 * enrolment records `fromPool: false` to say so.
 */
export async function admitMembers(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  input: z.infer<typeof admitMembersSchema>,
) {
  enforceMembershipAdmin(auth);
  await lapseExpiredInterest(db);

  const cohort = await requireCohort(db, cohortId);
  if (cohort.status === 'completed' || cohort.status === 'cancelled') {
    throw new ConflictError(`This cohort is ${cohort.status}`);
  }
  if (!cohort.enrolmentOpen) {
    throw new ConflictError('This cohort is not accepting admissions');
  }

  const rows = await db
    .select({
      id: members.id,
      homeBranchId: members.homeBranchId,
      // The FLAG, not the date — see the note on the same pair in
      // `expressMembershipInterest`. A backfilled Member whose date was never
      // recorded must still be refused a second admission.
      completed: members.membershipClassCompleted,
    })
    .from(members)
    .where(and(inArray(members.id, input.memberIds), eq(members.isActive, true)));

  if (rows.length === 0) throw new NotFoundError('No matching active members');

  // Already a confirmed Member — admitting them again would be a no-op at best
  // and a duplicate certification at worst.
  const admissible = rows.filter((r) => !r.completed);
  if (admissible.length === 0) {
    throw new ConflictError('Every selected member has already completed the class');
  }
  const admissibleIds = admissible.map((r) => r.id);

  // The partial unique index allows only one open enrolment per member, so a
  // member sitting in another cohort surfaces here rather than as a 500.
  const openElsewhere = await db
    .select({ memberId: membershipEnrollments.memberId })
    .from(membershipEnrollments)
    .where(
      and(
        inArray(membershipEnrollments.memberId, admissibleIds),
        eq(membershipEnrollments.status, LIVE_ENROLLMENT_STATUS),
        sql`${membershipEnrollments.cohortId} <> ${cohortId}`,
      ),
    );
  if (openElsewhere.length > 0) {
    throw new ConflictError(
      `${openElsewhere.length} selected member(s) are already enrolled in another cohort`,
    );
  }

  // Which of them came through the pool. Read before the update so the
  // enrolment rows can record their provenance.
  const waiting = await db
    .select({ memberId: membershipInterest.memberId })
    .from(membershipInterest)
    .where(
      and(
        inArray(membershipInterest.memberId, admissibleIds),
        eq(membershipInterest.status, 'waiting'),
      ),
    );
  const fromPool = new Set(waiting.map((r) => r.memberId));

  const created = await db
    .insert(membershipEnrollments)
    .values(
      admissible.map((r) => ({
        cohortId,
        memberId: r.id,
        branchId: r.homeBranchId,
        fromPool: fromPool.has(r.id),
      })),
    )
    // Re-admitting into the same cohort is idempotent rather than an error.
    .onConflictDoNothing({
      target: [membershipEnrollments.cohortId, membershipEnrollments.memberId],
    })
    .returning();

  // Close the pool entries last: if the insert above threw, nobody has been
  // taken out of the pool for an admission that never happened.
  if (fromPool.size > 0) {
    await db
      .update(membershipInterest)
      .set({
        status: 'admitted',
        admittedCohortId: cohortId,
        admittedAt: sql`NOW()`,
        admittedBy: auth.memberId,
        updatedAt: sql`NOW()`,
      })
      .where(
        and(
          inArray(membershipInterest.memberId, [...fromPool]),
          eq(membershipInterest.status, 'waiting'),
        ),
      );
  }

  // One notification per newly-admitted member so the branch pastor and any
  // Champions on that branch can start liaising on class attendance +
  // graduation prep.
  for (const row of created) {
    void notifyMembershipCohortAdmitted(db, row.memberId, cohortId).catch(
      (err) => logger.error('membership: admission notification failed', {
        memberId: row.memberId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  return created;
}

export async function listEnrollments(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  query: z.infer<typeof listEnrollmentsQuerySchema>,
) {
  await requireCohort(db, cohortId);

  const conditions = [eq(membershipEnrollments.cohortId, cohortId)];
  if (query.status) conditions.push(eq(membershipEnrollments.status, query.status));
  if (query.branchId) conditions.push(eq(membershipEnrollments.branchId, query.branchId));
  if (query.search) {
    const term = `%${query.search}%`;
    conditions.push(
      or(ilike(members.firstName, term), ilike(members.lastName, term)) ??
        sql`TRUE`,
    );
  }

  // A cohort is church-wide, so only a membership admin sees the whole roster.
  // A branch leader may see their own people on it and nobody else's, which is
  // what the branch filter below narrows them to.
  if (!isMembershipAdmin(auth)) {
    // Scope-less, then narrowed to `auth.branchId`. A leader granted
    // `branch:write` over Chatham passed the gate and was then shown
    // BRISTOL's enrolments, their home branch, while Chatham's stayed
    // invisible. The branches a grant names are the branches it reaches.
    const writableBranchIds = branchIdsWithCapability(auth, 'branch:write');
    if (writableBranchIds !== 'all' && writableBranchIds.length === 0) {
      throw new ForbiddenError('You do not have access to this cohort roster');
    }
    if (writableBranchIds !== 'all') {
      conditions.push(inArray(membershipEnrollments.branchId, writableBranchIds));
    }
  }

  const rows = await db
    .select({
      enrollment: membershipEnrollments,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      memberEmail: members.email,
      branchName: branches.branchName,
    })
    .from(membershipEnrollments)
    .innerJoin(members, eq(membershipEnrollments.memberId, members.id))
    .leftJoin(branches, eq(membershipEnrollments.branchId, branches.id))
    .where(and(...conditions))
    .orderBy(asc(members.lastName), asc(members.firstName));

  return rows.map((r) => ({
    ...r.enrollment,
    memberFirstName: r.memberFirstName,
    memberLastName: r.memberLastName,
    memberEmail: r.memberEmail,
    branchName: r.branchName,
  }));
}

export async function withdrawEnrollment(
  db: Database,
  auth: AuthContext,
  enrollmentId: string,
  input: z.infer<typeof withdrawEnrollmentSchema>,
) {
  const enrollment = await requireEnrollment(db, enrollmentId);
  // A member may withdraw themselves; otherwise it is an admin action.
  if (enrollment.memberId !== auth.memberId) enforceMembershipAdmin(auth);
  if (enrollment.status === 'graduated') {
    throw new ConflictError('A graduated enrolment cannot be withdrawn');
  }

  const [updated] = await db
    .update(membershipEnrollments)
    .set({
      status: input.reason === 'deferred_to_next' ? 'deferred' : 'withdrawn',
      withdrawnReason: input.reason,
      notes: input.notes ?? enrollment.notes,
      updatedAt: sql`NOW()`,
    })
    .where(eq(membershipEnrollments.id, enrollmentId))
    .returning();

  return updated;
}

// ── Marking ───────────────────────────────────────────────────────────────

/**
 * Bulk roster save: attendance plus homework and quiz marks for one session,
 * in a single write. This mirrors how a teacher actually works — down the
 * register once — rather than forcing one request per member.
 */
export async function saveSessionRecords(
  db: Database,
  auth: AuthContext,
  sessionId: string,
  input: z.infer<typeof saveSessionRecordsSchema>,
) {
  const session = await requireSession(db, sessionId);
  enforceMembershipAdmin(auth);
  const cohort = await requireCohort(db, session.cohortId);

  const enrollmentIds = input.records.map((r) => r.enrollmentId);
  const valid = await db
    .select({ id: membershipEnrollments.id })
    .from(membershipEnrollments)
    .where(
      and(
        inArray(membershipEnrollments.id, enrollmentIds),
        eq(membershipEnrollments.cohortId, session.cohortId),
      ),
    );
  const validIds = new Set(valid.map((v) => v.id));
  const stray = enrollmentIds.filter((id) => !validIds.has(id));
  if (stray.length > 0) {
    throw new ValidationError('Some enrolments do not belong to this cohort');
  }

  const existing = await db
    .select()
    .from(membershipSessionRecords)
    .where(
      and(
        eq(membershipSessionRecords.sessionId, sessionId),
        inArray(membershipSessionRecords.enrollmentId, enrollmentIds),
      ),
    );
  const priorByEnrollment = new Map(existing.map((e) => [e.enrollmentId, e]));

  const saved = [];
  for (const rec of input.records) {
    const prior = priorByEnrollment.get(rec.enrollmentId);

    // Omitted key = leave alone; explicit null = clear. The pass flag is
    // derived here and stored, so a later change to the cohort's pass mark
    // cannot silently re-grade past work.
    const homeworkScore =
      rec.homeworkScore === undefined ? (prior?.homeworkScore ?? null) : rec.homeworkScore;
    const quizScore =
      rec.quizScore === undefined ? (prior?.quizScore ?? null) : rec.quizScore;

    const [row] = await db
      .insert(membershipSessionRecords)
      .values({
        sessionId,
        enrollmentId: rec.enrollmentId,
        attended: rec.attended ?? prior?.attended ?? false,
        homeworkScore,
        homeworkPassed: homeworkScore === null ? null : homeworkScore >= cohort.homeworkPassMark,
        quizScore,
        quizPassed: quizScore === null ? null : quizScore >= cohort.quizPassMark,
        notes: rec.notes === undefined ? (prior?.notes ?? null) : rec.notes,
        recordedBy: auth.memberId,
        recordedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [membershipSessionRecords.sessionId, membershipSessionRecords.enrollmentId],
        set: {
          attended: rec.attended ?? prior?.attended ?? false,
          homeworkScore,
          homeworkPassed:
            homeworkScore === null ? null : homeworkScore >= cohort.homeworkPassMark,
          quizScore,
          quizPassed: quizScore === null ? null : quizScore >= cohort.quizPassMark,
          notes: rec.notes === undefined ? (prior?.notes ?? null) : rec.notes,
          recordedBy: auth.memberId,
          recordedAt: new Date(),
        },
      })
      .returning();
    if (row) saved.push(row);
  }

  return { saved: saved.length, records: saved };
}

export async function recordFinalTest(
  db: Database,
  auth: AuthContext,
  input: z.infer<typeof recordFinalTestSchema>,
) {
  const enrollment = await requireEnrollment(db, input.enrollmentId);
  enforceMembershipAdmin(auth);
  const cohort = await requireCohort(db, enrollment.cohortId);

  const takenAt = input.takenAt ? new Date(input.takenAt) : new Date();

  const [updated] = await db
    .update(membershipEnrollments)
    .set({
      finalTestScore: input.score,
      finalTestPassed: input.score >= cohort.finalTestPassMark,
      finalTestTakenAt: takenAt,
      updatedAt: sql`NOW()`,
    })
    .where(eq(membershipEnrollments.id, input.enrollmentId))
    .returning();

  return updated;
}

export async function recordInduction(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  input: z.infer<typeof recordInductionSchema>,
) {
  enforceMembershipAdmin(auth);
  await requireCohort(db, cohortId);

  const updated = await db
    .update(membershipEnrollments)
    .set({
      inductionAttended: input.attended,
      inductionAttendedAt: input.attended
        ? input.attendedAt
          ? new Date(input.attendedAt)
          : new Date()
        : null,
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(membershipEnrollments.cohortId, cohortId),
        inArray(membershipEnrollments.id, input.enrollmentIds),
      ),
    )
    .returning();

  return { updated: updated.length, enrollments: updated };
}

// ── Readiness + graduation ────────────────────────────────────────────────

async function readinessFor(
  db: Database,
  enrollmentId: string,
): Promise<{ readiness: MembershipGraduationReadiness; records: unknown[] }> {
  const enrollment = await requireEnrollment(db, enrollmentId);
  const cohort = await requireCohort(db, enrollment.cohortId);

  const [{ value: sessionCount } = { value: 0 }] = await db
    .select({ value: count() })
    .from(membershipSessions)
    .where(eq(membershipSessions.cohortId, enrollment.cohortId));

  const records = await db
    .select({
      sessionId: membershipSessionRecords.sessionId,
      enrollmentId: membershipSessionRecords.enrollmentId,
      sessionNumber: membershipSessions.sessionNumber,
      attended: membershipSessionRecords.attended,
      homeworkScore: membershipSessionRecords.homeworkScore,
      homeworkPassed: membershipSessionRecords.homeworkPassed,
      quizScore: membershipSessionRecords.quizScore,
      quizPassed: membershipSessionRecords.quizPassed,
      notes: membershipSessionRecords.notes,
      recordedAt: membershipSessionRecords.recordedAt,
    })
    .from(membershipSessionRecords)
    .innerJoin(
      membershipSessions,
      eq(membershipSessionRecords.sessionId, membershipSessions.id),
    )
    .where(eq(membershipSessionRecords.enrollmentId, enrollmentId))
    .orderBy(asc(membershipSessions.sessionNumber));

  const readiness = evaluateGraduationReadiness({
    sessionCount,
    records: records.map((r) => ({
      sessionNumber: r.sessionNumber as MembershipSessionNumber,
      attended: r.attended,
      homeworkPassed: r.homeworkPassed,
      quizPassed: r.quizPassed,
    })),
    finalTestPassed: enrollment.finalTestPassed,
    finalTestTakenAt: enrollment.finalTestTakenAt?.toISOString() ?? null,
    finalTestDeadline: cohort.finalTestDeadline,
    inductionAttended: enrollment.inductionAttended,
  });

  return { readiness, records };
}

export async function getEnrollmentDetail(
  db: Database,
  auth: AuthContext,
  enrollmentId: string,
) {
  const enrollment = await requireEnrollment(db, enrollmentId);

  // A member may always see their own progress. Everyone else needs to be a
  // membership admin, or a leader over that member's home branch.
  if (enrollment.memberId !== auth.memberId && !isMembershipAdmin(auth)) {
    // Was `enrollment.branchId === auth.branchId` AND a scope-less
    // capability check: the home-branch coupling meant a leader granted
    // `branch:write` over Chatham could open BRISTOL's enrolments and not
    // Chatham's. One scoped check asks the real question instead.
    if (
      !enrollment.branchId ||
      !authHasCapability(auth, 'branch:write', { kind: 'branch', id: enrollment.branchId })
    ) {
      throw new ForbiddenError('You do not have access to this enrolment');
    }
  }

  const [row] = await db
    .select({
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      memberEmail: members.email,
      branchName: branches.branchName,
      cohortName: membershipCohorts.name,
    })
    .from(membershipEnrollments)
    .innerJoin(members, eq(membershipEnrollments.memberId, members.id))
    .innerJoin(membershipCohorts, eq(membershipEnrollments.cohortId, membershipCohorts.id))
    .leftJoin(branches, eq(membershipEnrollments.branchId, branches.id))
    .where(eq(membershipEnrollments.id, enrollmentId))
    .limit(1);

  const { readiness, records } = await readinessFor(db, enrollmentId);

  return { ...enrollment, ...row, records, readiness };
}

/**
 * Graduating is what actually makes someone a Member. It stamps
 * `members.membership_class_completed_at` through the existing
 * `setMembershipClassCompleted`, which also promotes `member_type` and fires
 * the member-confirmed notification — reusing it keeps one code path for
 * certification rather than two that can drift.
 *
 * The gate is enforced per enrolment. `override` skips it but demands a
 * reason, which is written onto the enrolment notes for the audit trail.
 */
export async function graduateMembers(
  db: Database,
  auth: AuthContext,
  cohortId: string,
  input: z.infer<typeof graduateSchema>,
) {
  enforceMembershipAdmin(auth);
  const cohort = await requireCohort(db, cohortId);

  const completedAt = input.completedAt
    ? new Date(input.completedAt)
    : cohort.graduationDate
      ? new Date(cohort.graduationDate)
      : new Date();

  const graduated: string[] = [];
  const blocked: { enrollmentId: string; outstanding: string[] }[] = [];

  for (const enrollmentId of input.enrollmentIds) {
    const enrollment = await requireEnrollment(db, enrollmentId);
    if (enrollment.cohortId !== cohortId) {
      throw new ValidationError('An enrolment does not belong to this cohort');
    }
    if (enrollment.status === 'graduated') continue;

    if (!input.override) {
      const { readiness } = await readinessFor(db, enrollmentId);
      if (!readiness.eligible) {
        blocked.push({ enrollmentId, outstanding: readiness.outstanding });
        continue;
      }
    }

    await db
      .update(membershipEnrollments)
      .set({
        status: 'graduated',
        graduatedAt: completedAt,
        notes: input.override
          ? appendNote(enrollment.notes, `Graduated by override: ${input.overrideReason}`)
          : enrollment.notes,
        updatedAt: sql`NOW()`,
      })
      .where(eq(membershipEnrollments.id, enrollmentId));

    // The single certification path, shared with the manual admin override and
    // with the onboarding backfill. A graduation always knows its date, so
    // this is the one caller that never passes a null one.
    await setMembershipClassCompleted(
      db,
      enrollment.memberId,
      { completed: true, completedAt },
      auth,
    );
    graduated.push(enrollmentId);

    void notifyMembershipCohortGraduated(db, enrollment.memberId, cohortId).catch(
      (err) => logger.error('membership: graduation notification failed', {
        memberId: enrollment.memberId,
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  return { graduated: graduated.length, graduatedIds: graduated, blocked };
}

/** A member's own view of where they are. Never gated. */
/**
 * Everything the caller's own membership screen needs in one call: their
 * enrolment if they have one, their pool entry if they are waiting, and
 * whether they are already a confirmed Member.
 *
 * `interest` is the most recent entry of any status, not just a waiting one,
 * so the screen can say "your place lapsed in March" rather than silently
 * showing the sign-up button again as though nothing had happened.
 */
export async function getMyMembership(db: Database, auth: AuthContext) {
  await lapseExpiredInterest(db);

  const [enrollment] = await db
    .select()
    .from(membershipEnrollments)
    .where(eq(membershipEnrollments.memberId, auth.memberId))
    .orderBy(desc(membershipEnrollments.enrolledAt))
    .limit(1);

  const [interest] = await db
    .select()
    .from(membershipInterest)
    // Archived rows are treated as "never happened" from the caller's own
    // view — otherwise a stale lapsed entry from months ago would keep
    // showing the "your place lapsed on …" message forever. If the row is
    // archived, the user re-joins as if fresh. Row still exists in the DB
    // for audit — see migration 0050.
    .where(and(
      eq(membershipInterest.memberId, auth.memberId),
      eq(membershipInterest.isActive, true),
    ))
    .orderBy(desc(membershipInterest.expressedAt))
    .limit(1);

  const [member] = await db
    .select({
      completed: members.membershipClassCompleted,
      completedAt: members.membershipClassCompletedAt,
    })
    .from(members)
    .where(eq(members.id, auth.memberId))
    .limit(1);

  // Two fields because they answer two questions. `confirmed` is whether the
  // caller is a Member; `confirmedAt` is when, and is null both for someone
  // who is not a Member and for a Member whose date was never recorded. A
  // client that branches on `confirmedAt` alone gets the second case wrong.
  const confirmed = member?.completed ?? false;
  const confirmedAt = member?.completedAt ?? null;

  if (!enrollment) {
    return {
      enrollment: null,
      endedEnrollment: null,
      readiness: null,
      interest: interest ?? null,
      confirmed,
      confirmedAt,
    };
  }

  // The query above deliberately takes the latest enrolment of ANY status,
  // because an ending is worth reporting and a member removed from a cohort
  // should be told rather than quietly shown the sign-up path again. What it
  // must never do is hand an ended enrolment back in the `enrollment` field:
  // every client treats that field as "the class you are in", and a
  // withdrawn row arriving there is what rendered as "In progress" to
  // somebody an admin had already removed. Sorted into its own field, with
  // no readiness attached, there is nothing left to render by mistake.
  if (!isLiveEnrollment(enrollment)) {
    const [cohort] = await db
      .select({ name: membershipCohorts.name })
      .from(membershipCohorts)
      .where(eq(membershipCohorts.id, enrollment.cohortId))
      .limit(1);

    return {
      enrollment: null,
      endedEnrollment: {
        cohortId: enrollment.cohortId,
        cohortName: cohort?.name ?? 'the membership class',
        status: enrollment.status as MembershipEndedEnrollmentStatus,
        withdrawnReason: enrollment.withdrawnReason as MembershipWithdrawnReason | null,
        endedAt: enrollment.updatedAt.toISOString(),
      },
      readiness: null,
      interest: interest ?? null,
      confirmed,
      confirmedAt,
    };
  }

  const detail = await getEnrollmentDetail(db, auth, enrollment.id);
  return {
    enrollment: detail,
    endedEnrollment: null,
    readiness: detail.readiness,
    interest: interest ?? null,
    confirmed,
    confirmedAt,
  };
}

// ── Champion's branch view ────────────────────────────────────────────────

/**
 * Read-only view for a Membership Champion (or admin). Their branch's
 * waitlist entries + members currently admitted into a cohort.
 *
 * A Champion holding grants for multiple branches sees the union across
 * every branch they cover. Not paginated: a branch's live pool + cohort
 * enrolments never exceed a few dozen rows.
 */
export async function getBranchMembershipView(
  db: Database,
  auth: AuthContext,
  query: { waitlistPage: number; enrolledPage: number; limit: number } = {
    waitlistPage: 1,
    enrolledPage: 1,
    limit: 50,
  },
) {
  await lapseExpiredInterest(db);

  const admin = isMembershipAdmin(auth);
  const branchIds = admin ? [] : championBranchIds(auth);

  // Three tiers of sight, narrowing as they go.
  //
  //   Membership Admin → every branch
  //   Champion         → the branches they are champion of
  //   Group leader     → their own people, wherever those people sit
  //
  // The last one is a member-ID narrowing rather than a branch one: a
  // fellowship leader has no branch-wide standing and should not acquire any
  // here, but they do need to know that someone they shepherd is on the
  // waitlist or part-way through a cohort. Null means no sight at all here,
  // not unrestricted sight.
  //
  // The group-capability check is load-bearing, not belt-and-braces.
  // `resolveLeaderScopeMemberIds` answers `[auth.memberId]` for a caller who
  // leads nothing, which is right for a report ("the rows about you") and
  // wrong here, where a non-empty answer is read as "this caller leads
  // people" and decides whether the 403 below fires. Asking for the
  // capability first keeps that inference true: only someone who could lead
  // a group reaches the call at all.
  const ledMemberIds =
    admin ||
    branchIds.length > 0 ||
    !authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read')
      ? null
      : await resolveLeaderScopeMemberIds(db, auth, auth.branchId);
  const leadsPeople = !!ledMemberIds && ledMemberIds.length > 0;

  if (!admin && branchIds.length === 0 && !leadsPeople) {
    throw new ForbiddenError(
      'You are not a Membership Champion of any branch, and you lead no group',
    );
  }

  /** The one narrowing clause all four queries below share. */
  const narrow = <C extends { branchId: unknown; memberId: unknown }>(t: C) =>
    admin
      ? undefined
      : branchIds.length > 0
        ? inArray(t.branchId as never, branchIds)
        : inArray(t.memberId as never, ledMemberIds!);

  const waitlistWhere = and(
    eq(membershipInterest.status, 'waiting'),
    eq(membershipInterest.isActive, true),
    narrow(membershipInterest),
  );

  // The two lists page independently: they are different lists on one screen
  // and moving through one has no business moving the other. Each carries its
  // own total because both clients render the count as a heading, and a
  // heading that counts the rows loaded rather than the people waiting is
  // worse than no heading.
  const waitlistOffset = (query.waitlistPage - 1) * query.limit;
  const enrolledOffset = (query.enrolledPage - 1) * query.limit;

  const waitlistRows = await db
    .select({
      id: membershipInterest.id,
      memberId: membershipInterest.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      branchId: membershipInterest.branchId,
      branchName: branches.branchName,
      expressedAt: membershipInterest.expressedAt,
      expiresAt: membershipInterest.expiresAt,
      waitingDays: sql<number>`
        EXTRACT(DAY FROM NOW() - ${membershipInterest.expressedAt})::int
      `,
    })
    .from(membershipInterest)
    .innerJoin(members, eq(membershipInterest.memberId, members.id))
    .leftJoin(branches, eq(membershipInterest.branchId, branches.id))
    .where(waitlistWhere)
    .orderBy(asc(membershipInterest.expressedAt))
    .limit(query.limit)
    .offset(waitlistOffset);

  const [waitlistTotal] = await db
    .select({ value: count() })
    .from(membershipInterest)
    .where(waitlistWhere);

  const enrolledWhere = and(
    eq(membershipEnrollments.status, LIVE_ENROLLMENT_STATUS),
    narrow(membershipEnrollments),
  );

  const enrolledRows = await db
    .select({
      enrollmentId: membershipEnrollments.id,
      memberId: membershipEnrollments.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      branchId: membershipEnrollments.branchId,
      branchName: branches.branchName,
      cohortId: membershipEnrollments.cohortId,
      cohortName: membershipCohorts.name,
      cohortStatus: membershipCohorts.status,
      enrolledAt: membershipEnrollments.enrolledAt,
    })
    .from(membershipEnrollments)
    .innerJoin(members, eq(membershipEnrollments.memberId, members.id))
    .leftJoin(branches, eq(membershipEnrollments.branchId, branches.id))
    .innerJoin(membershipCohorts, eq(membershipEnrollments.cohortId, membershipCohorts.id))
    .where(enrolledWhere)
    .orderBy(desc(membershipEnrollments.enrolledAt))
    .limit(query.limit)
    .offset(enrolledOffset);

  const [enrolledTotal] = await db
    .select({ value: count() })
    .from(membershipEnrollments)
    .where(enrolledWhere);

  return {
    waitlist: paginatedResponse(
      waitlistRows,
      waitlistTotal!.value,
      query.waitlistPage,
      query.limit,
    ),
    enrolled: paginatedResponse(
      enrolledRows,
      enrolledTotal!.value,
      query.enrolledPage,
      query.limit,
    ),
  };
}

// ── Small helpers ─────────────────────────────────────────────────────────

async function requireCohort(db: Database, cohortId: string) {
  const [cohort] = await db
    .select()
    .from(membershipCohorts)
    .where(eq(membershipCohorts.id, cohortId))
    .limit(1);
  if (!cohort) throw new NotFoundError('Cohort not found');
  return cohort;
}

async function requireSession(db: Database, sessionId: string) {
  const [session] = await db
    .select()
    .from(membershipSessions)
    .where(eq(membershipSessions.id, sessionId))
    .limit(1);
  if (!session) throw new NotFoundError('Session not found');
  return session;
}

async function requireEnrollment(db: Database, enrollmentId: string) {
  const [enrollment] = await db
    .select()
    .from(membershipEnrollments)
    .where(eq(membershipEnrollments.id, enrollmentId))
    .limit(1);
  if (!enrollment) throw new NotFoundError('Enrolment not found');
  return enrollment;
}

/**
 * Cohort names are how people refer to a run, so a duplicate is a real
 * conflict. The DB has a partial unique index on LOWER(name); this check turns
 * that into a clean 409 instead of a driver error.
 */
async function assertNameFree(db: Database, name: string, exceptId: string | null) {
  const conditions = [
    sql`LOWER(${membershipCohorts.name}) = LOWER(${name.trim()})`,
    eq(membershipCohorts.isActive, true),
  ];
  if (exceptId) conditions.push(sql`${membershipCohorts.id} <> ${exceptId}`);
  const [clash] = await db
    .select({ id: membershipCohorts.id })
    .from(membershipCohorts)
    .where(and(...conditions))
    .limit(1);
  if (clash) throw new ConflictError(`A cohort named "${name.trim()}" already exists`);
}

function appendNote(existing: string | null, addition: string): string {
  return existing ? `${existing}\n${addition}` : addition;
}
