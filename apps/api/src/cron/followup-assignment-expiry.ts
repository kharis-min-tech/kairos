import { and, eq, isNotNull, lte } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { memberFollowupAssignments } from '@kairos/database';
import { logger } from '@kairos/utils';

/**
 * Close the assignments whose end date has passed.
 *
 * ## This is housekeeping, not enforcement
 *
 * Read that twice before changing anything here. An expired assignment confers
 * nothing from the moment the date passes, because authority is computed per
 * request and `isLiveAssignment()` carries the date check. If this sweep never
 * ran again, nobody would gain an hour of access they should not have.
 *
 * What it is actually for is `uq_mfa_active_pair`, the partial unique index,
 * which is keyed on `is_active` and knows nothing about expiry. An expired row
 * still carrying `is_active = true` occupies that index, so the same pair could
 * not be assigned again next campaign. The sweep frees the slot.
 *
 * It follows that a failed or skipped run is a housekeeping problem, not a
 * security one, which is why it logs and returns a count rather than throwing.
 *
 * ## Why it sends nothing
 *
 * The handoffs notify, because being handed off is a surprise: somebody joined
 * a group and your assignment ended under you. An expiry is the opposite. The
 * assigner typed the date, so the end is the thing they asked for, and a
 * campaign over two hundred people would otherwise close with two hundred
 * emails telling people something they already knew. If that turns out to be
 * wrong, the recipient is `assignedToId` and `followup-assignments.ts` already
 * has the template.
 *
 * ## Why `endedById` is null
 *
 * Nobody ended these. The column is answerable only when a person acted, and
 * `endedReason: 'expired'` is what names the cause instead. A member id here
 * would be a lie in an audit trail that exists to answer "who did this".
 */
export async function runFollowupAssignmentExpiry(db: Database): Promise<number> {
  const now = new Date();

  const closed = await db
    .update(memberFollowupAssignments)
    .set({
      isActive: false,
      endedAt: now,
      endedReason: 'expired',
      endedById: null,
      updatedAt: now,
    })
    .where(
      and(
        eq(memberFollowupAssignments.isActive, true),
        isNotNull(memberFollowupAssignments.expiresAt),
        // `lte`, so a row expiring exactly now is closed rather than left for
        // tomorrow. It already confers nothing: `isLiveAssignment` admits only
        // an expiry strictly ahead of the clock.
        lte(memberFollowupAssignments.expiresAt, now),
      ),
    )
    .returning({ id: memberFollowupAssignments.id });

  if (closed.length > 0) {
    logger.info('cron.followup_assignment_expiry.closed', {
      module: 'cron',
      count: closed.length,
    });
  }
  return closed.length;
}
