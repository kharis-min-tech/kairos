import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { bindMailerEnv, isMailerLive, sendNotificationEmail } from './mailer';

/**
 * Two things about every outgoing email, tested at the SES payload rather
 * than against the helper that builds it, so the wiring is covered and not
 * just the string.
 *
 * The support footer exists because until 25/12/2026 nothing the system sent
 * told a member where to go when it had gone wrong. The only address in front
 * of someone whose reset email never arrived was the `noreply@` in the From
 * line, and that address is deliberately not a mailbox.
 */

const ORIGINAL_FETCH = globalThis.fetch;
let sentBodies: string[] = [];

function captureSends() {
  sentBodies = [];
  // aws4fetch signs by building a Request and calling `fetch(request)` with a
  // single argument, so the body is on the Request rather than in an init
  // object. Reading only `init.body` captures an empty string and every
  // assertion below passes vacuously.
  globalThis.fetch = vi.fn(async (input: unknown, init?: { body?: unknown }) => {
    let body = init?.body;
    if (body === undefined && input instanceof Request) {
      body = await input.clone().text();
    }
    sentBodies.push(String(body ?? ''));
    return new Response('{}', { status: 200 });
  }) as unknown as typeof fetch;
}

function liveMailer() {
  bindMailerEnv({
    awsAccessKeyId: 'AKIAEXAMPLE',
    awsSecretAccessKey: 'secret',
    awsRegion: 'eu-west-2',
    emailFrom: '"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>',
    frontendUrl: 'https://ikharis.kharis.org',
    configurationSetName: 'kairos-transactional',
  });
}

beforeEach(captureSends);
afterEach(() => {
  globalThis.fetch = ORIGINAL_FETCH;
  vi.restoreAllMocks();
});

describe('the support footer', () => {
  it('reaches SES on a notification email', async () => {
    liveMailer();
    await sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>');

    expect(sentBodies).toHaveLength(1);
    const payload = JSON.parse(sentBodies[0]!);
    const html = payload.Content.Simple.Body.Html.Data;

    expect(html).toContain('<p>Body</p>');
    expect(html).toContain('tech@kharis.org');
    expect(html).toContain('mailto:tech@kharis.org');
  });

  it('says the From address cannot take a reply', async () => {
    liveMailer();
    await sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>');

    const html = JSON.parse(sentBodies[0]!).Content.Simple.Body.Html.Data;
    expect(html).toMatch(/cannot receive replies/i);
  });

  it('comes after the body, not instead of it', async () => {
    liveMailer();
    await sendNotificationEmail('member@example.com', 'Subject', '<p>Unique body marker</p>');

    const html = JSON.parse(sentBodies[0]!).Content.Simple.Body.Html.Data;
    expect(html.indexOf('Unique body marker')).toBeLessThan(html.indexOf('tech@kharis.org'));
  });

  it('is not the data protection contact', async () => {
    liveMailer();
    await sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>');

    // dataprotection@kharis.org is published in all four policies and is a
    // different route for a different purpose. Merging them would route
    // subject access requests into the support queue.
    const html = JSON.parse(sentBodies[0]!).Content.Simple.Body.Html.Data;
    expect(html).not.toContain('dataprotection@kharis.org');
  });
});

describe('the configuration set', () => {
  it('is named on every send, which is why the IAM policy needs its ARN', async () => {
    liveMailer();
    await sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>');

    // See docs/security/email-deliverability.md §4. A policy scoped to the
    // identity alone denies every send because of this line.
    expect(JSON.parse(sentBodies[0]!).ConfigurationSetName).toBe('kairos-transactional');
  });
});

describe('when the AWS credentials are missing', () => {
  it('sends nothing and does not throw', async () => {
    bindMailerEnv({ awsAccessKeyId: '', awsSecretAccessKey: '' });

    expect(isMailerLive()).toBe(false);
    await expect(
      sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>'),
    ).resolves.toBeUndefined();
    expect(sentBodies).toHaveLength(0);
  });

  it('warns under a stable key, because that is the only signal there is', async () => {
    const { logger } = await import('./logger');
    const warn = vi.spyOn(logger, 'warn').mockImplementation(() => {});
    bindMailerEnv({ awsAccessKeyId: '', awsSecretAccessKey: '' });

    await sendNotificationEmail('member@example.com', 'Subject', '<p>Body</p>');

    // The production smoke test greps Workers Logs for this exact key and
    // requires zero hits. A forgotten secret is otherwise silent: a 200 on
    // every request that should have sent mail.
    expect(warn).toHaveBeenCalledWith(
      'email.not_sent.no_credentials',
      expect.objectContaining({ to: 'member@example.com' }),
    );
  });
});

/**
 * `EMAIL_FROM` used to default to `"Kharis Church" <noreply@kharis.org>`, the
 * apex, which stopped being the sending domain when production moved to
 * `ikharis.kharis.org`. The production IAM policy is scoped to that identity
 * with a `ses:FromAddress` condition, so the old default would have been
 * refused by SES with `AccessDenied` on every single email.
 *
 * These pin the replacement: a deployed environment with no `EMAIL_FROM`
 * fails loudly and names the variable, rather than sending as a domain the
 * policy denies.
 */
describe('EMAIL_FROM fails closed', () => {
  const ORIGINAL_VITEST = process.env['VITEST'];
  const ORIGINAL_NODE_ENV = process.env['NODE_ENV'];

  function pretendDeployed() {
    // `isLocalOrTest()` proves "local" from these two. Both must go, or the
    // test passes vacuously by taking the developer path it is meant to skip.
    delete process.env['VITEST'];
    process.env['NODE_ENV'] = 'production';
  }

  afterEach(() => {
    if (ORIGINAL_VITEST === undefined) delete process.env['VITEST'];
    else process.env['VITEST'] = ORIGINAL_VITEST;
    if (ORIGINAL_NODE_ENV === undefined) delete process.env['NODE_ENV'];
    else process.env['NODE_ENV'] = ORIGINAL_NODE_ENV;
  });

  it('throws, naming EMAIL_FROM, when deployed without it', async () => {
    pretendDeployed();
    bindMailerEnv({
      awsAccessKeyId: 'AKIAEXAMPLE',
      awsSecretAccessKey: 'secret',
      awsRegion: 'eu-west-2',
      // emailFrom deliberately absent
      configurationSetName: 'kairos-transactional',
    });

    await expect(
      sendNotificationEmail('someone@example.com', 'Subject', '<p>Body</p>'),
    ).rejects.toThrow(/EMAIL_FROM is not set/);
  });

  it('never falls back to the apex, which the IAM policy denies', async () => {
    pretendDeployed();
    bindMailerEnv({
      awsAccessKeyId: 'AKIAEXAMPLE',
      awsSecretAccessKey: 'secret',
      configurationSetName: 'kairos-transactional',
    });

    // Swallowed rather than asserted on, so the assertions below run whether
    // it throws or not. Ordered this way deliberately: against the old code
    // the send SUCCEEDS, and `rejects.toThrow()` first would stop the test
    // before it ever looked at what was sent.
    await sendNotificationEmail(
      'someone@example.com',
      'Subject',
      '<p>Body</p>',
    ).catch(() => undefined);

    // The real regression: not that it threw, but that nothing went to SES
    // as the old default. That send is an AccessDenied in production.
    expect(sentBodies.join('')).not.toContain('noreply@kharis.org');
    expect(sentBodies).toHaveLength(0);
  });

  it('a developer with no credentials still logs and returns, not throws', async () => {
    // The point of resolving the address at the point of use: local dev has
    // neither AWS keys nor EMAIL_FROM, and must keep working.
    bindMailerEnv({ awsAccessKeyId: '', awsSecretAccessKey: '' });

    await expect(
      sendNotificationEmail('someone@example.com', 'Subject', '<p>Body</p>'),
    ).resolves.toBeUndefined();
    expect(sentBodies).toHaveLength(0);
  });

  it('still sends when EMAIL_FROM is set, with that exact address', async () => {
    pretendDeployed();
    bindMailerEnv({
      awsAccessKeyId: 'AKIAEXAMPLE',
      awsSecretAccessKey: 'secret',
      emailFrom: '"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>',
      configurationSetName: 'kairos-transactional',
    });

    await sendNotificationEmail('someone@example.com', 'Subject', '<p>Body</p>');

    expect(sentBodies).toHaveLength(1);
    const payload = JSON.parse(sentBodies[0]!);
    expect(payload.FromEmailAddress).toBe(
      '"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>',
    );
  });
});
