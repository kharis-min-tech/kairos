# Engineering docs

Reference material for people working **on** Kairos. It lives here, in the
repo, rather than on `docs.ikharis.kharis.org` — that site is written for church
staff, and architecture notes, local setup and shell commands are neither
useful nor appropriate there.

## Architecture and decisions

| | |
|---|---|
| [How we run things](church-process-decisions.md) | **Every church-process decision the system depends on**, in plain English: who sees what, how follow-ups work, where concerns go, what we keep and for how long. Written to be read by church staff, so it is the source for pilot onboarding material rather than a note to engineers. Also lists what is still undecided. |
| [Architecture overview](architecture-overview.md) | The workspace map, the request path, and where each app is deployed. |
| [Auth and permissions](auth-and-permissions.md) | The capability model, the four scope kinds, and the one matcher both clients and the API gate on. |
| [Database architecture](database-architecture.md) | 2026-06-24 ADR: the PlanetScale PS-5 → PS-80 path, pricing, and why not Neon or Aurora. |
| [Domain model](domain-model.md) | Personas, entities and lifecycle. Note §0: "Member" means someone who completed the four-week class, not anyone who attends. |
| [Observability](observability.md) | Logging shape, Sentry, and what is deliberately not instrumented yet. |
| [Self check-in](self-check-in.md) | The stateless HMAC token behind the rotating QR code. |

## Security and data protection

| | |
|---|---|
| [Security docs](security/README.md) | Eight documents written for the pre-release cyber review: key management, data retention, incident response, backup and recovery, the secure development lifecycle and threat model, the UK GDPR mapping, and the two statutory records — the Article 35 DPIA and the Article 30 ROPA. Start with the index; it lists the four things to do first. |

## Going live

| | |
|---|---|
| [Go-live runbook](go-live-runbook.md) | **The ordered list for putting production live**, in nine stages. Says who does each stage, what it blocks, and which steps cannot be done from a terminal. Nothing changes production until stage 8. Also carries the rollback and the plan for retiring `kairos.kharis.org`. |

## Working in the repo

| | |
|---|---|
| [Local setup](local-setup.md) | Getting a development environment running. |
| [Commands](commands.md) | The task runner, the migration path, and which database commands are destructive. |
| [Quick demo](quick-demo.md) | Standing up a throwaway instance to show someone. |

Start with `AGENTS.md` at the repo root for conventions, and `CLAUDE.md` for the
notes specific to Claude Code sessions.
