import { eq, inArray, type SQL } from 'drizzle-orm';
import { members } from '@kairos/database';

/**
 * The canonical "is this row a confirmed Member?" predicate.
 *
 * Per docs/domain-model.md §0, "Member" in this church means the person
 * completed the 4-week membership class. The truth lives in
 * `members.membership_class_completed` (Task #33 P1; split off the timestamp
 * in migration 0073):
 *   - false → not yet a confirmed Member (visitor / attendee / child)
 *   - true  → confirmed Member
 *
 * It deliberately does NOT read `membership_class_completed_at`. That column
 * is the DATE and is nullable even for a Member: the onboarding backfill
 * records people whose branch knows they did the class and not when. Keying
 * this predicate off the timestamp again would drop exactly those people off
 * the directory roll and the growth chart, which is the silent-undercount
 * failure the split exists to prevent.
 *
 * Use this helper anywhere a query needs to filter the directory roll, the
 * Member-growth chart, or any other surface that semantically means
 * "confirmed Members only." Do NOT inline `eq(members.membershipClassCompleted, true)`
 * at new call sites — the helper is the single point of truth so a future
 * refinement (e.g. tightening the predicate, adding an active-only check)
 * is a one-line change across the codebase.
 */
export function isRealMember(): SQL {
  return eq(members.membershipClassCompleted, true);
}

/**
 * "Everyone the pastor pastors" predicate — confirmed Members plus Attendees
 * (approved humans with sign-in accounts who haven't yet completed the class).
 *
 * Use this for pastoral-scope counts: the members directory, growth charts,
 * per-branch congregation totals, approval-status breakdowns. It intentionally
 * excludes visitor and child shells — those are auto-created by Forms /
 * safeguarding pipelines and have dedicated admin surfaces of their own; a
 * pastoral count that folds them in would over-report by an unstable
 * proportion.
 */
export function isPastoralMember(): SQL {
  return inArray(members.memberType, ['member', 'attendee']);
}
