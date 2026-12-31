import { and, eq, inArray, sql } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { members, serviceAttendance, services, branches } from '@kairos/database';
import { logger } from '@kairos/utils';
import { dispatchNotification } from '../notifications/service';
import {
  resolveBranchAuthority,
  resolveBranchSystemAdmins,
  resolveMainPastor,
  resolveSafeguardingLeads,
} from '../notifications/recipients';
import { NotificationEventType, MINOR_AGE_THRESHOLD } from '@kairos/types';
import { runFollowupAssignmentExpiry } from './followup-assignment-expiry';

function memberPortalUrl(memberId: string): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/members/${memberId}`;
}

interface TransitionedRow {
  id: string;
  firstName: string;
  lastName: string;
  branchId: string;
  branchName: string;
}

async function loadTransitionedDetails(db: Database, ids: string[]): Promise<TransitionedRow[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      branchId: members.homeBranchId,
      branchName: branches.branchName,
    })
    .from(members)
    .innerJoin(branches, eq(members.homeBranchId, branches.id))
    .where(inArray(members.id, ids));
  return rows;
}

/**
 * Who hears that a child has turned 16.
 *
 * The Branch System Admin, the branch Safeguarding Lead and the branch's Main
 * Pastor. Deliberately NOT the Branch Data Admin, which this used to include
 * by way of `resolveBranchAuthority`.
 *
 * The message names a child and says to review it with the Safeguarding Lead
 * if needed. A Data Admin is an ops role: `welfare:read` and
 * `safeguarding:read` were split out of `branch:write` so that it stops
 * reading those inboxes, so it was being emailed about a safeguarding
 * transition it cannot then act on or look up. That also contradicted
 * docs/auth-and-permissions.md, which lists three readers of a branch's
 * safeguarding surface and does not include it.
 *
 * The Main Pastor is added because they are the third of those three readers
 * and were the only one not being told. They are resolved by identity out of
 * `branch_leadership`, not by grant: a Minister holds the same BranchAdmin
 * grant and nothing distinguishes them in the role catalogue.
 */
async function agingOutRecipients(db: Database, branchId: string): Promise<string[]> {
  const [sysAdmins, sgLeads, pastors] = await Promise.all([
    resolveBranchSystemAdmins(db, branchId),
    resolveSafeguardingLeads(db, branchId),
    resolveMainPastor(db, branchId),
  ]);
  return Array.from(new Set([...sysAdmins, ...sgLeads, ...pastors]));
}

async function dispatchAgingOut(db: Database, transitioned: string[]) {
  if (transitioned.length === 0) return;
  const rows = await loadTransitionedDetails(db, transitioned);
  for (const row of rows) {
    const recipients = await agingOutRecipients(db, row.branchId);
    await dispatchNotification(db, {
      eventType: NotificationEventType.LifecycleChildAgedOut,
      recipientMemberIds: recipients,
      branchId: row.branchId,
      subjectType: 'member',
      subjectId: row.id,
      payload: {
        childName: `${row.firstName} ${row.lastName ?? ''}`.trim(),
        branchName: row.branchName,
        portalUrl: memberPortalUrl(row.id),
      },
    });
  }
}

async function dispatchVisitorPromotion(db: Database, transitioned: string[]) {
  if (transitioned.length === 0) return;
  const rows = await loadTransitionedDetails(db, transitioned);
  for (const row of rows) {
    const branchAuth = await resolveBranchAuthority(db, row.branchId);
    await dispatchNotification(db, {
      eventType: NotificationEventType.LifecycleVisitorPromoted,
      recipientMemberIds: branchAuth,
      branchId: row.branchId,
      subjectType: 'member',
      subjectId: row.id,
      payload: {
        visitorName: `${row.firstName} ${row.lastName ?? ''}`.trim(),
        branchName: row.branchName,
        portalUrl: memberPortalUrl(row.id),
      },
    });
  }
}

/**
 * Daily lifecycle cron job. Two pure-SQL transitions, each with logged
 * outcome counts so Workers Logs / Axiom can chart them over time.
 *
 *   #4 Phase C — child aging-out:
 *     members.member_type='child' + DOB ≥ 16y ago  →  flip to 'attendee'
 *
 *   #4 Phase D — visitor promotion:
 *     visitor with ≥6 service_attendance rows in last 90 days  →  promote
 *     to 'attendee'
 *
 * Both run under the existing per-request db client (the cron handler in
 * worker.ts wraps this call in withDb), so connection lifecycle is unchanged.
 */

// MINOR_AGE_THRESHOLD comes from @kairos/types. It was redeclared here, and a
// local copy of the one number that decides who is a protected minor is a
// drift waiting to happen — the threshold is 16 (the first-timer form's
// "under 16 / attends with a guardian" line), never 18.
const VISITOR_PROMOTION_THRESHOLD = 6;
const VISITOR_PROMOTION_WINDOW_DAYS = 90;

/** Aging-out: child shells whose DOB has crossed the minor threshold. */
export async function runAgingOutTransition(db: Database): Promise<number> {
  const result = await db
    .update(members)
    .set({
      memberType: 'attendee',
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(members.memberType, 'child'),
        eq(members.isActive, true),
        // DOB present AND age >= threshold.
        sql`${members.dateOfBirth} IS NOT NULL`,
        sql`${members.dateOfBirth} <= (CURRENT_DATE - INTERVAL '${sql.raw(String(MINOR_AGE_THRESHOLD))} years')`,
      ),
    )
    .returning({ id: members.id });

  const count = result.length;
  logger.info('lifecycle.agingOut', {
    module: 'cron',
    action: 'aging_out',
    transitioned: count,
  });
  await dispatchAgingOut(db, result.map((r) => r.id));
  return count;
}

/** Promotion: visitors who attended VISITOR_PROMOTION_THRESHOLD+ services in window. */
export async function runVisitorPromotion(db: Database): Promise<number> {
  // Find visitors who meet the threshold. One subquery counts qualifying
  // service_attendance rows per member; the outer UPDATE flips those ids.
  const result = await db
    .update(members)
    .set({
      memberType: 'attendee',
      updatedAt: sql`NOW()`,
    })
    .where(
      and(
        eq(members.memberType, 'visitor'),
        eq(members.isActive, true),
        sql`(
          SELECT COUNT(*) FROM ${serviceAttendance}
          INNER JOIN ${services} ON ${services.id} = ${serviceAttendance.serviceId}
          WHERE ${serviceAttendance.memberId} = ${members.id}
            AND ${services.serviceDate} >= (CURRENT_DATE - INTERVAL '${sql.raw(String(VISITOR_PROMOTION_WINDOW_DAYS))} days')
            AND ${services.isActive} = TRUE
        ) >= ${VISITOR_PROMOTION_THRESHOLD}`,
      ),
    )
    .returning({ id: members.id });

  const count = result.length;
  logger.info('lifecycle.visitorPromotion', {
    module: 'cron',
    action: 'visitor_promotion',
    promoted: count,
  });
  await dispatchVisitorPromotion(db, result.map((r) => r.id));
  return count;
}

export async function runLifecycleCron(db: Database): Promise<{
  agedOut: number;
  promoted: number;
  assignmentsExpired: number;
}> {
  const agedOut = await runAgingOutTransition(db);
  const promoted = await runVisitorPromotion(db);
  // Rides the nightly run rather than taking its own trigger, same as audit-log
  // retention does. It is housekeeping: an expired assignment already confers
  // nothing, so a missed run costs a freed index slot and no access at all.
  const assignmentsExpired = await runFollowupAssignmentExpiry(db);
  return { agedOut, promoted, assignmentsExpired };
}
