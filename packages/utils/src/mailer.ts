import { AwsClient } from 'aws4fetch';
import { logger } from './logger';

/**
 * Mailer secrets are bound once per Worker cold start (via `bindMailerEnv`)
 * or fall back to `process.env` for the Node dev server. The `bindMailerEnv`
 * pattern mirrors `bindDbEnv` in `apps/api/src/db.ts` — module-load must not
 * read env on Workers, because secrets only arrive per-request.
 */
export interface MailerSecrets {
  awsAccessKeyId: string;
  awsSecretAccessKey: string;
  awsRegion: string;
  emailFrom: string;
  frontendUrl: string;
  // Optional SES configuration set. When set, every send tags against this
  // config set so bounce/complaint metrics + suppression are per-environment.
  // Prod uses `kairos-transactional`; staging uses `kairos-staging`.
  // When unset, SES falls back to the identity's default configuration set.
  configurationSetName?: string;
}

let _secrets: MailerSecrets | null = null;
let _awsClient: AwsClient | null = null;

export function bindMailerEnv(secrets: Partial<MailerSecrets>): void {
  _secrets = {
    awsAccessKeyId: secrets.awsAccessKeyId ?? '',
    awsSecretAccessKey: secrets.awsSecretAccessKey ?? '',
    awsRegion: secrets.awsRegion ?? 'eu-west-2',
    emailFrom: secrets.emailFrom ?? '',
    frontendUrl: secrets.frontendUrl ?? 'http://localhost:3002',
    configurationSetName: secrets.configurationSetName,
  };
  _awsClient = null;
}

/**
 * Whether we can *positively prove* this is not a deployed environment.
 *
 * Copied in shape from `apps/api/src/lib/secret-env.ts`, deliberately rather
 * than imported: `@kairos/utils` does not depend on the API, and the API's
 * version takes a Hono `Context` the mailer never has.
 *
 * An allowlist, not `!== 'production'`. The Workers runtime sets no `NODE_ENV`
 * we control, so a negative check reads "not production" *in* production and
 * hands back the committed default, which is the bug this exists to remove.
 */
function isLocalOrTest(): boolean {
  if (typeof process === 'undefined' || !process.env) return false;
  if (process.env['VITEST']) return true;
  const nodeEnv = process.env['NODE_ENV'];
  return nodeEnv === 'test' || nodeEnv === 'development';
}

/**
 * Obviously not a real sender. Reachable only where `isLocalOrTest()` can
 * prove we are on a developer's machine, and never used against SES: a
 * machine with no AWS credentials returns from `sendEmail` before this is
 * read.
 */
const DEV_ONLY_EMAIL_FROM = '"Kharis Ministries (local dev)" <dev@localhost>';

/**
 * The From address, or a failed send.
 *
 * This used to default to `"Kharis Church" <noreply@kharis.org>`, which was
 * the apex and is no longer the sending domain. Two things were wrong with
 * that, and the second is the reason this function exists.
 *
 * It sent as the wrong domain. Production sends from `ikharis.kharis.org`
 * (see `docs/security/email-deliverability.md` §5), and the production IAM
 * policy is scoped to that identity with a `ses:FromAddress` condition, so a
 * send as the apex is refused with `AccessDenied` rather than delivered.
 *
 * And the failure taught nobody anything. `AccessDenied` on every email, with
 * a From address nothing in the configuration mentions, reads as a broken IAM
 * policy. The tempting fix is to widen the policy, which would undo the
 * reason the subdomain was chosen. Naming the missing variable costs one
 * throw and removes that whole detour.
 *
 * `key-management.md` §1 records the same defect in `JWT_SECRET` and
 * `SELF_CHECK_IN_QR_SECRET`, both closed on 8 November 2026. This one was
 * missed because it is in `packages/utils`, outside the sweep.
 */
function requireEmailFrom(secrets: MailerSecrets): string {
  if (secrets.emailFrom) return secrets.emailFrom;
  if (isLocalOrTest()) return DEV_ONLY_EMAIL_FROM;
  throw new Error(
    'EMAIL_FROM is not set. This environment refuses to fall back to a ' +
      'committed default, because the old default sent as the apex domain ' +
      'and the production IAM policy denies that, which surfaces as an ' +
      'opaque SES AccessDenied. Set it with ' +
      '`wrangler secret put EMAIL_FROM` (add `--env staging` for staging), ' +
      'to \'"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>\' in ' +
      'production.',
  );
}

function getSecrets(): MailerSecrets {
  if (_secrets) return _secrets;
  if (typeof process !== 'undefined' && process.env) {
    _secrets = {
      awsAccessKeyId: process.env['AWS_ACCESS_KEY_ID'] ?? '',
      awsSecretAccessKey: process.env['AWS_SECRET_ACCESS_KEY'] ?? '',
      awsRegion: process.env['AWS_REGION'] ?? 'eu-west-2',
      emailFrom: process.env['EMAIL_FROM'] ?? '',
      frontendUrl: process.env['FRONTEND_URL'] ?? 'http://localhost:3002',
      configurationSetName: process.env['SES_CONFIGURATION_SET'] || undefined,
    };
    return _secrets;
  }
  throw new Error('Mailer not configured — call bindMailerEnv() or set AWS_* env vars');
}

/**
 * True when both AWS keys are bound — i.e. the mailer will actually try to
 * hit SES rather than fall back to log-only. Signup uses this to decide
 * whether it's safe to omit the plaintext verification token from the
 * response body (live mailer → email is the canonical delivery path).
 */
export function isMailerLive(): boolean {
  const s = getSecrets();
  return Boolean(s.awsAccessKeyId && s.awsSecretAccessKey);
}

function getAwsClient(): AwsClient | null {
  const s = getSecrets();
  if (!s.awsAccessKeyId || !s.awsSecretAccessKey) return null;
  if (_awsClient) return _awsClient;
  _awsClient = new AwsClient({
    accessKeyId: s.awsAccessKeyId,
    secretAccessKey: s.awsSecretAccessKey,
    region: s.awsRegion,
    service: 'ses',
  });
  return _awsClient;
}

/**
 * Where a member goes when something has gone wrong.
 *
 * Until 25/12/2026 no email the system sent carried a support contact. The
 * closest any of them came was "If you didn't request this, ignore this
 * email", which helps the person who is fine and not the person who is not.
 * So a member whose reset email never arrived had exactly one address in
 * front of them, the `noreply@` in the From line, and that address is
 * deliberately not a mailbox: replying to it bounces.
 *
 * Note this is NOT the data protection contact. `dataprotection@kharis.org`
 * is published in the privacy notice and the other three policies, is a
 * different route for a different purpose, and must not be merged with this
 * one.
 */
const SUPPORT_EMAIL = 'tech@kharis.org';

/**
 * Appended to every email, in `sendEmail` rather than in each of the fifteen
 * templates, so a sixteenth cannot be added without it. Notification emails
 * come through `sendNotificationEmail` into the same place and are covered
 * too.
 */
function withSupportFooter(html: string): string {
  return `${html}
      <div style="font-family: sans-serif; max-width: 560px; margin: 24px auto 0;
                  border-top: 1px solid #e5e7eb; padding-top: 16px;">
        <p style="font-size:12px;color:#6b7280;margin:0 0 4px;">
          Need help, or not expecting this email? Email
          <a href="mailto:${SUPPORT_EMAIL}" style="color:#5D3FD3;">${SUPPORT_EMAIL}</a>.
        </p>
        <p style="font-size:12px;color:#6b7280;margin:0;">
          This message was sent from an address that cannot receive replies.
        </p>
      </div>`;
}

/**
 * Send an HTML email via SES v2 (REST). Falls back to log-only when AWS creds
 * are absent so local dev (no SES) still flows through this function.
 */
async function sendEmail(to: string, subject: string, html: string): Promise<void> {
  const s = getSecrets();
  const aws = getAwsClient();

  if (!aws) {
    // Deliberate: local development has no AWS account, and this keeps every
    // flow that sends mail working there. In a deployed environment it means
    // a forgotten AWS secret is SILENT non-delivery, not an error — no
    // verification emails, no password resets, and a 200 on every request
    // that should have sent one.
    //
    // So this is a warn with a stable event key rather than the info line it
    // used to be: it is the only signal that exists, and the production
    // smoke test requires zero hits on it. See
    // docs/security/email-deliverability.md §1.
    logger.warn('email.not_sent.no_credentials', { to, subject });
    return;
  }

  // Resolved here rather than in `getSecrets` so that a developer with no AWS
  // credentials still returns above instead of throwing: the only callers who
  // reach this line are about to talk to SES.
  const fromAddress = requireEmailFrom(s);

  const url = `https://email.${s.awsRegion}.amazonaws.com/v2/email/outbound-emails`;
  const payload: Record<string, unknown> = {
    FromEmailAddress: fromAddress,
    Destination: { ToAddresses: [to] },
    Content: {
      Simple: {
        Subject: { Data: subject, Charset: 'UTF-8' },
        Body: { Html: { Data: withSupportFooter(html), Charset: 'UTF-8' } },
      },
    },
  };
  if (s.configurationSetName) {
    payload['ConfigurationSetName'] = s.configurationSetName;
  }

  const res = await aws.fetch(url, {
    method: 'POST',
    body: JSON.stringify(payload),
    headers: { 'Content-Type': 'application/json' },
  });

  if (!res.ok) {
    const body = await res.text();
    logger.error('SES send failed', { status: res.status, body, to, subject });
    throw new Error(`SES send failed (${res.status}): ${body}`);
  }

  logger.info('Email sent', { to, subject, status: res.status });
}

function getFrontendUrl(): string {
  return getSecrets().frontendUrl;
}

/**
 * Send a pre-rendered notification email. The notification system in
 * `apps/api/src/notifications/` resolves recipients + applies preferences
 * upstream — this is the dumb send pipe.
 */
export async function sendNotificationEmail(
  to: string,
  subject: string,
  html: string,
): Promise<void> {
  await sendEmail(to, subject, html);
}

// ── Email change flow ──────────────────────────────────────────

export async function sendEmailChangeConfirmEmail(
  to: string,
  memberName: string,
  confirmLink: string,
): Promise<void> {
  await sendEmail(
    to,
    'Confirm your new email | Kharis Ministries',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Confirm your new email</h2>
        <p>Hi ${memberName},</p>
        <p>You asked to change the email on your Kharis Ministries account to this address.
           Click the button below to confirm the change. This link expires in
           <strong>24 hours</strong>.</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${confirmLink}"
             style="background:#5D3FD3;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;">
            Confirm new email
          </a>
        </p>
        <p style="word-break:break-all;color:#5D3FD3;font-size:12px;">
          ${confirmLink}
        </p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">
          If you didn't request this change, ignore this email.
        </p>
      </div>
    `,
  );
}

export async function sendEmailChangedAlertEmail(
  to: string,
  memberName: string,
  newEmail: string,
  undoLink: string,
): Promise<void> {
  await sendEmail(
    to,
    'Your Kharis Ministries email is being changed',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Email change requested</h2>
        <p>Hi ${memberName},</p>
        <p>Someone (hopefully you) requested to change the email on your Kharis
           Church account to <strong>${newEmail}</strong>.</p>
        <p>If this was you, no action is needed once the new address is
           confirmed.</p>
        <p>If this <strong>wasn't</strong> you, click below to revert the change
           and lock the account. You'll be sent a password reset link.</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${undoLink}"
             style="background:#b91c1c;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;">
            This wasn&apos;t me
          </a>
        </p>
        <p style="word-break:break-all;color:#b91c1c;font-size:12px;">
          ${undoLink}
        </p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">
          iKharis
        </p>
      </div>
    `,
  );
}

// ── Account / Auth emails ──────────────────────────────────────

export async function sendAccountVerificationEmail(
  to: string,
  memberName: string,
  verifyLink: string,
): Promise<void> {
  await sendEmail(
    to,
    'Verify your email | Kharis Ministries',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Confirm your email address</h2>
        <p>Hi ${memberName},</p>
        <p>Welcome to Kharis Ministries. Click the button below to confirm your email
           address and complete your registration. This link expires in
           <strong>24 hours</strong>.</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${verifyLink}"
             style="background:#5D3FD3;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;">
            Verify email
          </a>
        </p>
        <p>If the button doesn't work, copy and paste this link into your browser:</p>
        <p style="word-break:break-all;color:#5D3FD3;font-size:12px;">${verifyLink}</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">
          After you verify, an administrator will review your registration.
          You'll get a second email once your account is approved.
        </p>
      </div>
    `,
  );
}

export async function sendPasswordResetEmail(
  to: string,
  resetLink: string,
  memberName: string,
): Promise<void> {
  await sendEmail(
    to,
    'Reset Your Password | Kharis Ministries',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Reset Your Password</h2>
        <p>Hi ${memberName},</p>
        <p>We received a request to reset your Kharis Ministries account password.
           Click the button below to set a new password. This link expires in <strong>1 hour</strong>.</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${resetLink}"
             style="background:#5D3FD3;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;">
            Reset Password
          </a>
        </p>
        <p>If the button doesn't work, copy and paste this link into your browser:</p>
        <p style="word-break:break-all;color:#5D3FD3;">${resetLink}</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">
          If you didn't request a password reset, you can safely ignore this email.
          Your password will not change.
        </p>
      </div>
    `,
  );
}

export async function sendAccountApprovedEmail(
  to: string,
  memberName: string,
): Promise<void> {
  await sendEmail(
    to,
    'Your Kharis Ministries account has been approved',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #059669;">Account Approved!</h2>
        <p>Hi ${memberName},</p>
        <p>Great news: your Kharis Ministries account has been reviewed and approved by an administrator.</p>
        <p>You can now log in to access your full member portal, view fellowships, meetings, and more.</p>
        <p style="text-align: center; margin: 32px 0;">
          <a href="${getFrontendUrl()}/login"
             style="background:#5D3FD3;color:#fff;padding:12px 28px;border-radius:6px;text-decoration:none;font-weight:600;">
            Log In Now
          </a>
        </p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendAccountRejectedEmail(
  to: string,
  memberName: string,
): Promise<void> {
  await sendEmail(
    to,
    'Update on your Kharis Ministries account request',
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Account Request Update</h2>
        <p>Hi ${memberName},</p>
        <p>Thank you for registering with iKharis.</p>
        <p>After review, we were unable to approve your account at this time.
           If you believe this is an error, please contact your branch leadership directly.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

// ── Fellowship join request emails ─────────────────────────────

export async function sendJoinRequestReceivedEmail(
  to: string,
  memberName: string,
  fellowshipName: string,
): Promise<void> {
  await sendEmail(
    to,
    `Join Request Received: ${fellowshipName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Request Received</h2>
        <p>Hi ${memberName},</p>
        <p>We've received your request to join <strong>${fellowshipName}</strong>.</p>
        <p>Our team reviews requests as soon as possible. While we aim to respond within 14 days,
           this is an estimate and not a guarantee; responses may take longer during busy periods.</p>
        <p>We'll be in touch once your request has been reviewed.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendJoinRequestApprovedEmail(
  to: string,
  memberName: string,
  fellowshipName: string,
): Promise<void> {
  await sendEmail(
    to,
    `You've been added to ${fellowshipName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #059669;">Welcome to ${fellowshipName}!</h2>
        <p>Hi ${memberName},</p>
        <p>Great news: your request to join <strong>${fellowshipName}</strong> has been approved.
           You are now an active member of the fellowship.</p>
        <p>Log in to the Kharis Ministries portal to view fellowship details, meetings, and more.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendJoinRequestRejectedEmail(
  to: string,
  memberName: string,
  fellowshipName: string,
): Promise<void> {
  await sendEmail(
    to,
    `Update on your request to join ${fellowshipName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Request Update</h2>
        <p>Hi ${memberName},</p>
        <p>Thank you for your interest in joining <strong>${fellowshipName}</strong>.
           After review, we're unable to approve your request at this time.</p>
        <p>If you have any questions, please reach out to your branch leadership directly.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

// ── New believers / mentoring ──────────────────────────────────

export async function sendMentorAssignedEmail(
  to: string,
  mentorName: string,
  studentName: string,
): Promise<void> {
  await sendEmail(
    to,
    `You've been assigned as a mentor | Kharis Ministries`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Mentor Assignment</h2>
        <p>Hi ${mentorName},</p>
        <p>You have been assigned as a mentor for <strong>${studentName}</strong> in the New Believers programme.</p>
        <p>Please reach out to them and support them through their journey of faith.</p>
        <p>Log in to the Kharis Ministries portal to view their enrolment details.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

// ── Department recruitment pipeline emails ─────────────────────

export async function sendInterviewScheduledEmail(
  to: string,
  memberName: string,
  departmentName: string,
  details: { scheduledAt: Date; format: 'in_person' | 'virtual'; location?: string | null },
): Promise<void> {
  const when = details.scheduledAt.toLocaleString('en-GB');
  const formatLabel = details.format === 'virtual' ? 'Virtual' : 'In Person';

  await sendEmail(
    to,
    `Interview scheduled: ${departmentName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #5D3FD3;">Interview Scheduled</h2>
        <p>Hi ${memberName},</p>
        <p>Your interview to join <strong>${departmentName}</strong> has been scheduled.</p>
        <ul style="line-height: 1.8;">
          <li><strong>When:</strong> ${when}</li>
          <li><strong>Format:</strong> ${formatLabel}</li>
          ${details.location ? `<li><strong>Location:</strong> ${details.location}</li>` : ''}
        </ul>
        <p>Please reach out to your branch leadership if you need to reschedule.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendOfferExtendedEmail(
  to: string,
  memberName: string,
  departmentName: string,
  details: { expiresAt: Date | null; probationDays: number; message?: string | null },
): Promise<void> {
  const expiresLabel = details.expiresAt
    ? `This offer expires on <strong>${details.expiresAt.toLocaleDateString('en-GB')}</strong>.`
    : '';

  await sendEmail(
    to,
    `You have an offer to join ${departmentName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #059669;">You've been offered a place</h2>
        <p>Hi ${memberName},</p>
        <p>Following your interview, we'd love to have you join <strong>${departmentName}</strong>.</p>
        ${details.message ? `<blockquote style="border-left:4px solid #5D3FD3;padding-left:12px;color:#374151;">${details.message}</blockquote>` : ''}
        <p>If you accept, you will start a <strong>${details.probationDays}-day probation</strong> with the team.</p>
        ${expiresLabel ? `<p>${expiresLabel}</p>` : ''}
        <p>Log in to the Kharis portal to accept or decline the offer.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendProbationStartedEmail(
  to: string,
  memberName: string,
  departmentName: string,
  details: { probationDays: number },
): Promise<void> {
  await sendEmail(
    to,
    `Welcome to ${departmentName}: probation started`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #059669;">Welcome, probation started</h2>
        <p>Hi ${memberName},</p>
        <p>You're now part of <strong>${departmentName}</strong> on a
           <strong>${details.probationDays}-day probation</strong>.</p>
        <p>Your team lead will check in with you at the end of the probation to confirm your full membership.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}

export async function sendProbationPassedEmail(
  to: string,
  memberName: string,
  departmentName: string,
): Promise<void> {
  await sendEmail(
    to,
    `You're now a full member of ${departmentName}`,
    `
      <div style="font-family: sans-serif; max-width: 560px; margin: 0 auto;">
        <h2 style="color: #059669;">Probation passed</h2>
        <p>Hi ${memberName},</p>
        <p>Congratulations, you've completed probation and are now a full member of
           <strong>${departmentName}</strong>.</p>
        <hr style="margin:32px 0;border:none;border-top:1px solid #e5e7eb;" />
        <p style="font-size:12px;color:#6b7280;">iKharis</p>
      </div>
    `,
  );
}
