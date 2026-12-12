import type { Database } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { AuditAction, AuditOutcome } from '@kairos/types';
import { recordAuditEvent } from '../audit/service';

export interface ConcernFlags {
  welfareConcern: boolean;
  safeguardingConcern: boolean;
}

/**
 * Record a change to a concern flag on an existing follow-up.
 *
 * **Why this exists.** Follow-ups cannot be deleted: that was decided
 * 12/12/2026 and the two delete routes were removed in the same change. What
 * that closes is the loud way to destroy a safeguarding record. What it leaves
 * open is the quiet one: untick the box. The row survives, but it leaves the
 * `/concerns` inbox and from then on reads exactly like a follow-up on which
 * no concern was ever raised. Nothing else in the system can tell those two
 * states apart, so this row is the only thing that can.
 *
 * Ticking is recorded as well as unticking. A concern raised on an edit is
 * invisible in the row's `created_at`, so without this the record says the
 * concern was raised at the time of the original contact.
 *
 * **It carries no concern.** Which flag moved, and which way. Never the notes,
 * never the description, never the subject's name. An audit log holding
 * special-category data is a second copy of it under a different retention
 * period and a different access rule, which is how a protective measure turns
 * into a disclosure.
 *
 * Writes nothing when neither flag moved, which is the overwhelmingly common
 * case: a log that fires on every edit is a log nobody reads.
 */
export async function auditConcernAmendment(
  db: Database,
  auth: AuthContext,
  input: {
    followupId: string;
    branchId: string;
    contextKind: string;
    before: ConcernFlags;
    after: ConcernFlags;
  },
): Promise<void> {
  const changes: Record<string, string> = {};
  if (input.before.welfareConcern !== input.after.welfareConcern) {
    changes['welfareConcern'] = input.after.welfareConcern ? 'raised' : 'removed';
  }
  if (input.before.safeguardingConcern !== input.after.safeguardingConcern) {
    changes['safeguardingConcern'] = input.after.safeguardingConcern ? 'raised' : 'removed';
  }
  if (Object.keys(changes).length === 0) return;

  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.ConcernAmended,
    outcome: AuditOutcome.Success,
    targetType: 'member_followup',
    targetId: input.followupId,
    metadata: {
      branchId: input.branchId,
      contextKind: input.contextKind,
      ...changes,
    },
  });
}
