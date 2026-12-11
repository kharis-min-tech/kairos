/**
 * Concerns category templates: a welfare or a safeguarding concern was raised
 * on a follow-up.
 *
 * **These emails carry no detail, and that is the design, not an omission.**
 * No member name, no concern description, no note text, no link to the person.
 * A concern record is special-category data under UK GDPR and is often about a
 * child. Email is the least controlled surface we have: it is forwarded,
 * synced to phones, read on shared screens and kept after the reader leaves
 * the role. The app is where the detail lives, behind `welfare:read` or
 * `safeguarding:read` and an audit trail; the email's whole job is to make
 * somebody open it.
 *
 * The branch IS named, because a Safeguarding Head holds every branch and
 * "a concern was raised somewhere" is not actionable. A branch name is not a
 * person.
 *
 * Routed via NotificationCategory.Concerns, which is always-on and immediate:
 * see NOTIFICATION_ALWAYS_ON_CATEGORIES.
 */

import { renderLayout, escapeHtml } from './_layout';

export interface ConcernRaisedPayload {
  /** The recipient's own first name, filled in by the dispatcher. */
  memberName: string;
  /** The branch the concern was raised at. The only detail the email carries. */
  branchName: string;
  /** Deep link to the branch concerns inbox. Carries no member id. */
  portalUrl: string;
}

export function renderWelfareConcernRaised(p: ConcernRaisedPayload) {
  return {
    subject: `Welfare concern raised at ${p.branchName}`,
    html: renderLayout({
      heading: 'Welfare concern raised',
      greeting: p.memberName,
      bodyHtml: `
        <p>A welfare concern has been raised on a follow-up at
           <strong>${escapeHtml(p.branchName)}</strong>.</p>
        <p>The details are in the concerns inbox. They are deliberately not in
           this email.</p>
      `,
      cta: { label: 'Open concerns', url: p.portalUrl },
    }),
  };
}

export function renderSafeguardingConcernRaised(p: ConcernRaisedPayload) {
  return {
    subject: `Safeguarding concern raised at ${p.branchName}`,
    html: renderLayout({
      heading: 'Safeguarding concern raised',
      greeting: p.memberName,
      bodyHtml: `
        <p>A safeguarding concern has been raised on a follow-up at
           <strong>${escapeHtml(p.branchName)}</strong>.</p>
        <p>The details are in the safeguarding inbox. They are deliberately not
           in this email.</p>
        <p>Please review it today.</p>
      `,
      cta: { label: 'Open safeguarding', url: p.portalUrl },
    }),
  };
}

// ── Digest lines ──
//
// Present for registry completeness only. The concerns category is always
// immediate (NOTIFICATION_ALWAYS_ON_CATEGORIES), so no concern row can reach
// the daily digest cron. They repeat the no-detail rule in case that ever
// changes: a digest is a longer-lived artefact than a single email.

export function digestWelfareConcernRaised(p: ConcernRaisedPayload): string {
  return `A welfare concern was raised (${p.branchName})`;
}

export function digestSafeguardingConcernRaised(p: ConcernRaisedPayload): string {
  return `A safeguarding concern was raised (${p.branchName})`;
}
