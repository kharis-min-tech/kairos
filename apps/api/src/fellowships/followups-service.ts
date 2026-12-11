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
import { authHasAnyCapability, ANY_SCOPE } from '../lib/grants';
import { dispatchConcernsRaised } from '../notifications/concerns';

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

function enforceLeaderOrAbove(
  auth: AuthContext,
  fellowship: { id: string; branchId: string; leaderId: string | null; coLeaderId: string | null },
) {
  // Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability over ANY branch, so a
  // grant over one branch passed this check for every other one. A grant is
  // effective only where it was granted; the model is attendance/service.ts.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: fellowship.branchId })) return;
  const isFellowshipLead =
    authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read') &&
    (fellowship.leaderId === auth.memberId || fellowship.coLeaderId === auth.memberId);
  if (isFellowshipLead) {
    enforceScopeAllows(auth, 'fellowship', fellowship.id);
    return;
  }
  throw new ForbiddenError('Only fellowship leaders or above can perform this action');
}

async function enforceFellowshipAccess(db: Database, auth: AuthContext, fellowshipId: string) {
  const fellowship = await loadFellowship(db, fellowshipId);
  enforceBranchScope(auth, fellowship);
  enforceLeaderOrAbove(auth, fellowship);
  return fellowship;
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
  const fellowship = await enforceFellowshipAccess(db, auth, fellowshipId);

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
  const fellowship = await enforceFellowshipAccess(db, auth, fellowshipId);

  const [existing] = await db
    .select({
      id: memberFollowups.id,
      fellowshipId: memberFollowups.fellowshipId,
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

export async function deleteFellowshipFollowup(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  followupId: string,
) {
  await enforceFellowshipAccess(db, auth, fellowshipId);

  const [existing] = await db
    .select({
      id: memberFollowups.id,
      fellowshipId: memberFollowups.fellowshipId,
    })
    .from(memberFollowups)
    .where(eq(memberFollowups.id, followupId));

  if (!existing || existing.fellowshipId !== fellowshipId) {
    throw new NotFoundError('Followup not found');
  }

  await db.delete(memberFollowups).where(eq(memberFollowups.id, followupId));
  return { id: followupId };
}

export async function listFellowshipFollowupsForMember(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  memberId: string,
) {
  await enforceFellowshipAccess(db, auth, fellowshipId);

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
  await enforceFellowshipAccess(db, auth, fellowshipId);

  const limit = query.limit ?? 50;
  const conditions = [eq(memberFollowups.fellowshipId, fellowshipId)];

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
  await enforceFellowshipAccess(db, auth, fellowshipId);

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

  const memberIds = roster.map((r) => r.memberId);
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

  return roster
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
