# Security and data protection

Written for the pre-release cyber-security review, 2026-11-08. Ten documents
covering the questions that are about the **organisation** rather than the
software, which is why code fixes alone could not close them.

Every factual claim in these documents was checked against the code at the time
of writing, and each file says where it could not be checked — a Cloudflare or
PlanetScale dashboard setting, or a commitment only the church can make.

| | |
|---|---|
| [Key management](key-management.md) | Every secret the system uses, where it lives, who can change it, how it rotates, and what to do when one leaks — including the two rotations that invalidate things. |
| [Data retention](data-retention.md) | A schedule per data type with its legal basis, and an honest account of the gap between the periods the privacy notice publishes and the almost total absence of enforcement. |
| [Incident response](incident-response.md) | Detection, severity, containment and recovery, with a concrete UK GDPR Article 33 decision procedure for the 72-hour clock and a tabletop exercise built around children's safeguarding records. |
| [Backup and recovery](backup-recovery.md) | What PlanetScale provides, what still needs confirming in the console, and the restore procedure — including why `db:bootstrap` cannot simply be re-run after a restore. |
| [Secure SDLC](secure-sdlc.md) | The lifecycle as it actually operates — branch protection, the four-command gate, the agent workflow — plus a threat model using the vulnerability classes a real review found here as worked examples. |
| [Regulatory mapping](regulatory-mapping.md) | UK GDPR obligation by obligation, mapped to where it is met, partly met, or not met. Confirms PCI DSS is out of scope and says why. |
| [WAF rate limiting](waf-rate-limiting.md) | The rate-limiting rules to create by hand in the Cloudflare dashboard, derived from the actual route surface. Edge rules rather than in-Worker counters, because the Worker binds Hyperdrive and nothing else — there is nowhere to keep a counter. |
| [Accepted risks](accepted-risks.md) | The register of gaps the controller has looked at and decided not to close yet, each with its owner, date, reasoning in their own words, compensating controls and reopening trigger. Opened 19 November 2026, because a gap nobody has decided about and a gap somebody has accepted read identically six months later. |

## The two statutory records

These are the documents the pilot genuinely cannot start without, because
processing that begins without them is non-compliant from day one and cannot be
fixed retrospectively. **Both are drafts and neither is signed.**

| | |
|---|---|
| [DPIA](dpia.md) | The Article 35 assessment, mandatory here because the pilot processes children's health data. Describes the processing, scores nine risks against defects that actually existed in this codebase, and leaves sign-off, residual-risk acceptance and the DPO question open. |
| [ROPA](ropa.md) | The Article 30 record: six processing activities with their lawful bases, recipients, processors, transfers, retention and security measures. The processor list is deliberately accurate rather than matching the privacy notice. |

## How to read these

**Three statuses, used consistently.** "Met" means implemented and verified.
"Partly met" means something real exists with a named gap. "Not met" means it
does not exist — said plainly, because a document that hedges is one nobody
acts on.

**`> **DECISION NEEDED:**` marks a commitment only the church can make** — a
retention period, a recovery objective, a named role. Each one carries a
recommended value and the trade-off, but **the recommendation is not a
decision**, and none of them should be cited as settled policy until someone
with the authority to decide has done so.

There were **45 such markers** when these documents were drafted on 8 November
2026, covering 43 distinct decisions — two appeared in more than one file
because they were a prerequisite for both.

**As of 14 November 2026 there are 36 open.** That figure is measured, not
derived from the original 45, and the two numbers deliberately are not
reconciled: markers have both closed and been added since drafting, and an
arithmetic chain across a fortnight of edits would be wrong within a week.
Count them the same way at any time with:

```sh
grep -rn "DECISION NEEDED" docs/security/*.md | grep -v "~~"
```

(Three lines that match are not markers: this file's description of the
convention, the reproduction command just above, and `data-retention.md`'s
"collected in one place" cross-reference. The command counts itself.)

Closures are **struck through in place rather than deleted**, because the order
things were decided in is itself audit evidence. Each document collects its own
at the end.

Note that a closed *question* is not always a struck-through *marker*. Several
of the things settled on 12 November 2026 — the PlanetScale export, Cloudflare
Images, Cloudflare Pro, the absence of alerting — were open checkboxes or
unstated assumptions rather than numbered markers, so closing them is recorded
in the relevant document without moving this count.

**Nor is a settled question always a solved one.** A decision to accept a risk
closes the question without closing the gap, and those are now collected in
[`accepted-risks.md`](accepted-risks.md): nine of them, six recorded there in
full and three cross-referenced to the documents that already held them. Read
that register alongside this index, because several documents here describe a
gap in the present tense that has since been decided about, and the decision is
the part a reviewer needs.

**Eight have since closed with real answers**, and the documents record them
rather than still asking:

- **Backup posture is confirmed and the RPO is decided at 1 hour**, on
  12 November 2026. PlanetScale Postgres archives the WAL continuously, so the
  achievable recovery point is about 5 minutes; 1 hour is adopted as the
  commitment, with the margin as headroom. A 30-day backup schedule was added
  alongside the mandatory 12-hourly one, which also extends the PITR window
  from 2 days to 30. Backups and WAL stay in `eu-west-2` and are encrypted at
  rest by platform default. `backup-recovery.md` §2.
- **No backup is exported out of PlanetScale, and that risk is accepted**
  rather than open, with the reasoning and the review triggers recorded in
  `backup-recovery.md` §2. The gap is real — a backup inside the vendor you are
  resilient against does not survive that vendor — but the exposure is loss of
  *access*, not loss of data, and the automated mitigation would have created a
  second complete copy of children's records in another system.
- **No DPO is designated** (12/12/2026). The approved privacy statement §2 is
  correct as published, and the documents that named an individual have been
  corrected to match it. Article 13(1)(b) asks for a DPO's contact details only
  where one is designated, so that finding closes. The Article 33
  breach-notification call, which had been assigned to the DPO, now sits with
  the **Data Protection Team** (14/12/2026, `incident-response.md` §1). What is
  still open there is only how a weekend report reaches the team, not who
  decides.
- The **controller is Kharis Ministries**, ICO registration **ZB659958**,
  renewing **12 February 2027**. "Kharis Church" is the operating name — one
  body, two names, so there is no Article 26 or 28 question between them. The
  privacy notice has been corrected to match — merged as #76 and deployed to
  staging on 8 November 2026. Other statements in that notice are still wrong
  and are tracked separately.
- **All four processor DPAs are held**, retrieved 8 November 2026, with versions
  recorded in `ropa.md` §3. That closes Article 28 *evidence* and nothing else.
- **Logpush is confirmed not enabled**, so Axiom is not a processor and the
  breach-investigation window is days rather than thirty.
- The `drizzle-kit migrate` path in `entrypoint.sh` is **latent, not live** —
  though it is now known to be unsafe if ever used, because of the journal
  defect in `backup-recovery.md` §3.

Two of those answers raised sharper questions than they settled — the evidence
window, and PlanetScale's sub-processor list — so they appear in the lists
rather than disappearing from them.

**PlanetScale's sub-processor list was retrieved on 8 November 2026**, closing
the last gap in the Article 28 evidence set. It raised two things of its own,
both recorded in `ropa.md` §3 and §4: the objection window in DPA clause 4.3 is
**five calendar days**, not thirty, so the right to object expires unexercised
unless somebody is subscribed to PlanetScale's Trust Center; and PlanetScale's
own sub-processors are **almost entirely US entities**, which does not move the
member records out of London but does mean the processor holding all 55 tables
has US-based monitoring suppliers. That is now the most significant open
transfer question, ahead of Cloudflare Images.

**What has since shipped.** This section opened as a four-item backlog. Three
of the four are done and the fourth is a people task, so **no item on it is a
code change any more.** The record is kept rather than quietly edited, because
the order things were fixed in is itself audit evidence.

1. **Get the DPIA consulted on and signed** (`dpia.md` §2 and §6) — **still
   open, and now the only genuine pilot gate in this document set.** It is
   drafted and the controller is settled, so what remains is people work:
   **Article 35(2) advice from the DPO is mandatory**, because one is
   designated, and Article 35(9) consultation with parents and guardians has not
   happened. Adopting the ROPA follows the same signature.
2. ~~**Make the JWT signing secrets fail closed**~~ (`key-management.md` §1) —
   **done 8 November 2026.** All three fail-open secrets, including
   `SELF_CHECK_IN_QR_SECRET`, now resolve through `lib/secret-env.ts` and throw
   rather than fall back to a value committed to this repository. §1 of that
   document records why the fix did not take the shape it first recommended.
3. ~~**Add `member_exported` and `member_updated` audit actions**~~
   (`incident-response.md` §2) — **done 8 November 2026**, and it turned out to
   be four actions across **three** export paths, not one. `member_exported`
   (the directory), `submissions_exported` (form submissions) and
   `donor_register_exported` (the Gift Aid register — the path the checklist
   asks about by name, and the last one still writing nothing), plus
   `member_updated` for every edit to a member record. Migration 0064 widened
   `audit_log_action_check`, without which all four inserts would have failed
   silently. None of them records field values, member ids or donor details, so
   the audit log does not become a second copy of the data it describes.
   `member_viewed` was considered and rejected — a row per read is an access
   log, not an audit log.
4. ~~**Merge and deploy the remediation PRs**~~ — **done 8 November 2026.**
   #71 (`fix/security-blockers-round-1`), #72 (`fix/guardian-attachment`), #73
   (`feat/guardian-confirm-link`, carrying migration 0063), #74
   (`ci/security-gates`), #75 (`docs/security-policies`) and #76
   (`fix/privacy-controller-identity`) are all merged to `staging` and deployed.
   **Production is still behind `staging`**, so the fixes are one gate from the
   pilot, not zero.


## Related

`../auth-and-permissions.md` is the reference for the capability model these
documents assume. `../database-architecture.md` is the hosting decision record.
`../observability.md` covers the logging that incident response depends on.
`DESIGN.md` and `AGENTS.md` at the repository root hold the conventions that
`secure-sdlc.md` treats as controls.
