/**
 * Administrative security mail must not name the administrator.
 *
 * Reported from the pilot: a member whose role was revoked received an email
 * saying it had been removed *by Jane Smith*. Role grants said the same, and
 * so did the mail sent when an admin removes someone's second factor.
 *
 * Who holds which role in a branch is administration. Naming the person turns
 * an administrative decision into a personal one and hands the recipient a
 * colleague to take it up with — exactly the conversation an org structure
 * exists to prevent. Every one of these mails already points at "your branch
 * administrator", which is a role, reaches somebody who can read the audit
 * log, and is followable without a name.
 *
 * The actor is not lost. Each of these writes an audit row naming them. This
 * governs one thing: what the affected member is told.
 *
 * Tested at the RENDERED output rather than the payload, because that is what
 * the member reads. A payload assertion would pass if somebody later
 * reintroduced the name through a different field, or through the subject
 * line, or through a digest string — all three of which this covers.
 *
 * The workflow templates deliberately still name the actor and are not tested
 * here: a follow-up assigned to you is ordinary collaboration, where knowing
 * who handed it to you is the useful part.
 */
import { describe, it, expect } from 'vitest';
import {
  renderRoleGranted,
  renderRoleRevoked,
  renderMfaReset,
  digestRoleGranted,
  digestRoleRevoked,
  digestMfaReset,
} from './security';

/** A name distinctive enough that a substring match cannot be a coincidence. */
const ACTOR_FIRST = 'Zephaniah';
const ACTOR_LAST = 'Quartermaine';

describe('administrative security mail does not name the actor', () => {
  const cases = [
    {
      name: 'role granted',
      render: () =>
        renderRoleGranted({
          memberName: 'Ada Obi',
          roleName: 'Fellowship Leader',
          scopeLabel: 'Kharis London Central',
          portalUrl: 'https://example.test/dashboard',
        }),
      digest: () =>
        digestRoleGranted({
          memberName: 'Ada Obi',
          roleName: 'Fellowship Leader',
          scopeLabel: 'Kharis London Central',
          portalUrl: 'https://example.test/dashboard',
        }),
    },
    {
      name: 'role revoked',
      render: () =>
        renderRoleRevoked({
          memberName: 'Ada Obi',
          roleName: 'Fellowship Leader',
          scopeLabel: 'Kharis London Central',
          portalUrl: 'https://example.test/dashboard',
        }),
      digest: () =>
        digestRoleRevoked({
          memberName: 'Ada Obi',
          roleName: 'Fellowship Leader',
          scopeLabel: 'Kharis London Central',
          portalUrl: 'https://example.test/dashboard',
        }),
    },
    {
      name: 'MFA reset',
      render: () =>
        renderMfaReset({
          memberName: 'Ada Obi',
          occurredAt: new Date('2026-05-21T14:30:00.000Z'),
          setupUrl: 'https://example.test/security',
        }),
      digest: () =>
        digestMfaReset({
          memberName: 'Ada Obi',
          occurredAt: new Date('2026-05-21T14:30:00.000Z'),
          setupUrl: 'https://example.test/security',
        }),
    },
  ];

  it.each(cases)('$name carries no actor name in subject or body', ({ render }) => {
    const out = render();
    const whole = `${out.subject}\n${out.html}`;

    expect(whole).not.toContain(ACTOR_FIRST);
    expect(whole).not.toContain(ACTOR_LAST);
    // The shape the bug took, rather than only the name it took it with.
    expect(whole).not.toMatch(/\bby\s+[A-Z][a-z]+\s+[A-Z][a-z]+/);
  });

  it.each(cases)('$name carries no actor name in its digest line', ({ digest }) => {
    const line = digest();
    expect(line).not.toContain(ACTOR_FIRST);
    expect(line).not.toContain(ACTOR_LAST);
    expect(line).not.toMatch(/\bby\s+[A-Z][a-z]+\s+[A-Z][a-z]+/);
  });

  /**
   * The payload type is the real guard: the field is gone, so a caller cannot
   * supply a name even by mistake. TypeScript enforces that at compile time
   * and this records the intent for anyone reading the tests rather than the
   * types.
   */
  it.each(cases)('$name accepts no actor field on its payload', ({ render }) => {
    // @ts-expect-error — the payload has no actor field, by design.
    expect(() => render({ grantedByName: ACTOR_FIRST })).not.toThrow();
  });

  /**
   * The counterweight. These mails still have to be useful: the member must
   * learn what changed and how to query it, or removing the name has just
   * made them worse.
   */
  it('still tells the member what changed and who to ask', () => {
    // Collapse whitespace before matching. The bodies are template literals
    // wrapped for readability, so "your branch\n   administrator" is one
    // phrase to a reader and two tokens to `toContain` — which is a fact
    // about the source formatting, not about what the member is told.
    const flat = (html: string) => html.replace(/\s+/g, ' ');

    const revoked = flat(
      renderRoleRevoked({
        memberName: 'Ada Obi',
        roleName: 'Fellowship Leader',
        scopeLabel: 'Kharis London Central',
        portalUrl: 'https://example.test/dashboard',
      }).html,
    );
    expect(revoked).toContain('Fellowship Leader');
    expect(revoked).toContain('Kharis London Central');
    expect(revoked).toContain('branch administrator');

    const reset = flat(
      renderMfaReset({
        memberName: 'Ada Obi',
        occurredAt: new Date('2026-05-21T14:30:00.000Z'),
        setupUrl: 'https://example.test/security',
      }).html,
    );
    expect(reset).toContain('an administrator');
    expect(reset).toContain('branch administrator');
    // It must still say WHEN, which is what makes "that wasn't me" checkable.
    expect(reset).toMatch(/21\/05\/2026/);
  });
});
