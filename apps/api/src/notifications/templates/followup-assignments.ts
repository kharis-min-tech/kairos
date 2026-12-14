/**
 * Somebody you were following up has moved on.
 *
 * Unlike the concerns templates beside this one, this email DOES name the
 * person. It is ordinary pastoral administration, not special-category data:
 * the recipient already held that person's contact details, the whole message
 * is "this name has left your list", and a message that withheld the name
 * would be unactionable rather than careful. What it does not carry is any
 * follow-up content, a concern flag, or a reason beyond the handoff itself.
 */

import { renderLayout, escapeHtml } from './_layout';

export interface FollowupAssignmentEndedPayload {
  /** The recipient's own first name, filled in by the dispatcher. */
  memberName: string;
  /** Who they were following up. */
  subjectName: string;
  /** Why it ended, already turned into a sentence by the caller. */
  reasonText: string;
  /** The recipient's own follow-up list. */
  portalUrl: string;
}

export function renderFollowupAssignmentEnded(p: FollowupAssignmentEndedPayload) {
  return {
    subject: `${p.subjectName} is no longer on your follow-up list`,
    html: renderLayout({
      heading: 'A follow-up has moved on',
      greeting: p.memberName,
      bodyHtml: `
        <p><strong>${escapeHtml(p.subjectName)}</strong> is no longer assigned
           to you: ${escapeHtml(p.reasonText)}</p>
        <p>Everything you recorded stays on their profile. Nothing has been
           deleted.</p>
      `,
      cta: { label: 'Open my follow-ups', url: p.portalUrl },
    }),
  };
}

export function digestFollowupAssignmentEnded(p: FollowupAssignmentEndedPayload) {
  return `${p.subjectName} is no longer on your follow-up list: ${p.reasonText}`;
}
