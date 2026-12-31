import { eq, and, desc, sql, inArray } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { authHasCapability } from '../lib/grants';
import {
  branchDepartments,
  departmentMembers,
  memberFollowups,
  members,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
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

// ── Helpers ────────────────────────────────────────────────

async function loadBranchDepartment(db: Database, branchDeptId: string) {
  const [bd] = await db
    .select({
      id: branchDepartments.id,
      branchId: branchDepartments.branchId,
      leadMemberId: branchDepartments.leadMemberId,
      deputyMemberId: branchDepartments.deputyMemberId,
      isActive: branchDepartments.isActive,
    })
    .from(branchDepartments)
    .where(eq(branchDepartments.id, branchDeptId));
  if (!bd) throw new NotFoundError('Department not found');
  return bd;
}

type DeptRow = {
  id: string;
  branchId: string;
  leadMemberId: string | null;
  deputyMemberId: string | null;
};

function departmentContext(bd: DeptRow): FollowupContext {
  return { kind: 'department', branchId: bd.branchId, departmentId: bd.id };
}

/**
 * Whether the caller is the department's leadership, as opposed to somebody
 * the leadership handed people to.
 *
 * Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
 * scope is true when the caller holds the capability over ANY branch, so a
 * grant over one branch passed this check for every other one. A grant is
 * effective only where it was granted; the model is attendance/service.ts.
 */
function isDepartmentLead(auth: AuthContext, bd: DeptRow): boolean {
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: bd.branchId })) return true;
  const named =
    authHasAnyCapability(auth, ANY_SCOPE, 'fellowship:read', 'department:read') &&
    (bd.leadMemberId === auth.memberId || bd.deputyMemberId === auth.memberId);
  if (named) {
    enforceScopeAllows(auth, 'department', bd.id);
    return true;
  }
  return false;
}

/**
 * What the caller is on this department's follow-ups: `'lead'`, `'assignee'`,
 * or refused.
 *
 * This replaced a boolean guard that admitted the lead and the deputy and
 * nobody else. A 50-person department had two people carrying 50, and the lead
 * could not share the load, because assigning somebody granted them nothing.
 *
 * `subjectId` narrows the assignee test to one person. Pass it wherever the
 * operation is ABOUT a member — logging on them, or reading their history —
 * so that holding Grace does not let an usher reach Michael. Omit it on the
 * group-wide lists, where an assignee is asking for their own rows and the
 * read narrowing below decides what comes back.
 */
async function resolveFollowupTier(
  db: Database,
  auth: AuthContext,
  bd: DeptRow,
  subjectId?: string,
): Promise<FollowupTier> {
  if (isDepartmentLead(auth, bd)) return 'lead';

  const ctx = departmentContext(bd);
  const assigned = subjectId
    ? await hasActiveAssignment(db, auth, ctx, subjectId)
    : (await assignedSubjectIds(db, auth, ctx)).length > 0;

  if (assigned) return 'assignee';

  throw new ForbiddenError(
    'Only department leads, or someone assigned this member, can perform this action',
  );
}

/**
 * The read narrowing that makes the tier real.
 *
 * An assignee sees the follow-ups they recorded themselves and not the lead's
 * notes or another assignee's. Without this the tier would be decoration, in
 * exactly the way `member_followups.assigned_to_id` was: written at 26 sites
 * and read at none.
 */
function narrowToOwnRows(tier: FollowupTier, auth: AuthContext) {
  return tier === 'assignee' ? [eq(memberFollowups.recordedById, auth.memberId)] : [];
}

function enforceBranchScope(auth: AuthContext, bd: { branchId: string }) {
  if (bd.branchId === auth.branchId) return;
  // Scoped, NOT scope-less. `authHasCapability(auth, 'branch:read')` with no
  // scope is true when the caller holds the capability over ANY branch, so a
  // grant over one branch passed this check for every other one. A grant is
  // effective only where it was granted; the model is attendance/service.ts.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: bd.branchId })) return;
  throw new ForbiddenError('You can only access departments in your branch');
}

async function ensureMemberInDepartment(
  db: Database,
  branchDeptId: string,
  memberId: string,
) {
  const [row] = await db
    .select({ id: departmentMembers.id })
    .from(departmentMembers)
    .where(
      and(
        eq(departmentMembers.branchDepartmentId, branchDeptId),
        eq(departmentMembers.memberId, memberId),
        eq(departmentMembers.isActive, true),
      ),
    );
  if (!row) throw new ValidationError('Member is not part of this department');
}

const DEFAULT_OVERDUE_DAYS = 7;

// ── Public API ─────────────────────────────────────────────

export interface CreateFollowupInput {
  contactMethod: string;
  contactStatus: string;
  contactedAt?: string; // ISO timestamp
  // Nullable, matching `UpdateFollowupInput` below and the fellowship twin.
  // These four were non-null here alone, so clearing a duration or a next
  // date was a correction the department create path could not express while
  // its own update path could.
  durationMinutes?: number | null;
  notes?: string | null;
  nextFollowUpDate?: string | null; // ISO date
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

export async function createFollowup(
  db: Database,
  auth: AuthContext,
  branchDeptId: string,
  memberId: string,
  input: CreateFollowupInput,
) {
  const bd = await loadBranchDepartment(db, branchDeptId);
  // Narrowed to the subject: being handed Grace must not let an usher log on
  // Michael. An assignee who may log is also allowed to raise a welfare or
  // safeguarding concern from the same form — anyone who can log can flag
  // (ruled 09/12/2026). They put something into the inbox; they still cannot
  // read it.
  await resolveFollowupTier(db, auth, bd, memberId);

  // `!== null` is load-bearing, not belt-and-braces. `null < 1` coerces to
  // `0 < 1` and is true, so without it an explicit null — the payload that
  // means "clear the duration" — would be rejected as under a minute.
  if (
    input.durationMinutes !== undefined &&
    input.durationMinutes !== null &&
    input.durationMinutes < 1
  ) {
    throw new ValidationError('Duration must be at least 1 minute');
  }

  await ensureMemberInDepartment(db, branchDeptId, memberId);

  const [created] = await db
    .insert(memberFollowups)
    .values({
      // Context is declared, never inferred: this write came from the
      // department surface, so it is a department follow-up even if the
      // subject also belongs to a fellowship.
      contextKind: 'department',
      departmentId: branchDeptId,
      branchId: bd.branchId,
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
    branchId: bd.branchId,
    followupId: created!.id,
    welfare: created!.welfareConcern,
    safeguarding: created!.safeguardingConcern,
  });

  return created!;
}

export interface UpdateFollowupInput {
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

export async function updateFollowup(
  db: Database,
  auth: AuthContext,
  branchDeptId: string,
  followupId: string,
  input: UpdateFollowupInput,
) {
  const bd = await loadBranchDepartment(db, branchDeptId);
  const tier = await resolveFollowupTier(db, auth, bd);

  const [existing] = await db
    .select({
      id: memberFollowups.id,
      branchDepartmentId: memberFollowups.departmentId,
      recordedById: memberFollowups.recordedById,
      // Read before the patch so the concern dispatch below can tell a flag
      // being raised from a flag that was already set.
      welfareConcern: memberFollowups.welfareConcern,
      safeguardingConcern: memberFollowups.safeguardingConcern,
    })
    .from(memberFollowups)
    .where(eq(memberFollowups.id, followupId));
  if (!existing || existing.branchDepartmentId !== branchDeptId) {
    throw new NotFoundError('Followup not found');
  }

  // An assignee corrects their own record and nobody else's. A follow-up is
  // never deletable and editing is the only fix, so letting an assignee edit
  // the lead's notes would hand them the only mutation path there is over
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
  // The 0046 visit-shape fields. Every one of these was declared on the input
  // interface AND accepted by the Zod schema, and none of them was ever
  // written: the patch stopped at assignedToId, so the route returned 200 and
  // the unchanged row while the caller believed the edit had landed. The two
  // concern flags are the half that matters here — ticking "safeguarding
  // concern" on an edit was a silent no-op, which is why the notification
  // below could never have fired on an update before this.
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
    branchId: bd.branchId,
    contextKind: 'department',
    before: existing,
    after: updated!,
  });

  // Only on the false -> true transition. Editing the notes on a row that
  // already carries a concern must not re-announce it, or the inbox trains its
  // readers to ignore the alert. Unticking and re-ticking does tell again,
  // which is correct: that is a concern being raised afresh.
  await dispatchConcernsRaised(db, {
    branchId: bd.branchId,
    followupId,
    welfare: updated!.welfareConcern && !existing.welfareConcern,
    safeguarding: updated!.safeguardingConcern && !existing.safeguardingConcern,
  });

  return updated!;
}


export async function listFollowupsForMember(
  db: Database,
  auth: AuthContext,
  branchDeptId: string,
  memberId: string,
) {
  const bd = await loadBranchDepartment(db, branchDeptId);
  // Narrowed to the subject: an assignee holding Grace cannot read Michael's
  // history by asking for it directly.
  const tier = await resolveFollowupTier(db, auth, bd, memberId);

  const recorder = members;
  return db
    .select({
      id: memberFollowups.id,
      branchDepartmentId: memberFollowups.departmentId,
      memberId: memberFollowups.memberId,
      recordedById: memberFollowups.recordedById,
      recordedByFirstName: recorder.firstName,
      recordedByLastName: recorder.lastName,
      assignedToId: memberFollowups.assignedToId,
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
    .leftJoin(recorder, eq(memberFollowups.recordedById, recorder.id))
    .where(
      and(
        eq(memberFollowups.departmentId, branchDeptId),
        eq(memberFollowups.memberId, memberId),
        // An assignee sees what they recorded, not the lead's notes on the
        // same person. This spread is the tier doing work rather than
        // describing itself.
        ...narrowToOwnRows(tier, auth),
      ),
    )
    .orderBy(desc(memberFollowups.contactedAt));
}

export async function listFollowupsForDepartment(
  db: Database,
  auth: AuthContext,
  branchDeptId: string,
  query: { limit?: number; days?: number; memberId?: string },
) {
  const bd = await loadBranchDepartment(db, branchDeptId);
  enforceBranchScope(auth, bd);
  // No subject: a group-wide list is an assignee asking for their own rows,
  // and the narrowing below is what decides which. Passing a subject here
  // would refuse an assignee the list entirely.
  const tier = await resolveFollowupTier(db, auth, bd);

  const limit = query.limit ?? 50;

  const conditions = [
    eq(memberFollowups.departmentId, branchDeptId),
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

  return db
    .select({
      id: memberFollowups.id,
      memberId: memberFollowups.memberId,
      memberFirstName: members.firstName,
      memberLastName: members.lastName,
      contactedAt: memberFollowups.contactedAt,
      contactMethod: memberFollowups.contactMethod,
      contactStatus: memberFollowups.contactStatus,
      durationMinutes: memberFollowups.durationMinutes,
      notes: memberFollowups.notes,
      nextFollowUpDate: memberFollowups.nextFollowUpDate,
      recordedById: memberFollowups.recordedById,
      assignedToId: memberFollowups.assignedToId,
      createdAt: memberFollowups.createdAt,
    })
    .from(memberFollowups)
    .leftJoin(members, eq(memberFollowups.memberId, members.id))
    .where(and(...conditions))
    .orderBy(desc(memberFollowups.contactedAt))
    .limit(limit);
}

/**
 * Returns active department members whose most recent followup is older than `days`
 * (or who have never been contacted). Default threshold = 7 days.
 */
export async function listOverdueFollowups(
  db: Database,
  auth: AuthContext,
  branchDeptId: string,
  days: number = DEFAULT_OVERDUE_DAYS,
) {
  const bd = await loadBranchDepartment(db, branchDeptId);
  enforceBranchScope(auth, bd);
  const tier = await resolveFollowupTier(db, auth, bd);

  // 1. Active members of the department
  const roster = await db
    .select({
      memberId: departmentMembers.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      photoUrl: members.photoUrl,
      email: members.email,
    })
    .from(departmentMembers)
    .innerJoin(members, eq(departmentMembers.memberId, members.id))
    .where(
      and(
        eq(departmentMembers.branchDepartmentId, branchDeptId),
        eq(departmentMembers.isActive, true),
      ),
    );

  if (roster.length === 0) return [];

  // An assignee's overdue list is the people they hold, not the department's.
  // The narrowing is on the ROSTER rather than on the follow-ups, because an
  // overdue row is produced by the ABSENCE of a follow-up: filtering the
  // follow-ups would leave every unheld member looking overdue to everybody.
  const visible =
    tier === 'assignee'
      ? await (async () => {
          const mine = new Set(
            await assignedSubjectIds(db, auth, departmentContext(bd)),
          );
          return roster.filter((r) => mine.has(r.memberId));
        })()
      : roster;

  if (visible.length === 0) return [];

  // 2. Most recent followup per member (within this department)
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
        eq(memberFollowups.departmentId, branchDeptId),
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

  const overdue = visible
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
    .filter((m) => m.isOverdue)
    .sort((a, b) => {
      // Never-contacted first, then oldest contact first
      if (a.lastContactedAt === null && b.lastContactedAt !== null) return -1;
      if (a.lastContactedAt !== null && b.lastContactedAt === null) return 1;
      if (a.lastContactedAt && b.lastContactedAt) {
        return a.lastContactedAt.getTime() - b.lastContactedAt.getTime();
      }
      return 0;
    });

  return overdue;
}
