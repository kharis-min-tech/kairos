import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { memberFollowupAssignments, members } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { NotificationEventType } from '@kairos/types';
import { logger } from '@kairos/utils';
import { dispatchNotification } from '../notifications/service';
import { isLiveAssignment } from '../lib/followup-tier';

/**
 * Handoffs: what happens to an assignment when the relationship it was made
 * under changes.
 *
 * Two directions, both ruled on 09/12/2026:
 *
 *   * **Joining a group ends the branch-context assignment.** The branch queue
 *     is the people in no fellowship and no department, so somebody who joins
 *     one is no longer on it. The Follow-Up Team's job on them is done.
 *   * **Leaving a group ends that group's assignments.** An assignment that
 *     outlived membership would be a dangling grant: the follow-up services
 *     already refuse to log on a non-member, so the assignment would confer
 *     the contact details and nothing else.
 *
 * In both cases the history is kept — ended, never deleted — and the assignee
 * is told, because somebody dropping off a list they were checking without
 * explanation is how a person actually goes missing.
 *
 * Every function here is best-effort about the notification and strict about
 * the write: a handoff that happened but was not announced is recoverable, and
 * failing somebody's fellowship join because an email bounced is not
 * acceptable. `dispatchNotification` swallows its own errors.
 */

type EndedReason = 'joined_group' | 'left_group';

const REASON_TEXT: Record<EndedReason, string> = {
  joined_group: 'they have joined a group, so the branch follow-up team has handed them on.',
  left_group: 'they have left the group the assignment was made in.',
};

/**
 * End every active BRANCH-context assignment on this member, because they have
 * joined a fellowship or a department.
 *
 * Scoped to the branch context on purpose: joining a fellowship must not end
 * the department lead's assignment on the same person. Those are two different
 * relationships and the whole reason the table carries a context.
 */
export async function endBranchAssignmentsOnGroupJoin(
  db: Database,
  auth: AuthContext,
  memberId: string,
): Promise<void> {
  await endAssignments(db, auth, 'joined_group', [
    eq(memberFollowupAssignments.memberId, memberId),
    eq(memberFollowupAssignments.contextKind, 'branch'),
    isNull(memberFollowupAssignments.fellowshipId),
    isNull(memberFollowupAssignments.departmentId),
  ]);
}

/** End every active assignment on this member inside one fellowship. */
export async function endFellowshipAssignmentsOnLeave(
  db: Database,
  auth: AuthContext,
  fellowshipId: string,
  memberId: string,
): Promise<void> {
  await endAssignments(db, auth, 'left_group', [
    eq(memberFollowupAssignments.memberId, memberId),
    eq(memberFollowupAssignments.contextKind, 'fellowship'),
    eq(memberFollowupAssignments.fellowshipId, fellowshipId),
  ]);
}

/** End every active assignment on this member inside one department. */
export async function endDepartmentAssignmentsOnLeave(
  db: Database,
  auth: AuthContext,
  branchDepartmentId: string,
  memberId: string,
): Promise<void> {
  await endAssignments(db, auth, 'left_group', [
    eq(memberFollowupAssignments.memberId, memberId),
    eq(memberFollowupAssignments.contextKind, 'department'),
    eq(memberFollowupAssignments.departmentId, branchDepartmentId),
  ]);
}

/**
 * The shared half: end the matching active rows, then tell whoever held them.
 *
 * `returning()` is what makes one statement do both jobs. Reading the rows
 * first and updating second would leave a window in which a second join ended
 * the same assignment and both callers emailed about it.
 */
async function endAssignments(
  db: Database,
  auth: AuthContext,
  reason: EndedReason,
  conditions: ReturnType<typeof eq>[],
): Promise<void> {
  const ended = await db
    .update(memberFollowupAssignments)
    .set({
      isActive: false,
      endedAt: new Date(),
      endedReason: reason,
      // Deliberately the person whose action caused it, not the assignee. The
      // audit question is "who ended this", and on a handoff the answer is
      // whoever added them to the group.
      endedById: auth.memberId,
      updatedAt: new Date(),
    })
    // Live rows only, so an assignment that already expired is left for the
    // nightly sweep to close as `expired` rather than being relabelled
    // `joined_group` and notifying somebody whose reach had already lapsed.
    .where(and(...conditions, isLiveAssignment()))
    .returning({
      id: memberFollowupAssignments.id,
      branchId: memberFollowupAssignments.branchId,
      memberId: memberFollowupAssignments.memberId,
      assignedToId: memberFollowupAssignments.assignedToId,
    });

  if (ended.length === 0) return;

  const [subject] = await db
    .select({ firstName: members.firstName, lastName: members.lastName })
    .from(members)
    .where(eq(members.id, ended[0]!.memberId))
    .limit(1);

  if (!subject) {
    // Unreachable short of a broken row: member_id is NOT NULL and references
    // members. Named rather than defaulted, because an email that cannot say
    // who left the list is not worth sending.
    logger.warn('followup handoff: subject not found', {
      memberId: ended[0]!.memberId,
      reason,
    });
    return;
  }

  await dispatchNotification(db, {
    eventType: NotificationEventType.WorkflowFollowupAssignmentEnded,
    // Every assignee who held this person, which is why the table is a join
    // table: the ruling is that a person can be assigned to a few people.
    recipientMemberIds: ended.map((r) => r.assignedToId),
    branchId: ended[0]!.branchId,
    subjectType: 'member_followup_assignment',
    subjectId: ended[0]!.id,
    payload: {
      subjectName: `${subject.firstName} ${subject.lastName}`,
      reasonText: REASON_TEXT[reason],
      portalUrl: followupsPortalUrl(),
    },
  });
}

/** The recipient's own follow-up list. */
function followupsPortalUrl(): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/follow-ups`;
}
