import { describe, it, expect } from 'vitest';
import { NotificationEventType, NOTIFICATION_CATEGORIES } from '@kairos/types';
import { TEMPLATE_REGISTRY } from '../template-registry';
import {
  renderWelfareConcernRaised,
  renderSafeguardingConcernRaised,
  digestWelfareConcernRaised,
  digestSafeguardingConcernRaised,
} from './concerns';

/**
 * The no-detail rule, written down as assertions.
 *
 * A concern record is special-category data under UK GDPR and is often about a
 * child. Email is forwarded, synced to phones, read on shared screens and kept
 * after the reader leaves the role. The app is where the detail lives, behind
 * `welfare:read` or `safeguarding:read` and an audit trail; this email's whole
 * job is to make somebody open it.
 *
 * These cases fail the moment a helpful detail is added to a template.
 */

const payload = {
  memberName: 'Ruth',
  branchName: 'Bristol',
  portalUrl: 'https://app.example/concerns',
};

/** Things that must never appear, injected as if a caller had passed them. */
const FORBIDDEN = {
  subjectName: 'Grace Adeyemi',
  notes: 'disclosed at the door that her father hits her',
  description: 'bruising on the left arm',
  memberId: '660e8400-0000-0000-0000-000000000099',
};

describe('concern emails carry no detail', () => {
  for (const [name, render] of [
    ['welfare', renderWelfareConcernRaised],
    ['safeguarding', renderSafeguardingConcernRaised],
  ] as const) {
    it(`${name}: names the branch and the recipient, and nothing about the subject`, () => {
      const out = render({ ...payload, ...FORBIDDEN } as never);
      const whole = `${out.subject} ${out.html}`;
      for (const value of Object.values(FORBIDDEN)) {
        expect(whole).not.toContain(value);
      }
      expect(whole).toContain('Bristol');
      expect(whole).toContain('Ruth');
    });

    it(`${name}: says plainly that the detail is withheld`, () => {
      const out = render(payload);
      // So a reader does not treat the thin email as a thin concern.
      expect(out.html.toLowerCase()).toContain('deliberately not');
    });

    it(`${name}: links to the inbox and carries no record id`, () => {
      const out = render(payload);
      expect(out.html).toContain('https://app.example/concerns');
      expect(out.html).not.toContain(FORBIDDEN.memberId);
    });
  }

  it('the digest lines carry no detail either', () => {
    // Unreachable today, because `concerns` is always immediate. Pinned
    // because a digest is a longer-lived artefact than a single email.
    const both = [
      digestWelfareConcernRaised({ ...payload, ...FORBIDDEN } as never),
      digestSafeguardingConcernRaised({ ...payload, ...FORBIDDEN } as never),
    ].join(' ');
    for (const value of Object.values(FORBIDDEN)) {
      expect(both).not.toContain(value);
    }
  });
});

describe('concern events are registered', () => {
  for (const eventType of [
    NotificationEventType.ConcernsWelfareRaised,
    NotificationEventType.ConcernsSafeguardingRaised,
  ]) {
    it(`${eventType} resolves to a template`, () => {
      // An unregistered event type is dropped by the dispatcher with a warning
      // and reaches nobody, which for this category is the failure the PR
      // exists to remove.
      const entry = TEMPLATE_REGISTRY[eventType];
      expect(entry).toBeDefined();
      expect(entry!.category).toBe('concerns');
    });
  }

  it('concerns is a category the preferences page offers', () => {
    expect(NOTIFICATION_CATEGORIES).toContain('concerns');
  });
});
