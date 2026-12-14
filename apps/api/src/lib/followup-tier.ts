import { and, eq, isNull } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { memberFollowupAssignments } from '@kairos/database';
import type { AuthContext } from '@kairos/types';

/**
 * What a caller is, on one group's follow-ups.
 *
 * The two follow-up guards used to return or throw, which meant a group's lead
 * and deputy could act and nobody else could. In a 50-person ushers department
 * that was two people for 50. Being assigned a person is what confers the
 * right to follow them up (ruled 09/12/2026), so the guards resolve a tier:
 *
 *   'lead'      lead, deputy, or branch-tier authority. Sees everything, as
 *               before.
 *   'assignee'  holds an active assignment to this subject in this context.
 *               May log. Reads narrow to the rows they recorded themselves.
 *   throw       neither.
 *
 * The read narrowing is what makes the tier real rather than decorative. An
 * assignee who could read the lead's notes would have been handed the group's
 * whole pastoral record by being given one person to ring, and
 * `member_followups.assigned_to_id` is already a cautionary tale about a
 * column that is written everywhere and read nowhere.
 */
export type FollowupTier = 'lead' | 'assignee';

/**
 * The relationship a follow-up or an assignment was made under.
 *
 * Mirrors `member_followups.context_kind` and its CHECK. One person can be
 * followed up on two genuinely different relationships at once — their
 * fellowship leader pastorally, their department lead on their serving — so an
 * assignment that did not name one would grant reach across both.
 */
export interface FollowupContext {
  kind: 'branch' | 'fellowship' | 'department';
  branchId: string;
  fellowshipId?: string | null;
  departmentId?: string | null;
}

/**
 * The container conditions for a context, as a list so callers can spread them
 * into their own `and(...)`.
 *
 * `isNull` on both ids for a branch context is load-bearing, not tidiness. A
 * branch assignment has no container, so matching on `context_kind` alone
 * would let a fellowship assignment satisfy a branch question the moment a
 * caller held both.
 */
function contextConditions(ctx: FollowupContext) {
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
 * Does the caller hold an active assignment to this subject, in this context?
 *
 * Asked on every follow-up read and write, which is why migration 0074 gives
 * it a covering partial index.
 */
export async function hasActiveAssignment(
  db: Database,
  auth: AuthContext,
  ctx: FollowupContext,
  memberId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: memberFollowupAssignments.id })
    .from(memberFollowupAssignments)
    .where(
      and(
        ...contextConditions(ctx),
        eq(memberFollowupAssignments.memberId, memberId),
        eq(memberFollowupAssignments.assignedToId, auth.memberId),
        eq(memberFollowupAssignments.isActive, true),
      ),
    )
    .limit(1);
  return !!row;
}

/**
 * The subjects the caller holds in this context.
 *
 * For the assignee's own list, and for the queues that need "mine" rather than
 * "may I reach this one". Returns `[]` for a caller who holds nobody, which
 * callers must treat as "nothing", never as "no filter" — the same `[]`-means-
 * nothing contract `lib/leader-scope.ts` pins.
 */
export async function assignedSubjectIds(
  db: Database,
  auth: AuthContext,
  ctx: FollowupContext,
): Promise<string[]> {
  const rows = await db
    .select({ memberId: memberFollowupAssignments.memberId })
    .from(memberFollowupAssignments)
    .where(
      and(
        ...contextConditions(ctx),
        eq(memberFollowupAssignments.assignedToId, auth.memberId),
        eq(memberFollowupAssignments.isActive, true),
      ),
    );
  return Array.from(new Set(rows.map((r) => r.memberId)));
}
