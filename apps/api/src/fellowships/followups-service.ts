import { eq, and, desc, sql, inArray } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '@kairos/database';
import { authHasCapability } from '../lib/grants';
import {
  memberFollowups,
  fellowshipMembers,
  fellowships,
  members,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  ForbiddenError,
  NotFoundError,
  ValidationError,
} from '@kairos/utils';
import { enforceScopeAllows } from '../lib/scope';
import {
  hasActiveAssignment,
  assignedSubjectIds,
  type FollowupContext,
  type FollowupTier,
} from '../lib/followup-tier';
import { authHasAnyCapability, ANY_SCOPE } from '../lib/grants';
import { dispatchConcernsRaised } from '../notifications/concerns';
import { auditConcernAmendment } from '../followups/concern-audit';

const DEFAULT_OVERDUE_DAYS = 7;

async function loadFellowship(db: Database, fellowshipId: string) {
  const [fellowship] = await db
    .select({
      id: fellowships.id,
      branchId: fellowships.branchId,
      leaderId: fellowships.leaderId,
      coLeaderId: fellowships.coLeaderId,
      isActive: fellowships.isActive,
    })
    .from(fellowships)
    .where(and(eq(fellowships.id, fellowshipId), eq(fellowships.isActive, true)));

  if (!fellowship) throw new NotFoundError('Fellowship not found');
  return fellowship;
}

function enforceBranchScope(auth: AuthContext, fellowship: { branchId: string }) {
  if (fellowship.branchId === auth.branchId) return;
  // Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability over ANY branch, so a
  // grant over one branch passed this check for every other one. A grant is
  // effective only where it was granted; the model is attendance/service.ts.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId })) return;
  throw new ForbiddenError('You can only access fellowships in your branch');
}

type FellowshipRow = {
  id: string;
  branchId: string;
  leaderId: string | null;
  coLeaderId: string | null;
};

function fellowshipContext(fellowship: FellowshipRow): FollowupContext {
  return { kind: 'fellowship', branchId: fellowship.branchId, fellowshipId: fellowship.id };
}

/**
 * Whether the caller is the fellowship's leadership, as opposed to somebody
 * the leadership handed people to.
 *
 * Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
 * scope is true when the caller holds the capability over ANY branch, so a
 * grant over one branch passed this check for every other one. A grant is
 * effective only where it was granted; the model is attendance/service.ts.
 */
function isFellowshipLead(auth: AuthContext, fellowship: FellowshipRow): boolean {
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId })) return true;
  const named =
    authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read') &&
    (fellowship.leaderId === auth.memberId || fellowship.coLeaderId === auth.memberId);
  if (named) {
    enforceScopeAllows(auth, 'fellowship', fellowship.id);
    return true;
  }
  return false;
}

/**
 * What the caller is on this fellowship's follow-ups: `'lead'`, `'assignee'`,
 * or refused. The department twin carries the full reasoning; this is
 * deliberately the same shape, because the two services are near-identical and
 * a divergence here would be a difference nobody intended.
 *
 * `subjectId` narrows the assignee test to one person. Pass it wherever the
 * operation is ABOUT a member; omit it on the group-wide lists, where an
 * assignee is asking for their own rows and the read narrowing decides what
 * comes back.
 */
async function resolveFollowupTier(
  db: Database,
  auth: AuthContext,
  fellowship: FellowshipRow,
  subjectId?: string,
): Promise<FollowupTier> {
  if (isFellowshipLead(auth, fellowship)) return 'lead';

  const ctx = fellowshipContext(fellowship);
  const assigned = subjectId
    ? await hasActiveAssignment(db, auth, ctx, subjectId)
    : (await assignedSubjectIds(db, auth, ctx)).length > 0;

  if (assigned) return 'assignee';

  throw new ForbiddenError(
    'Only fellowship leaders, or someone assigned this member, can perform this action',
  );
}

/**
 * The read narrowing that makes the tier real. See the department twin: an
 * assignee who could read the leader's notes would have been handed the
 * fellowship's whole pastoral record by being given one person to ring.
 */
function narrowToOwnRows(tier: FollowupTier, auth: AuthContext) {
  return tier === 'assignee' ? [eq(memberFollowups.recordedById, auth.memberId)] : [];
}

/**
 * Load the fellowship, check the branch, and resolve the caller's tier.
 *
 * Returns both, because every caller needs the tier to narrow its reads and
 * the row to know the branch. It used to return the row alone, which is what
 * made the lead-or-nothing guard invisible at the call sites.
 */
async function enforceFellowshipAccess(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  subjectId?: string,
): Promise<{ fellowship: FellowshipRow; tier: FollowupTier }> {
  const fellowship = await loadFellowship(db, fellowshipId);
  enforceBranchScope(auth, fellowship);
  const tier = await resolveFollowupTier(db, auth, fellowship, subjectId);
  return { fellowship, tier };
}

async function ensureMemberInFellowship(
  db: Database,
  fellowshipId: string,
  memberId: string,
) {
  const [row] = await db
    .select({ id: fellowshipMembers.id })
    .from(fellowshipMembers)
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.memberId, memberId),
        eq(fellowshipMembers.isActive, true),
      ),
    );
  if (!row) throw new ValidationError('Member is not part of this fellowship');
}

export interface CreateFellowshipFollowupInput {
  contactMethod: string;
  contactStatus: string;
  contactedAt?: string;
  durationMinutes?: number | null;
  notes?: string | null;
  nextFollowUpDate?: string | null;
  assignedToId?: string | null;
  // 0046 visit-shape fields
  type?: 'contact' | 'visit';
  methods?: string[];
  contactReached?: boolean;
  interestLevel?: 'interested' | 'not_interested' | 'undecided';
  visitKind?: 'in_person' | 'virtual';
  visitAnnounced?: boolean;
  visitArrivalAt?: string;
  visitDepartureAt?: string;
  visitOutcome?: 'present' | 'not_present' | 'rescheduled';
  companionMemberIds?: string[];
  welfareConcern?: boolean;
  safeguardingConcern?: boolean;
}

export async function createFellowshipFollowup(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  memberId: string,
  input: CreateFellowshipFollowupInput,
) {
  // Narrowed to the subject: being handed Grace must not let a member log on
  // Michael. An assignee who may log may also raise a welfare or safeguarding
  // concern from the same form — anyone who can log can flag (ruled
  // 09/12/2026). They put something into the inbox; they still cannot read it.
  const { fellowship } = await enforceFellowshipAccess(db, auth, fellowshipId, memberId);

  if (input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes < 1) {
    throw new ValidationError('Duration must be at least 1 minute');
  }

  await ensureMemberInFellowship(db, fellowshipId, memberId);

  const [created] = await db
    .insert(memberFollowups)
    .values({
      // Declared, not inferred — see departments/followups-service.ts.
      contextKind: 'fellowship',
      fellowshipId,
      branchId: fellowship.branchId,
      memberId,
      recordedById: auth.memberId,
      assignedToId: input.assignedToId ?? null,
      contactedAt: input.contactedAt ? new Date(input.contactedAt) : new Date(),
      contactMethod: input.contactMethod,
      contactStatus: input.contactStatus,
      durationMinutes: input.durationMinutes ?? null,
      notes: input.notes ?? null,
      nextFollowUpDate: input.nextFollowUpDate ?? null,
      type: input.type ?? 'contact',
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
    })
    .returning();

  // Awaited, not floated: CF Workers cancel un-awaited promises the moment the
  // response returns. dispatchConcernsRaised swallows its own errors, so this
  // cannot fail the write that has already happened.
  await dispatchConcernsRaised(db, {
    branchId: fellowship.branchId,
    followupId: created!.id,
    welfare: created!.welfareConcern,
    safeguarding: created!.safeguardingConcern,
  });

  return created!;
}

export interface UpdateFellowshipFollowupInput {
  contactMethod?: string;
  contactStatus?: string;
  contactedAt?: string;
  durationMinutes?: number | null;
  notes?: string | null;
  nextFollowUpDate?: string | null;
  assignedToId?: string | null;
  type?: 'contact' | 'visit';
  methods?: string[] | null;
  contactReached?: boolean | null;
  interestLevel?: 'interested' | 'not_interested' | 'undecided' | null;
  visitKind?: 'in_person' | 'virtual' | null;
  visitAnnounced?: boolean | null;
  visitArrivalAt?: string | null;
  visitDepartureAt?: string | null;
  visitOutcome?: 'present' | 'not_present' | 'rescheduled' | null;
  companionMemberIds?: string[] | null;
  welfareConcern?: boolean;
  safeguardingConcern?: boolean;
}

export async function updateFellowshipFollowup(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  followupId: string,
  input: UpdateFellowshipFollowupInput,
) {
  const { fellowship, tier } = await enforceFellowshipAccess(db, auth, fellowshipId);

  const [existing] = await db
    .select({
      id: memberFollowups.id,
      fellowshipId: memberFollowups.fellowshipId,
      // Selected for the assignee check below. The department twin always had
      // it; this one did not, because until the tier existed nobody but the
      // leadership could reach this function at all.
      recordedById: memberFollowups.recordedById,
      // Read before the patch so the concern dispatch below can tell a flag
      // being raised from a flag that was already set.
      welfareConcern: memberFollowups.welfareConcern,
      safeguardingConcern: memberFollowups.safeguardingConcern,
    })
    .from(memberFollowups)
    .where(eq(memberFollowups.id, followupId));

  if (!existing || existing.fellowshipId !== fellowshipId) {
    throw new NotFoundError('Followup not found');
  }

  // An assignee corrects their own record and nobody else's. A follow-up is
  // never deletable and editing is the only fix, so letting an assignee edit
  // the leader's notes would hand them the only mutation path there is over
  // somebody else's account of a conversation.
  if (tier === 'assignee' && existing.recordedById !== auth.memberId) {
    throw new ForbiddenError('You can only edit follow-ups you recorded');
  }

  if (input.durationMinutes !== undefined && input.durationMinutes !== null && input.durationMinutes < 1) {
    throw new ValidationError('Duration must be at least 1 minute');
  }

  const patch: Record<string, unknown> = { updatedAt: new Date() };
  if (input.contactMethod !== undefined) patch.contactMethod = input.contactMethod;
  if (input.contactStatus !== undefined) patch.contactStatus = input.contactStatus;
  if (input.contactedAt !== undefined) patch.contactedAt = new Date(input.contactedAt);
  if (input.durationMinutes !== undefined) patch.durationMinutes = input.durationMinutes;
  if (input.notes !== undefined) patch.notes = input.notes;
  if (input.nextFollowUpDate !== undefined) patch.nextFollowUpDate = input.nextFollowUpDate;
  if (input.assignedToId !== undefined) patch.assignedToId = input.assignedToId;
  // The 0046 visit-shape fields. Every one was declared on the input interface
  // AND accepted by the Zod schema, and none was ever written: the patch
  // stopped at assignedToId, so the route returned 200 and the unchanged row
  // while the caller believed the edit had landed. Same defect as the
  // department twin. The two concern flags are the half that matters here.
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

  const [updated] = await db
    .update(memberFollowups)
    .set(patch)
    .where(eq(memberFollowups.id, followupId))
    .returning();

  // Unticking the box is the delete we took away, so it is written down.
  await auditConcernAmendment(db, auth, {
    followupId,
    branchId: fellowship.branchId,
    contextKind: 'fellowship',
    before: existing,
    after: updated!,
  });

  // Only on the false -> true transition. Editing the notes on a row that
  // already carries a concern must not re-announce it, or the inbox trains its
  // readers to ignore the alert. Unticking and re-ticking does tell again,
  // which is correct: that is a concern being raised afresh.
  await dispatchConcernsRaised(db, {
    branchId: fellowship.branchId,
    followupId,
    welfare: updated!.welfareConcern && !existing.welfareConcern,
    safeguarding: updated!.safeguardingConcern && !existing.safeguardingConcern,
  });

  return updated!;
}


export async function listFellowshipFollowupsForMember(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  memberId: string,
) {
  // Narrowed to the subject: an assignee holding Grace cannot read Michael's
  // history by asking for it directly.
  const { tier } = await enforceFellowshipAccess(db, auth, fellowshipId, memberId);

  const recordedBy = alias(members, 'recorded_by');
  const assignedTo = alias(members, 'assigned_to');

  return db
    .select({
      id: memberFollowups.id,
      fellowshipId: memberFollowups.fellowshipId,
      memberId: memberFollowups.memberId,
      recordedById: memberFollowups.recordedById,
      recordedByFirstName: recordedBy.firstName,
      recordedByLastName: recordedBy.lastName,
      assignedToId: memberFollowups.assignedToId,
      assignedToFirstName: assignedTo.firstName,
      assignedToLastName: assignedTo.lastName,
      contactedAt: memberFollowups.contactedAt,
      contactMethod: memberFollowups.contactMethod,
      contactStatus: memberFollowups.contactStatus,
      durationMinutes: memberFollowups.durationMinutes,
      notes: memberFollowups.notes,
      nextFollowUpDate: memberFollowups.nextFollowUpDate,
      createdAt: memberFollowups.createdAt,
      updatedAt: memberFollowups.updatedAt,
      daysSinceFollowup: sql<number>`EXTRACT(DAY FROM NOW() - ${memberFollowups.contactedAt})::int`,
    })
    .from(memberFollowups)
    .leftJoin(recordedBy, eq(memberFollowups.recordedById, recordedBy.id))
    .leftJoin(assignedTo, eq(memberFollowups.assignedToId, assignedTo.id))
    .where(
      and(
        eq(memberFollowups.fellowshipId, fellowshipId),
        eq(memberFollowups.memberId, memberId),
        // An assignee sees what they recorded, not the leader's notes on the
        // same person. This spread is the tier doing work rather than
        // describing itself.
        ...narrowToOwnRows(tier, auth),
      ),
    )
    .orderBy(desc(memberFollowups.contactedAt));
}

export async function listFellowshipFollowups(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  query: { limit?: number; days?: number; memberId?: string },
) {
  // No subject: a group-wide list is an assignee asking for their own rows,
  // and the narrowing below decides which. Passing a subject here would refuse
  // an assignee the list entirely.
  const { tier } = await enforceFellowshipAccess(db, auth, fellowshipId);

  const limit = query.limit ?? 50;
  const conditions = [
    eq(memberFollowups.fellowshipId, fellowshipId),
    ...narrowToOwnRows(tier, auth),
  ];

  if (query.days !== undefined) {
    conditions.push(
      sql`${memberFollowups.contactedAt} >= NOW() - (${query.days} || ' days')::interval`,
    );
  }
  if (query.memberId) {
    conditions.push(eq(memberFollowups.memberId, query.memberId));
  }

  const subject = alias(members, 'subject');
  const recordedBy = alias(members, 'recorded_by');
  const assignedTo = alias(members, 'assigned_to');

  return db
    .select({
      id: memberFollowups.id,
      fellowshipId: memberFollowups.fellowshipId,
      memberId: memberFollowups.memberId,
      memberFirstName: subject.firstName,
      memberLastName: subject.lastName,
      recordedById: memberFollowups.recordedById,
      recordedByFirstName: recordedBy.firstName,
      recordedByLastName: recordedBy.lastName,
      assignedToId: memberFollowups.assignedToId,
      assignedToFirstName: assignedTo.firstName,
      assignedToLastName: assignedTo.lastName,
      contactedAt: memberFollowups.contactedAt,
      contactMethod: memberFollowups.contactMethod,
      contactStatus: memberFollowups.contactStatus,
      durationMinutes: memberFollowups.durationMinutes,
      notes: memberFollowups.notes,
      nextFollowUpDate: memberFollowups.nextFollowUpDate,
      createdAt: memberFollowups.createdAt,
      updatedAt: memberFollowups.updatedAt,
      daysSinceFollowup: sql<number>`EXTRACT(DAY FROM NOW() - ${memberFollowups.contactedAt})::int`,
    })
    .from(memberFollowups)
    .leftJoin(subject, eq(memberFollowups.memberId, subject.id))
    .leftJoin(recordedBy, eq(memberFollowups.recordedById, recordedBy.id))
    .leftJoin(assignedTo, eq(memberFollowups.assignedToId, assignedTo.id))
    .where(and(...conditions))
    .orderBy(desc(memberFollowups.contactedAt))
    .limit(limit);
}

export async function listOverdueFellowshipFollowups(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  days: number = DEFAULT_OVERDUE_DAYS,
) {
  const { fellowship, tier } = await enforceFellowshipAccess(db, auth, fellowshipId);

  const roster = await db
    .select({
      memberId: fellowshipMembers.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      photoUrl: members.photoUrl,
      email: members.email,
    })
    .from(fellowshipMembers)
    .innerJoin(members, eq(fellowshipMembers.memberId, members.id))
    .where(
      and(
        eq(fellowshipMembers.fellowshipId, fellowshipId),
        eq(fellowshipMembers.isActive, true),
      ),
    );

  if (roster.length === 0) return [];

  // An assignee's overdue list is the people they hold, not the fellowship's.
  // The narrowing is on the ROSTER rather than on the follow-ups, because an
  // overdue row is produced by the ABSENCE of a follow-up: filtering the
  // follow-ups would leave every unheld member looking overdue to everybody.
  const mineOnly =
    tier === 'assignee'
      ? new Set(await assignedSubjectIds(db, auth, fellowshipContext(fellowship)))
      : null;
  const visible = mineOnly ? roster.filter((r) => mineOnly.has(r.memberId)) : roster;

  if (visible.length === 0) return [];

  const memberIds = visible.map((r) => r.memberId);
  const lastFollowups = await db
    .select({
      memberId: memberFollowups.memberId,
      // String at runtime, not a Date — see me/service.ts. Safe here only
      // because the consumer below coerces through `new Date`.
      lastContactedAt: sql<Date | string | null>`MAX(${memberFollowups.contactedAt})`,
    })
    .from(memberFollowups)
    .where(
      and(
        eq(memberFollowups.fellowshipId, fellowshipId),
        inArray(memberFollowups.memberId, memberIds),
      ),
    )
    .groupBy(memberFollowups.memberId);

  // Date | string because the aggregate is a string at runtime (see above).
  const lastByMember = new Map<string, Date | string | null>();
  for (const r of lastFollowups) {
    lastByMember.set(r.memberId, r.lastContactedAt);
  }

  const cutoffMs = Date.now() - days * 24 * 60 * 60 * 1000;

  return visible
    .map((member) => {
      const last = lastByMember.get(member.memberId) ?? null;
      const lastDate = last ? new Date(last) : null;
      const daysSince = lastDate
        ? Math.floor((Date.now() - lastDate.getTime()) / (1000 * 60 * 60 * 24))
        : null;
      const isOverdue = !lastDate || lastDate.getTime() < cutoffMs;
      return {
        memberId: member.memberId,
        firstName: member.firstName,
        lastName: member.lastName,
        photoUrl: member.photoUrl,
        email: member.email,
        lastContactedAt: lastDate,
        daysSinceFollowup: daysSince,
        isOverdue,
      };
    })
    .filter((member) => member.isOverdue)
    .sort((a, b) => {
      if (a.lastContactedAt === null && b.lastContactedAt !== null) return -1;
      if (a.lastContactedAt !== null && b.lastContactedAt === null) return 1;
      if (a.lastContactedAt && b.lastContactedAt) {
        return a.lastContactedAt.getTime() - b.lastContactedAt.getTime();
      }
      return 0;
    });
}
