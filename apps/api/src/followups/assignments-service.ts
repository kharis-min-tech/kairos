import { and, eq, inArray, isNull, desc, notExists, sql } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import type { Database } from '@kairos/database';
import {
  memberFollowupAssignments,
  fellowships,
  fellowshipMembers,
  branchDepartments,
  departments,
  departmentMembers,
  members,
} from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { FunctionalRole } from '@kairos/types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '@kairos/utils';
import { FOLLOW_UP_TEAM_DEPARTMENT } from '../lib/department-names';
import { isLiveAssignment, type FollowupContext } from '../lib/followup-tier';
import type {
  AssignFollowupInput,
  EndAssignmentInput,
  AssignmentQueueQuery,
} from './schemas';

/**
 * Who follows up whom, and who gets to decide.
 *
 * ## The two questions this file answers, which are not the same question
 *
 * `lib/followup-tier.ts` answers "may I act on this person", asked on every
 * follow-up read and write. This file answers "may I hand this person to
 * somebody", asked only here. They resolve differently on purpose:
 *
 * | | tier 'lead' | may assign |
 * |---|---|---|
 * | the group's lead or deputy | yes | yes |
 * | the branch's Main Pastor | yes | yes |
 * | a Branch Data Admin | **yes** | **no** |
 *
 * The ruling (09/12/2026) names the lead, the deputy and the Main Pastor as
 * the assigners, and says explicitly: no branch admin. A Data Admin is an ops
 * role, and handing one member's contact details to another member is a
 * pastoral act, not an administrative one. So `mayAssign` below is NOT
 * `isFellowshipLead`, and must not be refactored into it.
 */

/** The Follow-Up Team is seeded in every branch and is the branch queue's owner. */
const FOLLOW_UP_TEAM = FOLLOW_UP_TEAM_DEPARTMENT;

/** Whoever currently holds the Main Pastor row for this branch. */
function isBranchMainPastor(auth: AuthContext, branchId: string): boolean {
  return (auth.grants ?? []).some(
    (g) =>
      g.role === FunctionalRole.BranchPastor &&
      g.scope.kind === 'branch' &&
      g.scope.id === branchId,
  );
}

/**
 * The context an assignment is being made in, resolved from the request and
 * proved to exist.
 *
 * Returns the branch from the CONTAINER, never from the caller: a fellowship's
 * branch is a property of the fellowship, and taking `auth.branchId` here would
 * let an admin acting across branches file the assignment in the wrong one.
 */
async function resolveContext(
  db: Database,
  input: { contextKind: 'branch' | 'fellowship' | 'department'; fellowshipId?: string | null; departmentId?: string | null; branchId?: string | null },
  auth: AuthContext,
): Promise<{ ctx: FollowupContext; label: string }> {
  if (input.contextKind === 'fellowship') {
    const [row] = await db
      .select({
        id: fellowships.id,
        branchId: fellowships.branchId,
        leaderId: fellowships.leaderId,
        coLeaderId: fellowships.coLeaderId,
      })
      .from(fellowships)
      .where(and(eq(fellowships.id, input.fellowshipId!), eq(fellowships.isActive, true)))
      .limit(1);
    if (!row) throw new NotFoundError('Fellowship not found');
    if (
      !(row.leaderId === auth.memberId || row.coLeaderId === auth.memberId) &&
      !isBranchMainPastor(auth, row.branchId) &&
      auth.systemRole !== 'admin'
    ) {
      throw new ForbiddenError(
        'Only the fellowship leader, the co-leader or the branch Main Pastor can assign follow-ups here',
      );
    }
    return {
      ctx: { kind: 'fellowship', branchId: row.branchId, fellowshipId: row.id },
      label: 'fellowship',
    };
  }

  if (input.contextKind === 'department') {
    const [row] = await db
      .select({
        id: branchDepartments.id,
        branchId: branchDepartments.branchId,
        leadMemberId: branchDepartments.leadMemberId,
        deputyMemberId: branchDepartments.deputyMemberId,
      })
      .from(branchDepartments)
      .where(and(eq(branchDepartments.id, input.departmentId!), eq(branchDepartments.isActive, true)))
      .limit(1);
    if (!row) throw new NotFoundError('Department not found');
    if (
      !(row.leadMemberId === auth.memberId || row.deputyMemberId === auth.memberId) &&
      !isBranchMainPastor(auth, row.branchId) &&
      auth.systemRole !== 'admin'
    ) {
      throw new ForbiddenError(
        'Only the department lead, the deputy or the branch Main Pastor can assign follow-ups here',
      );
    }
    return {
      ctx: { kind: 'department', branchId: row.branchId, departmentId: row.id },
      label: 'department',
    };
  }

  // Branch context: the queue of people in no fellowship and no department.
  // Its owner is the branch's Follow-Up Team, whose whole purpose is that
  // these people do not go missing, plus the Main Pastor, who carries
  // pastoral responsibility for exactly that set (confirmed 10/12/2026).
  const branchId = input.branchId ?? auth.branchId;
  if (auth.systemRole === 'admin' || isBranchMainPastor(auth, branchId)) {
    return { ctx: { kind: 'branch', branchId }, label: 'branch' };
  }

  const [team] = await db
    .select({
      leadMemberId: branchDepartments.leadMemberId,
      deputyMemberId: branchDepartments.deputyMemberId,
    })
    .from(branchDepartments)
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(branchDepartments.branchId, branchId),
        eq(departments.departmentName, FOLLOW_UP_TEAM),
        eq(branchDepartments.isActive, true),
      ),
    )
    .limit(1);

  if (!team || !(team.leadMemberId === auth.memberId || team.deputyMemberId === auth.memberId)) {
    throw new ForbiddenError(
      'Only the Follow-Up Team lead or the branch Main Pastor can assign follow-ups on the branch queue',
    );
  }
  return { ctx: { kind: 'branch', branchId }, label: 'branch' };
}

/** The container conditions, as a list, for a stored-row lookup. */
function contextMatch(ctx: FollowupContext) {
  const conditions = [
    eq(memberFollowupAssignments.branchId, ctx.branchId),
    eq(memberFollowupAssignments.contextKind, ctx.kind),
  ];
  if (ctx.kind === 'fellowship') {
    conditions.push(eq(memberFollowupAssignments.fellowshipId, ctx.fellowshipId!));
  } else if (ctx.kind === 'department') {
    conditions.push(eq(memberFollowupAssignments.departmentId, ctx.departmentId!));
  } else {
    conditions.push(isNull(memberFollowupAssignments.fellowshipId));
    conditions.push(isNull(memberFollowupAssignments.departmentId));
  }
  return conditions;
}

/**
 * The person being handed the work has to belong to the group the work is in.
 *
 * Decided 14/12/2026, in the user's words: *how can an usher head assign choir
 * follow up?* An ushers lead divides the ushers between ushers.
 *
 * ## Which of the two people this constrains
 *
 * The assignee, not the subject. The subject is already the group's own roster:
 * `ensureMemberInDepartment` and its fellowship twin refuse to log a follow-up
 * on somebody who is not a member, so an assignment pointing at an outsider
 * could never be acted on anyway. Swapping the two ids here would let an ushers
 * lead hand a choir member to an usher, which is the same defect wearing the
 * other hat, so `assignments-service.test.ts` pins the direction with a test
 * that reads the bound value rather than the thrown message.
 *
 * ## The branch queue is deliberately NOT narrowed to the Follow-Up Team
 *
 * It was for one commit, by reading the Follow-Up Team as the branch queue's
 * group. That reading was wrong and the user corrected it on 14/12/2026: the
 * branch runs mass follow-up campaigns in which anyone may be assigned anyone
 * for a few days. Week to week the branch queue is still the Follow-Up Team's
 * work, but that is who **assigns**, not who may receive, and narrowing the
 * receiving end broke a real thing the church does.
 *
 * So the branch check is only that the assignee belongs to the branch. The
 * breadth is held by `resolveContext` instead, which admits the Follow-Up Team
 * lead and the Main Pastor and nobody else. A wide campaign therefore still
 * passes through two trusted hands.
 *
 * **Do not re-narrow this to the Follow-Up Team.** It looks like the tidy
 * parallel of the group rows and it is not.
 */
async function ensureAssigneeInContext(
  db: Database,
  ctx: FollowupContext,
  assignee: { id: string; homeBranchId: string; secondaryBranchId: string | null },
) {
  const assignedToId = assignee.id;
  if (ctx.kind === 'fellowship') {
    const [row] = await db
      .select({ memberId: fellowshipMembers.memberId })
      .from(fellowshipMembers)
      .where(
        and(
          eq(fellowshipMembers.fellowshipId, ctx.fellowshipId!),
          eq(fellowshipMembers.memberId, assignedToId),
          eq(fellowshipMembers.isActive, true),
        ),
      )
      .limit(1);
    if (!row) {
      throw new ValidationError(
        'A member of this fellowship can only be assigned to a member of that fellowship',
      );
    }
    return;
  }

  if (ctx.kind === 'department') {
    const [row] = await db
      .select({ memberId: departmentMembers.memberId })
      .from(departmentMembers)
      .where(
        and(
          eq(departmentMembers.branchDepartmentId, ctx.departmentId!),
          eq(departmentMembers.memberId, assignedToId),
          eq(departmentMembers.isActive, true),
        ),
      )
      .limit(1);
    if (!row) {
      throw new ValidationError(
        'A member of this department can only be assigned to a member of that department',
      );
    }
    return;
  }

  // Branch context: membership of the branch, and nothing narrower. Both
  // branches count, because a visit adds a branch and never takes one away, so
  // somebody attending here is somebody who can knock on a door here.
  const belongs =
    assignee.homeBranchId === ctx.branchId || assignee.secondaryBranchId === ctx.branchId;
  if (!belongs) {
    throw new ValidationError(
      'Somebody on the branch queue can only be assigned to a member of that branch',
    );
  }
}

export async function assignFollowup(
  db: Database,
  auth: AuthContext,
  input: AssignFollowupInput,
) {
  const { ctx } = await resolveContext(db, input, auth);

  if (input.memberId === input.assignedToId) {
    throw new ValidationError('A member cannot be assigned to follow themselves up');
  }

  // Both people must exist and be active. The subject because an assignment
  // over a deactivated member grants reach to a record nobody should be
  // working; the assignee because this row is what will let them read another
  // member's contact details.
  const rows = await db
    .select({
      id: members.id,
      homeBranchId: members.homeBranchId,
      secondaryBranchId: members.secondaryBranchId,
    })
    .from(members)
    .where(and(inArray(members.id, [input.memberId, input.assignedToId]), eq(members.isActive, true)));
  const subject = rows.find((r) => r.id === input.memberId);
  const assignee = rows.find((r) => r.id === input.assignedToId);
  if (!subject) throw new NotFoundError('Member not found');
  if (!assignee) throw new NotFoundError('Assignee not found');

  await ensureAssigneeInContext(db, ctx, assignee);

  const [existing] = await db
    .select({ id: memberFollowupAssignments.id })
    .from(memberFollowupAssignments)
    .where(
      and(
        ...contextMatch(ctx),
        eq(memberFollowupAssignments.memberId, input.memberId),
        eq(memberFollowupAssignments.assignedToId, input.assignedToId),
        // `isActive` alone, and NOT `isLiveAssignment()`, which is the one
        // exception in this file. This query mirrors `uq_mfa_active_pair`,
        // which is keyed on the flag and knows nothing about expiry. An expired
        // row the nightly sweep has not reached yet still occupies the index,
        // so asking the authority question here would let the insert through to
        // a unique violation and a 500 instead of this conflict.
        eq(memberFollowupAssignments.isActive, true),
      ),
    )
    .limit(1);
  // Caught here as well as by the partial unique index, so a double-tap in the
  // UI reads as "already assigned" rather than a 500.
  if (existing) throw new ConflictError('That member is already assigned to this person');

  const [created] = await db
    .insert(memberFollowupAssignments)
    .values({
      branchId: ctx.branchId,
      contextKind: ctx.kind,
      fellowshipId: ctx.fellowshipId ?? null,
      departmentId: ctx.departmentId ?? null,
      memberId: input.memberId,
      assignedToId: input.assignedToId,
      assignedById: auth.memberId,
      notes: input.notes ?? null,
      expiresAt: input.expiresAt ?? null,
    })
    .returning();

  return created!;
}

/**
 * End an assignment. Never a delete: who was responsible for whom is the same
 * kind of record as a follow-up itself, and `endedReason` is what tells an
 * unassignment apart from a handoff afterwards.
 */
export async function endAssignment(
  db: Database,
  auth: AuthContext,
  assignmentId: string,
  input: EndAssignmentInput,
) {
  const [row] = await db
    .select({
      id: memberFollowupAssignments.id,
      branchId: memberFollowupAssignments.branchId,
      contextKind: memberFollowupAssignments.contextKind,
      fellowshipId: memberFollowupAssignments.fellowshipId,
      departmentId: memberFollowupAssignments.departmentId,
      isActive: memberFollowupAssignments.isActive,
    })
    .from(memberFollowupAssignments)
    .where(eq(memberFollowupAssignments.id, assignmentId))
    .limit(1);
  if (!row) throw new NotFoundError('Assignment not found');

  // Authority comes from the STORED context, not from anything the caller
  // sent: whoever may assign in a context may also end an assignment there.
  await resolveContext(
    db,
    {
      contextKind: row.contextKind as 'branch' | 'fellowship' | 'department',
      fellowshipId: row.fellowshipId,
      departmentId: row.departmentId,
      branchId: row.branchId,
    },
    auth,
  );

  if (!row.isActive) throw new ConflictError('That assignment has already ended');

  const [updated] = await db
    .update(memberFollowupAssignments)
    .set({
      isActive: false,
      endedAt: new Date(),
      endedReason: input.reason ?? 'unassigned',
      endedById: auth.memberId,
      updatedAt: new Date(),
    })
    .where(eq(memberFollowupAssignments.id, assignmentId))
    .returning();

  return updated!;
}

/**
 * The assigner's queue: everybody in the context, each with who holds them.
 *
 * The unassigned rows are the point. A lead looking at 50 ushers needs to see
 * the 20 nobody holds, which is why this lists the ROSTER and left-joins the
 * assignments rather than listing the assignments.
 */
export async function listContextAssignments(
  db: Database,
  auth: AuthContext,
  query: AssignmentQueueQuery,
) {
  const { ctx } = await resolveContext(db, query, auth);

  const roster = await loadRoster(db, ctx);
  if (roster.length === 0) return [];

  const assignee = alias(members, 'assignee');
  const assignments = await db
    .select({
      id: memberFollowupAssignments.id,
      memberId: memberFollowupAssignments.memberId,
      assignedToId: memberFollowupAssignments.assignedToId,
      assignedToFirstName: assignee.firstName,
      assignedToLastName: assignee.lastName,
      assignedAt: memberFollowupAssignments.assignedAt,
      expiresAt: memberFollowupAssignments.expiresAt,
      notes: memberFollowupAssignments.notes,
    })
    .from(memberFollowupAssignments)
    .leftJoin(assignee, eq(memberFollowupAssignments.assignedToId, assignee.id))
    .where(
      and(
        ...contextMatch(ctx),
        isLiveAssignment(),
        inArray(memberFollowupAssignments.memberId, roster.map((r) => r.memberId)),
      ),
    )
    .orderBy(desc(memberFollowupAssignments.assignedAt));

  const byMember = new Map<string, typeof assignments>();
  for (const a of assignments) {
    const list = byMember.get(a.memberId) ?? [];
    list.push(a);
    byMember.set(a.memberId, list);
  }

  return roster.map((member) => {
    const held = byMember.get(member.memberId) ?? [];
    return {
      ...member,
      assignments: held,
      // Named rather than left to the client to derive from an empty array,
      // because "nobody holds this person" is the thing the screen exists to
      // show and a filter on it must mean the same on web and on mobile.
      isUnassigned: held.length === 0,
    };
  });
}

/** The people a context is responsible for. */
async function loadRoster(db: Database, ctx: FollowupContext) {
  if (ctx.kind === 'fellowship') {
    return db
      .select({
        memberId: fellowshipMembers.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        photoUrl: members.photoUrl,
      })
      .from(fellowshipMembers)
      .innerJoin(members, eq(fellowshipMembers.memberId, members.id))
      .where(
        and(
          eq(fellowshipMembers.fellowshipId, ctx.fellowshipId!),
          eq(fellowshipMembers.isActive, true),
          eq(members.isActive, true),
        ),
      );
  }

  if (ctx.kind === 'department') {
    return db
      .select({
        memberId: departmentMembers.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        photoUrl: members.photoUrl,
      })
      .from(departmentMembers)
      .innerJoin(members, eq(departmentMembers.memberId, members.id))
      .where(
        and(
          eq(departmentMembers.branchDepartmentId, ctx.departmentId!),
          eq(departmentMembers.isActive, true),
          eq(members.isActive, true),
        ),
      );
  }

  // The branch queue is the people in NO group, which is the set the Follow-Up
  // Team exists for. `listMembersWithoutGroup` in service.ts answers the same
  // question for the unassigned-contact queue; this one is deliberately the
  // same shape so a row can carry both answers.
  return listUngroupedMembers(db, ctx.branchId);
}

/**
 * Active members of a branch in no fellowship and no department.
 *
 * Deliberately the same predicate as `listMembersWithoutGroup` in service.ts,
 * children excluded for the same reason: a child is followed up through their
 * guardian, never directly.
 */
async function listUngroupedMembers(db: Database, branchId: string) {
  return db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      photoUrl: members.photoUrl,
    })
    .from(members)
    .where(
      and(
        eq(members.homeBranchId, branchId),
        eq(members.isActive, true),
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
    );
}

/**
 * Who the assign dialog should put in front of the assigner.
 *
 * Read what this is and is not. For a **group** it is the eligible set exactly:
 * the group's own active roster, which is all `assignFollowup` will accept, so
 * the dialog can offer this list and nothing else.
 *
 * For the **branch queue** it is a SHORTLIST, not the eligible set. Anyone in
 * the branch may be assigned there, because of the mass-campaign case, so the
 * eligible set is the branch directory and no list can stand in for it. What
 * this returns instead is the branch's Follow-Up Team, who are the answer week
 * to week, with the dialog falling back to a branch search the moment somebody
 * types. Do not make the branch dialog refuse what is not in this list.
 *
 * It is NOT derivable from the queue either way: the branch queue's rows are
 * people in no group at all, which is close to the opposite of who follows
 * them up.
 */
export async function listAssignableMembers(
  db: Database,
  auth: AuthContext,
  query: AssignmentQueueQuery,
) {
  const { ctx } = await resolveContext(db, query, auth);

  if (ctx.kind !== 'branch') return loadRoster(db, ctx);

  return db
    .select({
      memberId: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      photoUrl: members.photoUrl,
    })
    .from(departmentMembers)
    .innerJoin(members, eq(departmentMembers.memberId, members.id))
    .innerJoin(branchDepartments, eq(departmentMembers.branchDepartmentId, branchDepartments.id))
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(branchDepartments.branchId, ctx.branchId),
        eq(departments.departmentName, FOLLOW_UP_TEAM),
        eq(branchDepartments.isActive, true),
        eq(departmentMembers.isActive, true),
        eq(members.isActive, true),
      ),
    );
}
