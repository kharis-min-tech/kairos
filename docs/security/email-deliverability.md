# Email deliverability: SES, SPF, DKIM and DMARC

How transactional mail leaves Kairos, what has to be true in AWS and DNS for
it to arrive, and what is currently not true. Written 25 December 2026, while
preparing the production launch.

Every observation about DNS below was taken from a live lookup on that date
and can be re-taken with the commands given. Everything about the AWS account
is stated as something to check, not something checked, because the account is
not reachable from the repository.

---

## 1. How a Kairos email is actually sent

`packages/utils/src/mailer.ts` posts to the **SES v2 REST API** directly, with
no SDK:

```
POST https://email.${AWS_REGION}.amazonaws.com/v2/email/outbound-emails
```

signed with `AwsClient` (SigV4) from the `AWS_ACCESS_KEY_ID` /
`AWS_SECRET_ACCESS_KEY` Worker secrets. Three things about that shape matter
downstream and are easy to get wrong:

1. **The IAM action is `ses:SendEmail`.** The v2 endpoint path says
   `outbound-emails`, which tempts you into looking for an action by that
   name. There isn't one.
2. **`ConfigurationSetName` is always sent when `SES_CONFIGURATION_SET` is
   set** (`mailer.ts:103`), and it is set, to `kairos-transactional` in
   production and `kairos-staging` on staging. This changes what the IAM
   policy must allow. See §4.
3. **`FromEmailAddress` is `EMAIL_FROM` verbatim**, so whatever that secret
   holds is the identity SES authorises against.

### The silent-failure mode

`sendEmail` returns normally, having sent nothing, when either AWS credential
is absent:

```ts
if (!aws) {
  logger.warn('email.not_sent.no_credentials', { to, subject });
  return;
}
```

This is deliberate, so local development works without an AWS account. In a
deployed environment it means **a forgotten secret produces silent
non-delivery, not an error**: no verification emails, no password resets, no
notifications, and a 200 on every request that should have sent one. The log
line above is the only signal, which is why it is a `warn` with a stable event
key you can filter Workers Logs on. Before telling anybody the system is live,
confirm that key appears zero times.

Signup is the one flow that already copes: it calls `isMailerLive()` and
keeps the plaintext verification token in the response when the mailer is
dead, so an operator can still complete a signup by hand.

---

## 2. What DNS says today

```bash
dig +short kharis.org TXT
dig +short _dmarc.kharis.org TXT
dig +short kharis.org MX
```

| Record | Value on 25/12/2026 |
|---|---|
| DMARC | `v=DMARC1; p=reject; rua=mailto:website@kharis.org` |
| SPF | `v=spf1 include:spf.protection.outlook.com include:spf.bolddesk.com -all` |
| MX | `kharis-org.mail.protection.outlook.com` (Microsoft 365) |

`kairos.kharis.org` publishes no DMARC record of its own, and the apex policy
carries no `sp=`, so subdomains inherit `p=reject` too.

### This is stricter than the launch plan assumed

The plan asked us to "check DMARC is published and at least `p=none` with an
`rua`". It is `p=reject`, which is the strongest policy there is and the right
one for a church that gets impersonated. It also removes the margin for error:
under `p=none` a misconfigured sender still arrives and merely gets reported;
under `p=reject` it is **refused at the receiving server**. There is no spam
folder to go looking in.

### Only DKIM can carry us, and here is why

DMARC passes if *either* SPF or DKIM passes **and is aligned** with the
`From:` domain. Take them in turn.

**SPF cannot align.** Alignment is evaluated against the envelope sender
(`MAIL FROM` / Return-Path), not the `From:` header. SES's default MAIL FROM
is a subdomain of `amazonses.com`, which is a different organisational domain
from `kharis.org`, so alignment fails under relaxed matching as well as
strict. Note what this means: **adding SES to the SPF record above would not
fix it.** The only fix is configuring a custom MAIL FROM domain in SES, such
as `mail.kharis.org`, which needs its own MX and SPF records.

**So DKIM is load-bearing.** SES Easy DKIM, once the three CNAMEs it generates
are published on `kharis.org`, signs with `d=kharis.org`, which aligns, and
DMARC passes. Without it SES still signs, but with `d=amazonses.com`, which
does not align. DKIM passes, DMARC fails, and `p=reject` does the rest.

**The failure is total and silent on our side.** SES accepts the call and
returns 200, `mailer.ts` logs `Email sent`, and the receiving server refuses
the message. Nothing in Kairos notices. The bounce is only visible in SES,
which is exactly what §3 exists for.

Easy DKIM selectors are random tokens, so you cannot confirm this with `dig`
unless you already know them. It has to be read out of SES.

---

## 3. What to confirm in AWS, in order

Everything here is in `eu-west-2`. Staging's separate `kairos-staging`
configuration set stays separate, so its suppression list never reaches
production.

**1. The domain identity is verified and Easy DKIM is enabled.**

```bash
aws sesv2 get-email-identity --email-identity kharis.org --region eu-west-2
```

Want `VerifiedForSendingStatus: true` and `DkimAttributes.Status: SUCCESS`
with `SigningAttributesOrigin: AWS_SES` (Easy DKIM). Anything else and §2
applies in full.

**2. The `kairos-transactional` configuration set exists.**

```bash
aws sesv2 get-configuration-set --configuration-set-name kairos-transactional --region eu-west-2
```

**3. It has an event destination covering bounces, complaints and
deliveries.**

```bash
aws sesv2 get-configuration-set-event-destinations \
  --configuration-set-name kairos-transactional --region eu-west-2
```

Want `MatchingEventTypes` to include at least `BOUNCE`, `COMPLAINT` and
`DELIVERY`, pointed somewhere a person sees. Without this the whole DMARC
rejection scenario above is invisible: SES knows, and nobody is told.

**4. The account is out of the sandbox in this region.** Sandbox status is
per-region, so being out of it elsewhere does not count.

```bash
aws sesv2 get-account --region eu-west-2   # ProductionAccessEnabled: true
```

**5. Reputation monitoring with auto-pause** on the configuration set, which
`key-management.md:322` already claims as a compensating control for the
long-lived IAM key.

---

## 4. The IAM policy for the production sender

A separate IAM user from staging's, so a staging key leak cannot send as
production. Nothing but SES, nothing but sending.

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Sid": "SendTransactionalMailAsKharisOnly",
      "Effect": "Allow",
      "Action": "ses:SendEmail",
      "Resource": [
        "arn:aws:ses:eu-west-2:<ACCOUNT_ID>:identity/kharis.org",
        "arn:aws:ses:eu-west-2:<ACCOUNT_ID>:configuration-set/kairos-transactional"
      ],
      "Condition": {
        "StringEquals": {
          "ses:FromAddress": "noreply@kharis.org"
        }
      }
    }
  ]
}
```

**Both ARNs are required, and this is the trap.** A policy naming only the
identity is the obvious least-privilege answer and it returns
`AccessDeniedException` on every send, because the request explicitly names a
configuration set (§1, point 2) and SES authorises the configuration-set
resource as well. The symptom is a total outage of all email that looks like a
credentials problem, and it will not reproduce in the IAM Policy Simulator.

**The `ses:FromAddress` condition is optional hardening with a cost.** It
means a leaked Worker secret cannot be used to send as `pastor@kharis.org`,
which is the realistic harm named in `key-management.md:367`. The cost is that
changing `EMAIL_FROM` without changing the policy breaks all mail. Keep the
two together, or drop the condition.

---

## 5. `EMAIL_FROM`, and the one thing it must not be

`mailer.ts:45` defaults to `"Kharis Church" <noreply@kharis.org>`.

The plan's requirement is that this be **a monitored mailbox**: bounces and
member replies have to reach a person, because `noreply@` pointing nowhere is
how a member's "I can't sign in" email disappears.

`noreply@kharis.org` does not appear to be one. Querying the church's
Microsoft 365 directory returns it as a `Person/ImplicitContact` with a null
`userPrincipalName`: that is, an address Outlook has only ever seen in
message traffic, not a provisioned mailbox. That is strong evidence rather
than proof; confirm in the Microsoft 365 admin centre, and if it is not a
mailbox, make it one or a shared mailbox and give somebody the job of reading
it.

### Open question: should Kairos send from the apex at all?

`kharis.org` is the church's live staff mail domain on Microsoft 365. Sending
app mail from the same domain pools the two reputations: a bad run of Kairos
notifications across 23 branches can degrade delivery of the church's ordinary
staff email, and there is no way to separate them after the fact.

Sending from a subdomain such as `kairos.kharis.org` isolates that, at the
cost of a second SES identity, a second set of DKIM CNAMEs, and members seeing
a slightly longer address. This is not decided. It is cheaper to decide before
launch than after, because changing the sending domain once members have
allow-listed the old one costs deliverability.

---

## 6. Proving it, which is not the same as configuring it

A 200 from SES means SES accepted the message. It says nothing about arrival.
Given `p=reject`, the two are genuinely different outcomes here.

1. **Send to an external address on another provider**, Gmail or Outlook.com,
   not an address on `kharis.org`, which would never test alignment.
2. **Read the raw headers** and require all three:
   ```
   Authentication-Results: ... spf=... dkim=pass header.d=kharis.org ... dmarc=pass
   ```
   `header.d=kharis.org` is the one that matters. `header.d=amazonses.com` with
   `dmarc=fail` is the §2 failure, and it will be rejected elsewhere even if
   this one message arrives.
3. **Confirm the delivery event fired** against `kairos-transactional`, which
   proves the event destination in §3 step 3 is wired, not just present.
4. **Send to the bounce simulator**, `bounce@simulator.amazonses.com`, and
   confirm the bounce is recorded in the same place.
5. **Grep Workers Logs for `email.not_sent.no_credentials`** and require zero
   hits (§1).

Steps 1, 2 and 5 are the ones that would have caught every problem in this
document.
