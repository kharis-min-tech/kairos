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

No subdomain publishes a DMARC record of its own, and the apex policy carries
no `sp=`, so every subdomain inherits `p=reject`. That includes
`ikharis.kharis.org`, the sending domain chosen in §5: moving off the apex
isolates reputation, it does not soften the policy.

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
are published on the sending domain, signs with that domain in `d=`, which
aligns, and DMARC passes. Without it SES still signs, but with
`d=amazonses.com`, which does not align. DKIM passes, DMARC fails, and
`p=reject` does the rest.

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
aws sesv2 get-email-identity --email-identity ikharis.kharis.org --region eu-west-2
```

Want `VerifiedForSendingStatus: true` and `DkimAttributes.Status: SUCCESS`
with `SigningAttributesOrigin: AWS_SES` (Easy DKIM). Anything else and §2
applies in full. This is a **new identity**, decided in §5: whatever was
verified on the apex for staging does not carry over.

**Done on 28/12/2026.** The identity is verified, with `kairos-transactional`
assigned as its default configuration set, so a send that forgets to name the
set still produces bounce and complaint events instead of vanishing.

**Expect only one of the three DKIM keys to resolve, and do not treat that as
a fault.** You publish three CNAMEs; the keys themselves live at
`<token>.dkim.amazonses.com`, which is AWS's zone, not yours. Checked against
the authoritative nameservers for `dkim.amazonses.com` on the day, one token
carried a 394-byte RSA key and the other two returned NOERROR with no answer.
That is the design: the three pointers exist so AWS can rotate signing keys
without asking you to touch DNS again, and it populates a target when it
starts using that selector. A missing target is not a missing key, and the
thing to check is never the count. It is whether a real message is signed,
which is §6.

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
        "arn:aws:ses:eu-west-2:<ACCOUNT_ID>:identity/ikharis.kharis.org",
        "arn:aws:ses:eu-west-2:<ACCOUNT_ID>:configuration-set/kairos-transactional"
      ],
      "Condition": {
        "StringEquals": {
          "ses:FromAddress": "noreply@ikharis.kharis.org"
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

### Do not create this user from the SES console

Learned the hard way on 28/12/2026. SES offers **Create IAM credentials** from
its own pages, and it is the obvious path. It does not create a standalone
user: it adds the new user to a shared IAM group called
`AWSSESSendingGroupDoNotRename` and grants sending through an **inline group
policy** named `AmazonSesSendingAccess`.

Editing the policy on that user therefore edits it for **every other user in
the group**, which in this account includes the senders behind the
`kharis-app` and `kharis-website` configuration sets. Applying the scoped
policy above to the group stopped all of them sending, and the explicit Deny
made it absolute, because a Deny cannot be overridden by any Allow anywhere.

Two things make this worse than an ordinary misconfiguration:

- The group's name warns you off **renaming** it and says nothing about the
  thing that actually causes harm, which is editing shared policy through a
  path that looks per-user.
- The policy is **inline**, so it has no version history and no Versions tab.
  There is no one-click rollback. The exact original is recoverable only from
  the CloudTrail `PutGroupPolicy` event that first wrote it, whose
  `requestParameters.policyDocument` holds it verbatim.

**So: create the IAM user in IAM, not in SES.** Add no groups, and attach the
policy above to that user alone. If the SES path has already been taken,
restore the group policy to what SES wrote, remove the user from the group,
and only then attach the scoped policy to the user. Leaving the user in the
group re-grants it `Resource: "*"`, which defeats the resource boundary that
is the entire reason for §5's subdomain decision.

---

## 5. `EMAIL_FROM`: the decisions taken on 25/12/2026

> **The app moved to the same name.** On the ruling that nothing in
> production should carry the old product name, the web app, the API routes
> and the documentation site moved to `ikharis.kharis.org` and
> `docs.ikharis.kharis.org` on the same day. So the From domain and the link
> domain in every email now match, which they would not have done had only
> the mail moved: a message arriving from one domain carrying links to another
> is the shape of a phishing email, and is what members are told to look for.

### Production sends from a subdomain, `ikharis.kharis.org`

`EMAIL_FROM` becomes `"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>`, and the
SES identity to verify is `ikharis.kharis.org`, not the apex.

The reason is that `kharis.org` is already a shared sending domain. Its SPF
record includes Microsoft 365 for staff mail and BoldDesk for the helpdesk,
and a Brevo verification TXT is published alongside them. Adding Kairos makes
four senders pooling one reputation, in both directions: a bad marketing blast
degrades Kairos password resets, and 23 branches of Kairos notifications
degrade the church's ordinary staff email. Nothing separates them after the
fact.

The subdomain costs a second SES identity and a second set of three DKIM
CNAMEs, published on `ikharis.kharis.org`. It was decided before launch
deliberately: changing a sending domain after members have allow-listed the
old one costs deliverability.

**A custom MAIL FROM domain was considered and not taken.** It would have made
SPF align as well as DKIM, which is belt and braces under `p=reject`, at the
cost of a third set of DNS records. So §2 still holds in full: **DKIM
alignment is the only path to a DMARC pass**, now on `ikharis.kharis.org`
rather than the apex. Verify it there.

#### The apex is verified, and the subdomain identity is still wanted

Re-opened and re-decided on 28/12/2026, once `kharis.org` had been verified as
an SES identity. Recorded here because the question will come back: the apex
identity does cover the subdomain, so this looks like duplicated work.

**What the apex alone would give.** An SES domain identity covers that domain
and every subdomain, so a verified `kharis.org` authorises sending as
`noreply@ikharis.kharis.org` with no second identity. SES signs subdomain mail
with the parent identity's DKIM key, giving `d=kharis.org`. The DMARC record
carries no `adkim=` tag, so alignment is relaxed by default, and relaxed DKIM
alignment passes whenever the signing domain and the `From:` domain share an
organizational domain. These do. **So the apex alone would deliver**, and that
is not the reason to add the subdomain.

**The reason is the IAM resource boundary.** The policy in §4 names an identity
ARN, and `identity/kharis.org` authorises sending from any address on the whole
domain. A leaked production key could then send as `pastor@kharis.org` or
`finance@kharis.org`, and the only thing standing in the way is the
`ses:FromAddress` condition. A condition is one policy edit or one careless
copy away from gone; a resource boundary is not. Scoped to
`identity/ikharis.kharis.org`, the worst a leaked key can do is send as a
subdomain nobody trusts for anything else. For an organisation holding
safeguarding records, a key that can impersonate the senior pastor by email is
a materially worse incident than one that cannot.

**The one real argument for the apex, and why it does not apply here.** A
brand-new subdomain has no sending reputation. It starts cold, and a cold
domain sending to 23 branches at once can be throttled or filtered, where the
apex has history. That is the serious case against, and it is answered by a
decision taken for unrelated reasons: **the rollout is the warm-up.** Reading
is the pilot and branches open one at a time, which is the gradual volume ramp
a deliberate domain-warming plan would have had to engineer. Do not collapse
that phasing into a single launch without revisiting this paragraph.

**The reputation argument also got stronger.** The apex carries five senders,
not the four counted in §2: Microsoft 365, BoldDesk, Brevo, and SendGrid,
whose selectors are published at `s1._domainkey.kharis.org` and
`s2._domainkey.kharis.org`, plus Kairos. The SES account is shared too: it
holds `kharis-app` and `kharis-website` configuration sets alongside
`kairos-transactional` and `kairos-staging`. Kairos will be the highest-volume
automated sender of the five once 23 branches are live, and mailbox providers
score reputation partly at the DKIM `d=` domain, which is the same domain the
church's staff mail aligns to.

### `noreply@` stays unmonitored, and that is correct

An earlier draft of this document, following the launch plan, said the From
address had to be a monitored mailbox because "bounces and member replies have
to reach a person". **The bounce half of that is wrong for SES**, and it is
worth writing down so nobody reinstates it.

SES does not return bounces to the `From:` address. A bounce is delivered to
the configuration set's event destination, which is the thing §3 step 3 exists
to confirm. A mailbox behind `noreply@` would receive no bounces at all, so
provisioning one as a bounce sink achieves nothing.

That leaves replies. Members do reply to `noreply@` addresses, whatever the
label says. The useful observation is that **an address that does not exist is
better than one nobody reads**: a reply to a non-existent mailbox produces an
immediate non-delivery report, which at least tells the member their message
went nowhere, where an unread mailbox produces silence. So `noreply@` is left
unprovisioned on purpose.

### So every email now carries a support contact

That left one real gap. A member who could not sign in had nowhere to go: no
email the system sent carried a contact, the closest any of them came was "If
you didn't request this, ignore this email", and the only address on screen
was the `noreply@` that bounces.

Every email now ends with `tech@kharis.org` and a line saying the From address
cannot take a reply. It is appended in `sendEmail` rather than in each of the
fifteen templates, so a sixteenth cannot be added without it, and notification
emails come through the same function and are covered too.

**This is not the data protection contact.** `dataprotection@kharis.org` is
published in the privacy notice and the other three policies, and is a
different route for a different purpose. `mailer.test.ts` asserts the two
never appear in the same footer, so a subject access request cannot be routed
into the support queue by a later edit.

## 6. Proving it, which is not the same as configuring it

A 200 from SES means SES accepted the message. It says nothing about arrival.
Given `p=reject`, the two are genuinely different outcomes here.

1. **Send to an external address on another provider**, Gmail or Outlook.com,
   not an address on `kharis.org`, which would never test alignment.
2. **Read the raw headers** and require all three:
   ```
   Authentication-Results: ... spf=... dkim=pass header.d=ikharis.kharis.org ... dmarc=pass
   ```
   `header.d=ikharis.kharis.org` is the one that matters. `header.d=amazonses.com` with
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
