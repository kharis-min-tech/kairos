# Production go-live runbook

One ordered list. Work top to bottom and nothing can break in the wrong order.

Each stage says who does it and what it blocks. A stage marked **you** needs a
console, a DNS record or a terminal with credentials, so it cannot be automated
from a session. A stage marked **dev** is code or a script.

Production is `ikharis.kharis.org`. Staging stays on `staging.kairos.kharis.org`
and is not touched by anything here.

**Nothing below changes production until stage 8.** Stages 1 to 7 prepare an
environment that is not yet serving members, so a mistake in them is recoverable
without an outage.

Status as at 28/12/2026: parts 0, 1 and 2 of the plan are merged to `staging`.
**Stage 1 is complete.** Both new hostnames are live. `ikharis.kharis.org`
serves the current production build, whose API is not yet routed to the new
host, and `docs.ikharis.kharis.org` serves the documentation site. The next
action is stage 2.

---

## Stage 1: the two new hostnames (you). Done 28/12/2026

Blocks stages 2, 3 and 8. About 20 minutes, plus DNS propagation.

- [x] Add `ikharis.kharis.org` as a custom domain on the `kairos` Pages project.
      Active and serving as at 28/12/2026
- [x] Add `docs.ikharis.kharis.org` as a custom domain on the
      `kairos-user-documentation` Pages project. Active and serving as at
      28/12/2026

If a hostname sticks at **Verifying** with a **Complete DNS setup** action, a
proxied record for it already exists in the zone and Pages will not overwrite
it. The symptom is an HTTP 522: Cloudflare terminates TLS but has no origin
behind it. Click Complete DNS setup, and if it refuses, delete the existing
record in the DNS tab first. The record it wants is a proxied CNAME to the
project's `pages.dev` hostname.

**The three redirects are not in this stage.** They were, and that was wrong.
See stage 8.

---

## Stage 2: AWS SES (you). Done 29/12/2026

Blocks stage 4 (it produces the IAM keys) and stage 8. About 1 hour, plus DKIM
propagation.

Full detail, including the exact `aws sesv2` commands and the IAM policy JSON,
is in [security/email-deliverability.md](security/email-deliverability.md) §3.
The short version:

- [x] Verify `ikharis.kharis.org` as a sending identity in `eu-west-2`, with
      Easy DKIM. Verified 28/12/2026, with `kairos-transactional` as its
      default configuration set
- [x] Publish the three DKIM CNAMEs on `ikharis.kharis.org`. All three are
      published and DNS-only. Only one of the three keys resolves at
      `dkim.amazonses.com`, which is AWS's zone and AWS's business, not a
      fault. See §3 of the deliverability doc
- [x] **Prove it with a real message**, which is not the same as configuring
      it. §6 of the deliverability doc. Sent from the SES console on
      28/12/2026 and delivered. Under `p=reject` an unaligned message would
      have been refused, so arrival at an external provider is itself the
      alignment evidence
- [x] Confirm the **delivery event fired against `kairos-transactional`**,
      which proves the event destination is wired rather than merely present.
      §6 step 3
- [x] Confirm the `kairos-transactional` configuration set exists in `eu-west-2`
      and has an event destination for bounces, complaints and deliveries.
      Confirmed 28/12/2026. The account also holds `kairos-staging`,
      `kharis-app` and `kharis-website`, so it is shared with other church
      properties
- [x] Create a production IAM user, separate from staging's, with the policy
      from §4 of that document. Done 28/12/2026. **It needs both ARNs**, the
      identity and the configuration set, because the code always names the
      configuration set on a send and SES then authorises both resources. An
      identity-only policy denies every send and does not reproduce in the
      Policy Simulator.
      **Create it in IAM, not from the SES console.** The SES path adds the
      user to a shared group and grants through an inline group policy, so
      editing "its" policy edits every other sender in the account. See §4 of
      the deliverability doc, which now records how to recover from that
- [x] Confirm `eu-west-2` is out of the sandbox. Confirmed 28/12/2026

**DMARC is `p=reject` on `kharis.org`, with no `sp=`, so the subdomain inherits
it.** DKIM alignment is the only way mail passes. SPF alignment is judged on the
envelope sender, and SES uses a subdomain of `amazonses.com` for that, so adding
SES to the SPF record would not help and should not be attempted.

`noreply@ikharis.kharis.org` is deliberately not a mailbox. Bounces reach the
configuration set, not the From address, and an address that does not exist
returns an immediate non-delivery report, which beats one nobody reads. Every
email carries `tech@kharis.org` in its footer for members who need a human.

---

## Stage 3: OAuth consoles (you). Done 29/12/2026

Blocks stage 8 for the social sign-in paths only. Each missing provider returns
501 cleanly, so getting this wrong delays Google, Microsoft or Apple sign-in and
nothing else. About 20 minutes.

- [x] Add the `ikharis.kharis.org` redirect URIs in the Google, Microsoft and
      Apple consoles, per
      [../apps/api/BETTER_AUTH_SETUP.md](../apps/api/BETTER_AUTH_SETUP.md)
- [x] Leave the `kairos.kharis.org` URIs in place until the old host is retired
- [x] **Re-run the sign-in walk for Microsoft after stage 8.** Done on
      02/01/2027 on production: an administrator linked their Microsoft account
      from the profile page and signed in with it successfully. That is the
      real sign-in the probe below could not substitute for, because Microsoft
      defers redirect-URI validation until after authentication. All three
      providers are now verified against `ikharis.kharis.org`.

**Google and Apple are verified. Microsoft is not, and the difference is
real.** Each provider's client id is readable from staging's `/start`
endpoint, which is public by design: it 302s to the provider with `client_id`
in the query string. Replaying that authorize URL with the production
`redirect_uri` substituted asks the provider directly whether the URI is
registered. Every probe below was run twice, once with the production URI and
once with a deliberately unregistered one, because a check that cannot fail
proves nothing.

| Provider | Production URI | Unregistered control |
|---|---|---|
| Google | 302 to the sign-in page | 302 to `signin/oauth/error`, payload `redirect_uri_mismatch` |
| Apple | page state carries `"redirectUri":"https://ikharis.kharis.org/..."` | same title, but `"errorCode":"invalid_request"` |
| Microsoft | sign-in page | **identical sign-in page** |

**Apple looks like it does not discriminate and does.** Both responses return
200 and both are titled `Sign in to Apple Account`, so comparing status codes
or titles says they are the same. The difference is in the embedded page
state: the accepted request echoes the redirect URI back, the rejected one
carries `invalid_request` and is a tenth the size.

**Microsoft genuinely does not discriminate.** The unregistered URI is echoed
back in the page exactly as the real one is, and `prompt=none` does not force
an early answer either. Normalising both responses and diffing them leaves
only the CDN hostname, the canary and the datacentre code. Microsoft defers
redirect validation until after the member authenticates, so the first honest
test is a real sign-in, which is why it stays open until stage 8.

**Where the Google client lives**, because it took a while to find. The
project number is the numeric prefix of the client id. OAuth clients moved out
of APIs & Services into Google Auth Platform, at
`console.cloud.google.com/auth/clients`, so the old Credentials page shows
"No OAuth clients to display" on a migrated project even when one exists.
Editing one needs `clientauthconfig.clients.update`, which Owner and OAuth
Config Editor carry and the basic Editor role deliberately does not.

---

## Stage 4: Worker and Pages secrets (you). Done 29/12/2026

Needs the IAM keys from stage 2. Blocks stages 6 and 8. About 2 hours.

- [x] All nine required Worker secrets set on production, verified against the
      code by `wrangler secret list` on 29/12/2026: the two JWT secrets, the two
      AWS keys, `EMAIL_FROM`, `FRONTEND_URL`, `SELF_CHECK_IN_QR_SECRET`,
      `MFA_ENCRYPTION_KEY` and `OAUTH_SIGNING_KEY`
- [x] The three `CF_IMAGES_*` values and all three OAuth client triples set, so
      profile photos and social sign-in work from the first deploy
- [x] No `CONSENT_VERSION_*` secret set, which is correct. See below
- [x] **On the Pages project**, `NEXT_PUBLIC_API_URL` is
      `https://ikharis.kharis.org` and `NEXT_PUBLIC_MAPBOX_TOKEN` is set.
      Confirmed from the dashboard on 29/12/2026, because
      `wrangler secret list` cannot see these

Run from `apps/api` with **no `--env` flag**, which targets production:
`wrangler secret put <NAME>`.

**Required. The app does not work without these:**

| Secret | Value |
|---|---|
| `JWT_SECRET`, `JWT_REFRESH_SECRET` | New values. Never staging's |
| `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | From stage 2 |
| `EMAIL_FROM` | `"iKharis by Kharis Ministries" <noreply@ikharis.kharis.org>` |
| `FRONTEND_URL` | `https://ikharis.kharis.org` |
| `SELF_CHECK_IN_QR_SECRET` | `openssl rand -base64 48` |
| `MFA_ENCRYPTION_KEY` | `openssl rand -base64 32`. **Exactly 32 bytes** |
| `OAUTH_SIGNING_KEY` | `node apps/api/scripts/generate-oauth-key.mjs` |

`SELF_CHECK_IN_QR_SECRET` fails closed, so self check-in stops without it and
the only symptom is that no QR scan works. Without `OAUTH_SIGNING_KEY` a
throwaway key is minted per process, so tokens stop verifying across cold starts
and sign-ins fail intermittently rather than cleanly.

**`MFA_ENCRYPTION_KEY` is missing from the production plan's Part 3 list and
was nearly missed here.** It seals the TOTP secrets in `member_mfa`, it is one
of the four secrets read through `requireSecret`, and it therefore throws in a
deployed environment rather than defaulting. **It bites at stage 6, not at the
deploy**: `MFA_REQUIRED_FROM` is a date in the past, so the two administrators
have to enrol before any data loads, and without this key they cannot. That is
the gate that stops a total lockout, so it fails at the worst possible moment.

Mint it with `openssl rand -base64 32`, which is verified to decode to exactly
the 32 bytes `importSecretBoxKey` demands. A key of any other length throws.
**Rotation is not transparent**: nothing records which key sealed which row, so
changing it later makes every enrolled member re-enrol from a backup code or an
admin reset. Treat it as break-glass, never routine.

**Required only if wanted at launch:** `CF_IMAGES_ACCOUNT_ID`,
`CF_IMAGES_ACCOUNT_HASH`, `CF_IMAGES_TOKEN` for profile photos; the Google,
Microsoft and Apple client triples; `PILOT_INTEREST_NOTIFY_TO`.

**On the Pages project:** `NEXT_PUBLIC_API_URL` set to
`https://ikharis.kharis.org`, and `NEXT_PUBLIC_MAPBOX_TOKEN`.

**Set nothing for consent.** The five `CONSENT_VERSION_*` values default to
`2026-12-v5` in `apps/api/src/consent/service.ts`, which is already the version
part 0 shipped. Setting them as secrets would create a second place for them to
drift, and a drift there locks every member out of every route until they
re-accept.

**Already plain vars in `wrangler.jsonc`, nothing to do:** `AWS_REGION`,
`SES_CONFIGURATION_SET`, `MFA_REQUIRED_FROM` and all six retention periods.

**`PILOT_INTEREST_NOTIFY_TO` is not set, and does not need to be.**
`pilot-interest/service.ts` falls back to `tech@kharis.org`, which is the right
inbox, so an unset value sends nowhere unexpected. Set it only to divert the
notifications elsewhere.

**`ENABLE_CONSENT_GATE` is not a production switch.** It is read in one place,
`middleware/consent-gate.ts`, and only alongside `VITEST`, so the gate is on in
production whether or not the variable exists. Do not set it.

**Two values cannot be set yet**, because neither exists until stage 6 builds
the branches: `DEFAULT_HOME_BRANCH_ID` on the Worker, and
`NEXT_PUBLIC_MAPBOX_TOKEN` on Pages if it is still missing. See stage 6 step 6.

---

## Stage 5: restore rehearsal (you)

Blocks nothing. Run it in parallel with stages 1 to 4. Half a day.

- [ ] Restore a PlanetScale backup to a new branch and confirm the schema and a
      row count come back

[security/backup-recovery.md](security/backup-recovery.md) §5 sets out the
test, §6 is the rehearsal log it would fill in, and §7 carries it as an open
decision. The 8 hour recovery objective in that document is an estimate
presented as a commitment, and a church's safeguarding records are the
wrong place to discover that an untested restore does not work. Restore to a new
branch causes no outage, so the only cost is the time.

---

## Stage 6: rebuild the production database (dev)

Needs stage 4. Blocks stages 7 and 8. Half a day.

Every command below takes `DATABASE_URL` from the environment and prints the
target with the credentials redacted before it does anything. Set it in your
shell; do not paste it anywhere.

1. [ ] **Audit before destroying.** Production has had a reachable signup page
       for weeks. **The decision to rebuild assumed it is empty, and this step
       is what makes that true rather than assumed.**

       ```
       DATABASE_URL='…' npm run db:audit --workspace=@kairos/database
       ```

       Read-only, SELECTs only. It **exits 2** if any table holds rows no
       migration inserted, so a chained command cannot walk past a surprise
       into a rebuild. Paste its output into the PR either way. If it says
       STOP, bring it to the owner before anything is dropped
2. [ ] **Take a PlanetScale backup** and confirm it is listed, whatever the
       audit found
3. [ ] **Apply migrations 0000 to 0078**, all 79 files, with
       `npm run db:bootstrap --workspace=@kairos/database`, `--dry-run` first
4. [ ] **Reference data:** 3 regions, 23 branches with coordinates, 46
       `branch_departments` rows.

       ```
       DATABASE_URL='…' npm run db:seed-reference --workspace=@kairos/database -- --dry-run
       DATABASE_URL='…' npm run db:seed-reference --workspace=@kairos/database
       ```

       One transaction, idempotent by name, and it refuses to start unless
       0078 is applied and the day-one departments are in the catalogue. It
       prints Reading's id at the end, which is what step 6 needs
5. [x] **Two administrators** via `seed-admin.ts`. Done 31/12/2026, one at
       Chatham and one at London. Pass `ADMIN_BRANCH_NAME` explicitly: that is
       the administrator's own home branch, where they actually attend, and it
       is unrelated to `DEFAULT_HOME_BRANCH_ID`. `systemRole: 'admin'` is
       global, so a home branch limits nobody
6. [x] **Set `DEFAULT_HOME_BRANCH_ID`** to Reading's id. Done 31/12/2026

**MFA enrolment cannot happen here. It moved to stage 8.** The runbook used to
put it in this stage, on the reasoning that two enrolled administrators must
exist before any data loads. That is the right reasoning and the wrong stage:
the Worker serving production is 702 commits behind and has no MFA endpoints
at all, because 0067 only just reached the database. Nobody can enrol until
the stage 8 deploy ships the code. See stage 8 step 4c.

**`DEFAULT_HOME_BRANCH_ID` is a placeholder, not an assignment.** It is read on
one path only: a social sign-in where the provider returns a name and an email
and no branch. The member is created `mustCompleteProfile: true` and sent to
`/profile?onboarding=1` to choose their real branch
(`auth/oauth/service.ts:282`). Email signup never touches it, because that form
asks. So it needs no revisiting as branches open.

**Production now runs old code against the new schema.** That window closes at
stage 8. It is safe only because nobody has been told the site exists.

**Latitude and longitude are not optional.** The fellowship map reads branch
coordinates from the API and plots nothing without them, so a branch with null
coordinates is invisible on `/fellowships/map` and cannot be anyone's nearest
branch.

**`DEFAULT_HOME_BRANCH_ID` is optional in the code and should still be set.**
Without it, a social sign-in that carries no branch falls through to the oldest
branch row, which in a database built by one script is whichever row the script
inserted first. The pilot is Reading, so Reading is the right answer and the
insertion order is not.

**This sequence was rehearsed before it was written down.**
`seed-production-reference.pg.test.ts` applies all 79 migrations to an
in-process Postgres and then drives the same functions `db:seed-reference`
runs, asserting 3 regions, 23 branches, 46 open departments, no null
coordinate, 17 Main and 6 Phase2, and that a second run inserts nothing. Both
failure modes were proved by breaking them first: a day-one department the
catalogue does not carry, and a branch type 0078 rejects. The first time this
runs must not be against the live church database, and now it is not.

**Where the coordinates came from** is recorded at the top of
`production-reference-data.ts`, along with the two things that look like
mistakes and are not: London and KP2 London share a building and so share a
point, and London now sits 3.2 km from Croydon rather than 11 km.

**`seed.ts` must never run against production.** It `TRUNCATE`s `roles` among
other tables, so one accidental run removes the catalogue the migrations just
built.

**The MFA gate.** `MFA_REQUIRED_FROM` is `2026-11-14`, a date in the past, and
`POST /api/members/:id/mfa-reset` itself needs an admin. Two enrolled
administrators before any real data loads is what stops a total lockout.

---

## Stage 7: Gift Aid declarations (dev). Done 31/12/2026

Needs stage 6. Blocks stage 8.

Every row on staging is real and is HMRC evidence. None may be lost.

The connection strings never leave the owner. Export reads staging, import
writes production, and only a JSON Lines file moves between them.

1. [x] Export every column, with a row count and a SHA-256.
       `db:giftaid-export`. **1002 rows, 35 columns**, taken 31/12/2026
2. [x] Remap `branch_id` by branch name to the new production ids. **Any name
       that does not resolve stops the import** rather than importing a null.
       `db:giftaid-import` reads an optional `<prefix>.branch-map.json`
3. [x] `member_id` and `captured_by_id` are nulled. They pointed at staging
       members who do not exist here, and the declarant's name and address are
       stored on the row rather than by reference, so each row stands alone
4. [x] Import, then compare every column of every row against the file. Not a
       sample. **VERIFIED: 1002 rows, 32 columns each**
5. [x] Delete from staging with `db:giftaid-purge-staging`, then delete the
       local export file. Done 31/12/2026: 1002 deleted, 0 had arrived since
       the export, staging now holds none
6. [x] Correct [security/backup-recovery.md](security/backup-recovery.md) §1,
       which said staging holds seeded data rather than production data

**What the export found.** 1002 declarations between 05/11 and 29/12/2026, 981
distinct emails and 821 distinct surnames, every one `online` and `active`.
Nothing in the codebase seeds Gift Aid rows, and that spread is not what load
test data looks like, so all 1002 are real and all 1002 moved.

**1000 of them carry no branch**, which is correct: the public form does not
ask for one. They import with `branch_id` null, which the schema allows, and
the Gift Aid admin screen reconciles them later. Only 2 carried a branch, both
`Kharis London Central`, a branch the rebuild deleted. They did not belong at
the same new branch, which is why the map keys on declaration id as well as
name: one went to London and one to Chatham.

**The first production run reported two failures and was right to be
disbelieved.** The import wrote correctly and then failed its own verification,
because the verifier compared `branch_id` against the exported staging value,
which is precisely the column the branch map exists to change. The only two
rows it moved were the only two it flagged. `branch_id` is now excluded from
the generic comparison and checked against the mapped branch instead, and
`--verify-only` re-proves an import that has already run.

**The purge deletes by the exact exported ids, never `DELETE FROM`.** A
declaration submitted after the export was taken is not in that list and
survives, so a late donor cannot be lost to a migration that never saw them.

**This is not finished, and not because of anything in the database.**
`giftaid.kharis.org` still 302s to `staging.kairos.kharis.org/gift-aid`, so
real donors are submitting to staging as you read this. That is how 1002
declarations arrived in an environment that was documented as holding none,
and purging the table did not stop it. It stops at stage 8 step 7, which
repoints the redirect at production.

Until then, expect to run export, import and purge again. **Once the redirect
has moved, delete `giftaid-export.ts`, `giftaid-import.ts` and
`giftaid-purge-staging.ts`**: they are migration tooling, and tooling that
outlives its migration rots unread until somebody runs it against the wrong
database.

**Done 31/12/2026.** The redirect moved in stage 8 step 7 and all three
scripts are deleted, along with their `db:giftaid-*` entries in
`packages/database/package.json`. The run they performed is recorded above
and in `docs/security/backup-recovery.md`; recovering the scripts themselves
is a `git log` away if a second migration ever needs them.

**The export file holds donor names, addresses and financial declarations.**
It landed in `packages/database` as an untracked file, one `git add -A` from
being committed, and is now gitignored. Delete it once the purge is done.

---

## Stage 8: deploy (dev, with your approval). Deployed 31/12/2026

Needs stages 1, 2, 4, 6 and 7. About 2 hours.

1. [ ] Merge `staging` into `main` as a PR, so the full CI gate runs against
       `main` first
2. [ ] Run `deploy-production.yml` by manual dispatch. It refuses any branch but
       `main`, then runs CI, a migrations dry run, the migrations, the Worker
       deploy and the Pages deploy hook, polling until the web build passes
3. [ ] **Approve the `production` environment when GitHub asks.** That gate is
       the last point at which this stops
4. [ ] Smoke test on the live domain before telling anyone: sign in as both
       admins, grant a role, and submit a Gift Aid declaration
4c.[x] **Confirm a password reset email arrives through SES.** Done 02/01/2027,
       and it failed the first time. Every send from the Worker was returning
       `SignatureDoesNotMatch`, so production email had never worked: stage 2
       proved the identity, DKIM and the configuration set **from the SES
       console**, which never exercises the Worker's IAM key. Fixed by
       re-setting `AWS_ACCESS_KEY_ID` and `AWS_SECRET_ACCESS_KEY`, then
       verified with a real reset to an external mailbox.

       **Two things this exposed, neither of them fixed by the key change.**
       `getSecrets` in `packages/utils/src/mailer.ts` reads both keys with no
       `.trim()`, so one pasted newline breaks every signature again at the
       next rotation. And `signup` catches the send failure and only logs it
       (`auth/service.ts`), so a member gets a success screen, no email and no
       way to verify, while forgot-password throws and is therefore the only
       flow that makes the outage visible. Console-only SES checks cannot
       catch either: the first send from the Worker is the only real proof
4a.[ ] **Both administrators enrol in MFA, both sign in, then one resets the
       other's MFA.** Moved here from stage 6, which could not run it: the
       endpoints ship with this deploy. `MFA_REQUIRED_FROM` is a date in the
       past and `POST /api/members/:id/mfa-reset` itself needs an admin, so one
       enrolled administrator plus one lost phone locks out the whole church.
       The reset is what proves the escape hatch before it is needed. **Do this
       before telling anyone the site is live**
4b.[ ] **Walk a real sign-in through Microsoft.** Stage 3 verified Google's
       and Apple's redirect URIs from outside and could not verify Microsoft's,
       because Microsoft returns its ordinary sign-in page for an unregistered
       URI and rejects it only after the member authenticates. This is the
       first point at which that can be proved. A failure here is a console
       fix, not a redeploy. Walk Google and Apple too while you are there, but
       those two are expected to pass

Then end to end as a real member rather than as an admin: sign up at Reading,
receive the verification email, verify, complete the profile, accept the consent
documents, and appear in the directory as name, photo and branch only. Then as
an admin: approve them, grant a branch role, and confirm the grant notification
**does not name who granted it**.

### Only now, the three redirects

**Not before this point.** Every one of them sends a member to the new host,
and the new host cannot serve an API call until the step 2 deploy above.

5. [x] Confirm `https://ikharis.kharis.org/api/public/branches` returns 200.
       Done 31/12/2026, 23 branches. It
       returns 404 until the deploy, because the Worker route for the new host
       ships in `apps/api/wrangler.jsonc` and only reaches production when
       `wrangler deploy` runs from `main`
6. [x] Redirect `kairos.kharis.org` to `ikharis.kharis.org`, and
       `docs.kairos.kharis.org` to `docs.ikharis.kharis.org`, **excluding
       `/.well-known/*`**. Done 31/12/2026
7. [x] Repoint the `giftaid.kharis.org` redirect rule at
       `https://ikharis.kharis.org/gift-aid`. Done 31/12/2026, and done first,
       out of order, because it was still sending real donors to staging

**Use 308, not 301.** This runbook said 301 and that was the weaker answer.
Redirect Rules run before Workers, so the rule catches `kairos.kharis.org/api/*`
as well as the site. A 301 or 302 lets a client turn a POST into a GET and drop
the body; 308 preserves the method. Nothing should still be calling the old API
host, but a sign-in that silently becomes a GET is not a failure anyone would
diagnose quickly.

**Turn "preserve query string" off.** The dynamic expression is
`concat("https://ikharis.kharis.org", http.request.uri)`, and
`http.request.uri` already carries the path and the query. With preserve on you
get `?a=1?a=1`.

**Verified 31/12/2026**, one hop each, no chains:

| From | To | |
|---|---|---|
| `kairos.kharis.org/login?next=…` | `ikharis.kharis.org/login?next=…` | query kept once |
| `kairos.kharis.org/api/public/branches` | follows through, 23 branches | 308 survives the API |
| `docs.kairos.kharis.org/start-here/…` | `docs.ikharis.kharis.org/start-here/…` | 200 |
| `giftaid.kharis.org` | `ikharis.kharis.org/gift-aid` | 200 |

`/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`
both return 200 `application/json` on **both** hosts, so the exclusion works
and universal links keep verifying.

**Cloudflare Access blocked the new host, and the deploy was not at fault.**
Every path on `ikharis.kharis.org` 302'd to `kharischurch.cloudflareaccess.com`,
including `/login` and the API, while `docs.ikharis.kharis.org` and
`kairos.kharis.org` were untouched. The Stage 1 check had returned 200 on the
root, so the application was added or widened in between. Check for a wildcard
Access app on `*.kharis.org` before adding a hostname, because a new one can
pick it up on its own. Removing it took a few minutes to propagate: the first
check afterwards still 404'd.

**Why the redirects wait.** A Pages custom domain and a Worker route are
separate things. Adding the hostname to the Pages project makes the website
answer on it, and that is all it does. Until the Worker has a route for the new
host, `/api/*` falls through to the Pages app, which returns its own 404 page
with an HTML body. So the site renders, looks fine, and then every single API
call fails: no sign-in, no data, and an error no member can describe to you.
Redirecting before the deploy is the one way to put that in front of everybody
at once.

**Why `/.well-known/*` is excluded.** Apple does not follow redirects when it
fetches `/.well-known/apple-app-site-association`. A blanket 301 on a claimed
host returns a redirect instead of the file, and the universal links for the iOS
app stop verifying. The failure is silent: links open the website instead of the
app, and nothing logs an error. Android re-checks `assetlinks.json` on install,
so the same rule protects app links too.

**The Gift Aid QR codes need no new artwork.** The printed code points at
`giftaid.kharis.org` and only the rule's target moves, which is what the
indirection in `requirements/gift-aid.md` was for. Note where that rule points
today: `giftaid.kharis.org` currently 302s to
`staging.kairos.kharis.org/gift-aid`, because production has never had the Gift
Aid feature. Any code already in circulation is pointing at staging, so this is
a correction as well as a move, and it should not be left until after the print
run.

---

## Stage 9: iOS and Android (dev and you)

Needs stage 8, because the store listings must point at the live privacy notice.
Half a day of work. One to three days for Apple review, up to seven for a first
Play review, and either can reject and restart the clock.

- [x] Fill `submit.production.ios` with `ascAppId` and `.android` with the
      service account. Both are `{}` today. **Done 31/12/2026** in PR #166:
      `ascAppId` 6822593007, Android `track: internal`,
      `releaseStatus: completed`
- [x] `eas build --profile production --platform all`, then
      `eas submit --profile production`. **Done 31/12/2026.** iOS 1.0.0 (64)
      and Android 1.0.0 (9), both built from the `production` profile against
      `https://ikharis.kharis.org`, signing certificates valid to 14/10/2027.
      Android is live on the Play **internal testing** track. The iOS binary
      is uploaded to App Store Connect and processing; it appears in
      TestFlight when Apple finishes, which is usually 5 to 10 minutes.
      Neither upload starts a store review, and neither makes the app
      publicly downloadable: everything below does that
- [ ] Listings, with the privacy policy URL pointing at
      `https://ikharis.kharis.org/legal/privacy`
- [ ] **A permanent App Review account.** Apple re-reviews every update, so
      deleting it rejects the next release. Put it in Reading and **give it no
      grants of any kind**, which is load-bearing rather than tidiness:
      `mfaIsRequiredFor` delegates to `isPrivileged`, which is
      `grants.length > 0`, so an ordinary member with no grants is never asked
      for a second factor. One grant, including lead or deputy of a branch's
      **Admin** department, which confers Branch Data Admin with no role row,
      flips that and meets the reviewer with an enrolment prompt. A reviewer
      stuck at an enrolment prompt is an automatic rejection. **Do not enrol
      this account in MFA.**
- [ ] **The review account needs a password, not only social sign-in.** An
      account created through Google or Microsoft is written with
      `passwordHash: ''` (`auth/oauth/service.ts`), which no password can ever
      match, and it lands `approvalStatus: 'pending'`. A reviewer cannot use
      "Sign in with Google" to a mailbox they do not control, and handing a
      store reviewer the church mailbox password is not an option. Fix both:
      request a password reset for the account's address, set a password from
      the link, and approve the signup. `forgotPassword` does not gate on
      whether a password already exists, so this works on a social-only
      account
- [ ] Play Data Safety and Apple App Privacy labels, matching the privacy
      notice. This app collects names, addresses, email, phone, photographs,
      children's health records and safeguarding notes. Mismatches here are the
      most common first-submission rejection
- [ ] Age rating questionnaires, answered rather than defaulted. The app holds
      children's records and guardian links
- [ ] Phased rollout: Play staged rollout starting small. **Apple has no
      equivalent on a first release.** Its phased release governs automatic
      updates to people who already hold the app, so at 1.0 there is nobody for
      it to phase and the setting does nothing. Choose **"Manually release this
      version"** instead, which is the only real control over when 1.0 appears:
      approval often lands overnight UK time, and 23 branches should not find
      the app before anyone has announced it. Phased release starts earning its
      keep at 1.0.1

The web app can be live and in use before the apps clear review. Reading can
start on web while Apple and Google are still reading.

---

## Running in parallel, blocking nothing until go-live

- [ ] **Legal sign-off on the redrafted terms.** The draft banners are already
      off. If legal later wants the liability cap put back, that is a material
      change and therefore a church-wide re-accept, not an edit, so it is worth
      asking now rather than after launch
- [ ] **Cloudflare SSL mode to Full (strict).** Half an hour, risk A3 in
      [security/accepted-risks.md](security/accepted-risks.md)
- [ ] **Agree who reads the logs and how often.** There is no administrator
      alerting and no anomalous-login detection. Risk A2, accepted, not fixed
- [ ] **Write the maintenance-mode procedure down.** Risk A4: there is no
      scripted kill switch, so the procedure is manual and needs to exist
      before it is needed

---

## Retiring `kairos.kharis.org`

**Not at launch. One release after the first store release.** A build already on
a tester's phone has its deep-link hosts and its API base baked in at build time,
so pulling the old host strands every installed build until its owner updates.

When that release has shipped, remove the host from `DEEP_LINK_HOSTS` in
`apps/mobile/app.config.ts`, remove its route from `apps/api/wrangler.jsonc`,
and remove its redirect URIs from the three OAuth consoles.

Three `kairos` identifiers never move, and `packages/types/src/brand-invariants.test.ts`
pins all three with the reason:

| Stays | Because |
|---|---|
| `com.kharis.kairos` | A new bundle id publishes a different app and abandons App Store Connect `6822593007` |
| `kairos-api`, `kairos-transactional` | Renaming a Worker or an SES configuration set creates a new empty one and strands the live one |
| `kairos-mobile`, the `kairos` URL scheme | Pinned, and neither is member-visible |

---

## Rollback

Written before it is needed.

- **The Worker** rolls back with `wrangler rollback`
- **Pages** rolls back to a previous deployment from the console
- **The database does not roll back.** A PlanetScale restore to a new branch is
  the only path, which is exactly why stage 5 goes first
