import { eq } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { branches } from '@kairos/database';
import { NotificationEventType } from '@kairos/types';
import { logger } from '@kairos/utils';
import { dispatchNotification } from './service';
import {
  resolveBranchSystemAdmins,
  resolveMainPastor,
  resolveSafeguardingHead,
  resolveSafeguardingLeads,
} from './recipients';

/**
 * Tell somebody a concern was raised.
 *
 * Until now the safeguarding and welfare channel was pull-only: the two flags
 * on `member_followups` were written by three services and dispatched nothing
 * at all, so a concern reached nobody until a person chose to open the inbox.
 * Detection that depends on someone logging in is the classic safeguarding
 * failure, and it is the first thing an inspector asks about.
 *
 * **The two concerns have different recipients, which is why they are two
 * events and not one.** A welfare concern is branch administration: the
 * Branch System Admin and the Main Pastor. A safeguarding concern is a
 * protection matter with an escalation route that must not run through the
 * branch it may need to escalate past: the branch Safeguarding Lead, the Main
 * Pastor, and the church Safeguarding Head. Collapsing them into one message
 * would either tell the Branch System Admin about a safeguarding case they
 * cannot open, or stop telling them about welfare, which they handle.
 *
 * The Main Pastor is in both lists deliberately. Confirmed with the church
 * 11/12/2026: the pastor is told for welfare as well as safeguarding.
 *
 * Neither email carries any detail — see ./templates/concerns.ts.
 *
 * Errors are swallowed by `dispatchNotification` itself and logged there. The
 * callers are user-facing write paths and a failed notification must never
 * fail the record: a concern that was saved but not announced is recoverable,
 * a concern that was never saved is not.
 */
export async function dispatchConcernsRaised(
  db: Database,
  input: {
    branchId: string;
    /** The follow-up the concern was raised on. Audit handle, never emailed. */
    followupId: string;
    welfare: boolean;
    safeguarding: boolean;
  },
): Promise<void> {
  if (!input.welfare && !input.safeguarding) return;

  const [branch] = await db
    .select({ branchName: branches.branchName })
    .from(branches)
    .where(eq(branches.id, input.branchId))
    .limit(1);

  // A follow-up's branch_id is NOT NULL and references branches, so this is
  // unreachable short of a broken row. Named rather than defaulted silently,
  // because the branch name is the one piece of routing information the
  // recipient gets and "a concern was raised somewhere" is not actionable.
  if (!branch) {
    logger.warn('concern notification: branch not found', {
      branchId: input.branchId,
      followupId: input.followupId,
    });
    return;
  }

  const portalUrl = concernsPortalUrl();

  if (input.welfare) {
    const [sysAdmins, pastors] = await Promise.all([
      resolveBranchSystemAdmins(db, input.branchId),
      resolveMainPastor(db, input.branchId),
    ]);
    await dispatchNotification(db, {
      eventType: NotificationEventType.ConcernsWelfareRaised,
      recipientMemberIds: [...sysAdmins, ...pastors],
      branchId: input.branchId,
      subjectType: 'member_followup',
      subjectId: input.followupId,
      payload: { branchName: branch.branchName, portalUrl },
    });
  }

  if (input.safeguarding) {
    const [leads, pastors, head] = await Promise.all([
      resolveSafeguardingLeads(db, input.branchId),
      resolveMainPastor(db, input.branchId),
      resolveSafeguardingHead(db),
    ]);
    await dispatchNotification(db, {
      eventType: NotificationEventType.ConcernsSafeguardingRaised,
      recipientMemberIds: [...leads, ...pastors, ...head],
      branchId: input.branchId,
      subjectType: 'member_followup',
      subjectId: input.followupId,
      payload: { branchName: branch.branchName, portalUrl },
    });
  }
}

/**
 * The branch concerns inbox. Deliberately carries no member id: a URL is
 * detail, it survives in browser history and in the forwarded email, and the
 * reader has to pass the inbox's own permission check either way.
 */
function concernsPortalUrl(): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/concerns`;
}
