import { eq, and, isNotNull, lte, gte, asc, desc, sql, notExists } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import {
  memberFollowups,
  members,
  branches,
  fellowshipMembers,
  departmentMembers,
  formSubmissions,
} from '@kairos/database';
import { alias } from 'drizzle-orm/pg-core';
import type { AuthContext } from '@kairos/types';
import { NotFoundError, ForbiddenError } from '@kairos/utils';
import { authHasCapability } from '../lib/grants';
import {
  hasActiveAssignment,
  assignedSubjectIds,
  type FollowupContext,
  type FollowupTier,
} from '../lib/followup-tier';
import { dispatchConcernsRaised } from '../notifications/concerns';
import { auditConcernAmendment } from './concern-audit';
import type {
  CreateBranchFollowupInput,
  UpdateBranchFollowupInput,
  FollowupQueueQuery,
} from './schemas';

/**
 * Branch-context follow-ups, and the two queues of people who need one.
 *
 * The branch is the context that everybody has. People in no fellowship and no
 * department have only that one — before 0052 they could not be followed up at
 * all — and a pastor following up a member who IS in a group may still choose
 * it deliberately, because a pastoral visit is a branch-level act rather than
 * a fellowship one.
 *
 * Writing here requires `branch:write` on the target branch. That is what stops
 * a fellowship leader logging a branch-context row: they can only reach the
 * fellowship route, which stamps its own context.
 */

/** How recently someone must have visited to still count as a new first-timer. */
const FIRST_TIMER_WINDOW_DAYS = 60;

/**
 * Branch-tier authority, required to READ the three queues.
 *
 * Deliberately not the tier below. The queues are the assigner's view — who
 * has arrived, who is in no group, who is overdue across the whole branch —
 * and handing those to an assignee would undo the narrowing the tier exists
 * for. An assignee's own people reach them through `/api/me/followups`
 * instead, which is the inbox they already have.
 */
function enforceBranchWrite(auth: AuthContext, branchId: string) {
  if (auth.systemRole === 'admin') return;
  if (!authHasCapability(auth, 'branch:write', { kind: 'branch', id: branchId })) {
    throw new ForbiddenError('You cannot record branch follow-ups in this branch');
  }
}

/** Is the caller branch-tier authority here, as opposed to somebody assigned? */
function isBranchLead(auth: AuthContext, branchId: string): boolean {
  if (auth.systemRole === 'admin') return true;
  return authHasCapability(auth, 'branch:write', { kind: 'branch', id: branchId });
}

/**
 * What the caller is on this branch's follow-ups.
 *
 * The same tier the two group services resolve, and for the same reason: being
 * assigned a person is what confers the right to follow them up (ruled
 * 09/12/2026). The branch context is where the Follow-Up Team works, so this
 * is the one that carries the people in no fellowship and no department —
 * exactly the set the ruling was about.
 *
 * `subjectId` narrows the assignee test to one person. Pass it wherever the
 * operation is ABOUT a member.
 */
async function resolveBranchTier(
  db: Database,
  auth: AuthContext,
  branchId: string,
  subjectId?: string,
): Promise<FollowupTier> {
  if (isBranchLead(auth, branchId)) return 'lead';

  const ctx: FollowupContext = { kind: 'branch', branchId };
  const assigned = subjectId
    ? await hasActiveAssignment(db, auth, ctx, subjectId)
    : (await assignedSubjectIds(db, auth, ctx)).length > 0;
  if (assigned) return 'assignee';

  throw new ForbiddenError(
    'Only branch leadership, or someone assigned this member, can record branch follow-ups here',
  );
}

/** Admins may name a branch; everyone else is pinned to their own. */
function resolveQueueBranch(auth: AuthContext, requested?: string): string {
  if (!requested) return auth.branchId;
  if (auth.systemRole === 'admin') return requested;
  if (requested !== auth.branchId) {
    throw new ForbiddenError('You can only read follow-up queues in your own branch');
  }
  return requested;
}

export async function createBranchFollowup(
  db: Database,
  auth: AuthContext,
  input: CreateBranchFollowupInput,
) {
  const [subject] = await db
    .select({ id: members.id, homeBranchId: members.homeBranchId })
    .from(members)
    .where(and(eq(members.id, input.memberId), eq(members.isActive, true)))
    .limit(1);
  if (!subject) throw new NotFoundError('Member not found');

  // The follow-up belongs to the subject's own branch, not the caller's — an
  // admin acting across branches must not file it under theirs.
  //
  // Narrowed to the subject: a Follow-Up Team member handed Grace must not be
  // able to log on Michael. An assignee who may log may also raise a welfare
  // or safeguarding concern from the same form — anyone who can log can flag
  // (ruled 09/12/2026). They put something into the inbox; they still cannot
  // read it.
  await resolveBranchTier(db, auth, subject.homeBranchId, input.memberId);

  const [created] = await db
    .insert(memberFollowups)
    .values({
      // Declared, never inferred. This row is branch-context even when the
      // subject also belongs to a fellowship or a department, because that is
      // the relationship the caller acted under.
      contextKind: 'branch',
      fellowshipId: null,
      departmentId: null,
      branchId: subject.homeBranchId,
      memberId: input.memberId,
      recordedById: auth.memberId,
      assignedToId: input.assignedToId ?? null,
      contactedAt: input.contactedAt ? new Date(input.contactedAt) : new Date(),
      contactMethod: input.contactMethod,
      contactStatus: input.contactStatus,
      type: input.type,
      methods: input.methods ?? null,
      contactReached: input.contactReached ?? null,
      interestLevel: input.interestLevel ?? null,
      visitKind: input.visitKind ?? null,
      visitAnnounced: input.visitAnnounced ?? null,
      visitArrivalAt: input.visitArrivalAt ? new Date(input.visitArrivalAt) : null,
      visitDepartureAt: input.visitDepartureAt ? new Date(input.visitDepartureAt) : null,
      visitOutcome: input.visitOutcome ?? null,
      companionMemberIds: input.companionMemberIds ?? null,
      welfareConcern: input.welfareConcern ?? false,
      safeguardingConcern: input.safeguardingConcern ?? false,
      durationMinutes: input.durationMinutes ?? null,
      notes: input.notes ?? null,
      nextFollowUpDate: input.nextFollowUpDate ?? null,
    })
    .returning();

  // Awaited, not floated: CF Workers cancel un-awaited promises the moment the
  // response returns, so a .catch(...) tail never runs and nobody is told.
  // dispatchConcernsRaised swallows its own errors, so this cannot fail the
  // write that has already happened.
  await dispatchConcernsRaised(db, {
    branchId: subject.homeBranchId,
    followupId: created!.id,
    welfare: created!.welfareConcern,
    safeguarding: created!.safeguardingConcern,
  });

  return created!;
}

/**
 * Correct a branch-context follow-up.
 *
 * **There is no delete counterpart, and the absence is the design.** Decided
 * 12/12/2026: a follow-up is a contact record, a welfare or safeguarding
 * concern lives on one, and these are corrected rather than destroyed. The
 * same change removed the fellowship and department delete routes, which until
 * then let a group lead erase a safeguarding concern with no audit trail while
 * a branch pastor could not touch a branch one at all. That asymmetry was an
 * accident; this is the deliberate version of it.
 *
 * So this function is the ONLY way a mistake on a branch follow-up gets fixed,
 * and the only way a concern leaves the inbox. Both of those are why the
 * concern flags are audited below.
 *
 * A row belonging to a fellowship or a department is refused here even when
 * the caller could edit it through that group's own route. Context is declared
 * at the point of writing and never inferred, and editing across the boundary
 * would make attribution ambiguous in exactly the records where it matters.
 */
export async function updateBranchFollowup(
  db: Database,
  auth: AuthContext,
  followupId: string,
  input: UpdateBranchFollowupInput,
) {
  const [existing] = await db
    .select({
      id: memberFollowups.id,
      branchId: memberFollowups.branchId,
      contextKind: memberFollowups.contextKind,
      memberId: memberFollowups.memberId,
      // Selected for the assignee check below. Until the tier existed nobody
      // but branch leadership could reach this function at all.
      recordedById: memberFollowups.recordedById,
      welfareConcern: memberFollowups.welfareConcern,
      safeguardingConcern: memberFollowups.safeguardingConcern,
    })
    .from(memberFollowups)
    .where(eq(memberFollowups.id, followupId))
    .limit(1);
  if (!existing) throw new NotFoundError('Followup not found');
  if (existing.contextKind !== 'branch') {
    // Not a 403: the caller may well be allowed to edit this record, just not
    // through this door. Naming the right one is more useful than refusing.
    throw new NotFoundError('Followup not found in the branch context');
  }

  // The record's own branch, not the caller's. Same rule as creating one.
  const tier = await resolveBranchTier(db, auth, existing.branchId, existing.memberId);

  // An assignee corrects their own record and nobody else's. A follow-up is
  // never deletable and editing is the only fix, so letting an assignee edit
  // the pastor's notes would hand them the only mutation path there is over
  // somebody else's account of a conversation.
  if (tier === 'assignee' && existing.recordedById !== auth.memberId) {
    throw new ForbiddenError('You can only edit follow-ups you recorded');
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.assignedToId !== undefined) patch.assignedToId = input.assignedToId;
  if (input.contactedAt !== undefined) patch.contactedAt = new Date(input.contactedAt);
  if (input.contactMethod !== undefined) patch.contactMethod = input.contactMethod;
  if (input.contactStatus !== undefined) patch.contactStatus = input.contactStatus;
  if (input.type !== undefined) patch.type = input.type;
  if (input.methods !== undefined) patch.methods = input.methods;
  if (input.contactReached !== undefined) patch.contactReached = input.contactReached;
  if (input.interestLevel !== undefined) patch.interestLevel = input.interestLevel;
  if (input.visitKind !== undefined) patch.visitKind = input.visitKind;
  if (input.visitAnnounced !== undefined) patch.visitAnnounced = input.visitAnnounced;
  if (input.visitArrivalAt !== undefined) {
    patch.visitArrivalAt = input.visitArrivalAt ? new Date(input.visitArrivalAt) : null;
  }
  if (input.visitDepartureAt !== undefined) {
    patch.visitDepartureAt = input.visitDepartureAt ? new Date(input.visitDepartureAt) : null;
  }
  if (input.visitOutcome !== undefined) patch.visitOutcome = input.visitOutcome;
  if (input.companionMemberIds !== undefined) patch.companionMemberIds = input.companionMemberIds;
  if (input.welfareConcern !== undefined) patch.welfareConcern = input.welfareConcern;
  if (input.safeguardingConcern !== undefined) patch.safeguardingConcern = input.safeguardingConcern;
  if (input.durationMinutes !== undefined) patch.durationMinutes = input.durationMinutes;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.nextFollowUpDate !== undefined) patch.nextFollowUpDate = input.nextFollowUpDate;

  const [updated] = await db
    .update(memberFollowups)
    .set(patch)
    .where(eq(memberFollowups.id, followupId))
    .returning();

  // Unticking the box is the delete we took away, so it is written down.
  await auditConcernAmendment(db, auth, {
    followupId,
    branchId: existing.branchId,
    contextKind: 'branch',
    before: existing,
    after: updated!,
  });

  // Only on the false -> true transition, as in the two group services.
  await dispatchConcernsRaised(db, {
    branchId: existing.branchId,
    followupId,
    welfare: updated!.welfareConcern && !existing.welfareConcern,
    safeguarding: updated!.safeguardingConcern && !existing.safeguardingConcern,
  });

  return updated!;
}

export interface FollowupQueueRow {
  memberId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  memberType: string;
  branchName: string | null;
  /** When they first appeared, or null if unknown. */
  since: string | null;
  /** Who brought them, when the first-timer form recorded it. */
  invitedByName: string | null;
}

/**
 * First-timers nobody has contacted yet.
 *
 * Sourced from the first-timer form rather than from `member_type`, because
 * that is what actually marks an arrival — the form mints the member shell.
 * A visitor who walked in and one who came on an invite are both here; the
 * invite shows in `invitedByName`.
 *
 * This is a welcome motion on a short clock, which is why it is a separate
 * queue from the drift motion below rather than one "needs follow-up" list.
 */
export async function listFirstTimersNeedingFollowup(
  db: Database,
  auth: AuthContext,
  query: FollowupQueueQuery,
): Promise<FollowupQueueRow[]> {
  const branchId = resolveQueueBranch(auth, query.branchId);
  enforceBranchWrite(auth, branchId);

  const since = new Date(Date.now() - FIRST_TIMER_WINDOW_DAYS * 24 * 60 * 60 * 1000);
  const inviter = alias(members, 'inviter');

  const rows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      phone: members.phone,
      email: members.email,
      memberType: members.memberType,
      branchName: branches.branchName,
      since: formSubmissions.createdAt,
      payload: formSubmissions.payload,
      inviterFirstName: inviter.firstName,
      inviterLastName: inviter.lastName,
    })
    .from(formSubmissions)
    .innerJoin(members, eq(formSubmissions.subjectMemberId, members.id))
    .leftJoin(branches, eq(members.homeBranchId, branches.id))
    // The inviter is a real member reference on new submissions; older ones
    // only carry a typed name, which readInvitedBy falls back to.
    .leftJoin(
      inviter,
      sql`${inviter.id}::text = ${formSubmissions.payload}->>'invitedByMemberId'`,
    )
    .where(
      and(
        eq(formSubmissions.formType, 'first_time_visitor'),
        eq(formSubmissions.branchId, branchId),
        gte(formSubmissions.createdAt, since),
        eq(members.isActive, true),
        // Nobody has followed them up in any context yet.
        notExists(
          db
            .select({ one: sql`1` })
            .from(memberFollowups)
            .where(eq(memberFollowups.memberId, members.id)),
        ),
      ),
    )
    .orderBy(desc(formSubmissions.createdAt))
    .limit(query.limit);

  return rows.map((r) => ({
    memberId: r.memberId,
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    email: r.email,
    memberType: r.memberType,
    branchName: r.branchName,
    since: (r.since as Date).toISOString(),
    invitedByName:
      r.inviterFirstName && r.inviterLastName
        ? `${r.inviterFirstName} ${r.inviterLastName}`
        : readInvitedBy(r.payload),
  }));
}

/** Legacy fallback: submissions made before the picker carry a typed name. */
function readInvitedBy(payload: unknown): string | null {
  if (!payload || typeof payload !== 'object') return null;
  const value = (payload as Record<string, unknown>).invitedBy;
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : null;
}

/**
 * Members who belong to no fellowship and no department.
 *
 * A retention motion on a long clock: these people are already part of the
 * church and are drifting, as opposed to the first-timers above who are
 * arriving. Same record, different urgency, so a different queue.
 */
export async function listMembersWithoutGroup(
  db: Database,
  auth: AuthContext,
  query: FollowupQueueQuery,
): Promise<FollowupQueueRow[]> {
  const branchId = resolveQueueBranch(auth, query.branchId);
  enforceBranchWrite(auth, branchId);

  const rows = await db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      phone: members.phone,
      email: members.email,
      memberType: members.memberType,
      branchName: branches.branchName,
      since: members.createdAt,
    })
    .from(members)
    .leftJoin(branches, eq(members.homeBranchId, branches.id))
    .where(
      and(
        eq(members.homeBranchId, branchId),
        eq(members.isActive, true),
        // Children are followed up through their guardian, not directly.
        sql`${members.memberType} <> 'child'`,
        notExists(
          db
            .select({ one: sql`1` })
            .from(fellowshipMembers)
            .where(
              and(
                eq(fellowshipMembers.memberId, members.id),
                eq(fellowshipMembers.isActive, true),
              ),
            ),
        ),
        notExists(
          db
            .select({ one: sql`1` })
            .from(departmentMembers)
            .where(
              and(
                eq(departmentMembers.memberId, members.id),
                eq(departmentMembers.isActive, true),
              ),
            ),
        ),
      ),
    )
    .orderBy(desc(members.createdAt))
    .limit(query.limit);

  return rows.map((r) => ({
    memberId: r.memberId,
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    email: r.email,
    memberType: r.memberType,
    branchName: r.branchName,
    since: (r.since as Date).toISOString(),
    invitedByName: null,
  }));
}

export interface DueFollowupRow {
  id: string;
  memberId: string;
  firstName: string;
  lastName: string;
  contextKind: string;
  nextFollowUpDate: string | null;
  assignedToId: string | null;
}

/**
 * Follow-ups whose next contact date has come due, across every context the
 * caller can see.
 *
 * Ordered OLDEST due date first (ruled 14/12/2026). It was `desc`, newest
 * first, which combined with the 50-row default to hide exactly the wrong
 * people: someone three weeks overdue sorted BELOW someone overdue since
 * yesterday and fell off the end of the page. A care queue is triaged by who
 * has waited longest, so the top of this list is now the person most overdue.
 *
 * Still capped rather than paginated — `limit` maxes at 100 and there is no
 * `page`. That is tracked as its own piece of work across every queue; the
 * ordering is what decides whether the cap hides the urgent rows or the
 * quiet ones.
 */
export async function listDueFollowups(
  db: Database,
  auth: AuthContext,
  query: FollowupQueueQuery,
): Promise<DueFollowupRow[]> {
  const branchId = resolveQueueBranch(auth, query.branchId);
  enforceBranchWrite(auth, branchId);

  const today = new Date().toISOString().slice(0, 10);

  const rows = await db
    .select({
      id: memberFollowups.id,
      memberId: memberFollowups.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      contextKind: memberFollowups.contextKind,
      nextFollowUpDate: memberFollowups.nextFollowUpDate,
      assignedToId: memberFollowups.assignedToId,
    })
    .from(memberFollowups)
    .innerJoin(members, eq(memberFollowups.memberId, members.id))
    .where(
      and(
        eq(memberFollowups.branchId, branchId),
        isNotNull(memberFollowups.nextFollowUpDate),
        lte(memberFollowups.nextFollowUpDate, today),
        eq(members.isActive, true),
      ),
    )
    .orderBy(asc(memberFollowups.nextFollowUpDate))
    .limit(query.limit);

  return rows;
}
