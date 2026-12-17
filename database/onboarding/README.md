# Branch onboarding

How leadership data for each branch is captured, checked and loaded into the Drizzle-managed `public` schema. Only **leaders** are onboarded for now (branch leadership, fellowship leaders, department leads and deputies). Ordinary members come later.

```
Branch contact fills a Google Sheet ──▶ central team exports 5 CSVs ──▶ validate ──▶ load
```

## What is in this folder

| Path | In git? | Purpose |
|------|---------|---------|
| `reference/` | yes | Master lists: regions, branch types, leadership roles, fellowship types, app access, authority roles, honorifics, **departments**. Single source of truth for the template, validator and loader. |
| `template/BuildOnboardingSheet.gs` | yes | Generated Google Apps Script that builds the branch sheet. |
| `template/BuildOnboardingSheet.template.gs` | yes | The hand-edited source of that script. |
| `example/sample-town/` | yes | A filled-in fictitious branch showing the exact file layout. |
| `branches/<branch>/` | **no (git-ignored)** | The real exported CSVs. They contain names, emails and phone numbers - back them up privately, never commit them. |
| `manifest.csv` | yes | Tracks each branch: status, received / validated / loaded dates. |

## Process for each branch

1. **Prepare the sheet** (central team, once per branch)
   - Create a Google Sheet, then *Extensions → Apps Script*, paste `template/BuildOnboardingSheet.gs`, save, reload.
   - Menu **Kairos onboarding → 1. Set up this sheet**. This creates the Instructions, Branch, People, Leadership, Fellowships and Departments tabs with dropdowns and a "Check" column per row.
   - Optionally pre-fill known fellowships and departments (from `database/legacy_data_load/groups/`) so the branch only adds names and emails.
   - Share the sheet with the branch contact.
2. **Branch fills it in.** They only need the Instructions tab. Every row should say OK in the Check column.
3. **Export**: menu **Kairos onboarding → 2. Export CSV files** saves five CSVs in a Drive folder. Download them into `branches/<branch-slug>/`.
4. **Validate**
   ```bash
   cd packages/database
   npm run onboard:validate -- --branch <branch-slug>
   ```
   Errors name the file, row and problem in plain words; send them back to the branch. Warnings (for example "no leader yet") do not block a load.
5. **Review app access** (central team). The `app_access` column in `leadership.csv` decides who gets Branch System Admin, Branch Data Admin or Safeguarding Lead. Check it before loading.
6. **Rehearse, then load**
   ```bash
   npm run onboard:load -- --branch <branch-slug> --dry-run   # runs everything, then rolls back
   npm run onboard:load -- --branch <branch-slug>
   ```
7. Update `manifest.csv`.

Loading without `--branch` processes every folder under `branches/`.

## File contract (one folder per branch)

| File | Columns |
|------|---------|
| `branch.csv` | `branch_name, region_name, branch_type, address, city, postal_code, phone, email, established_date` (exactly one row) |
| `people.csv` | `first_name, middle_name, last_name, honorific, gender, email, phone, date_of_birth` |
| `leadership.csv` | `email, leadership_role, app_access, start_date` |
| `fellowships.csv` | `fellowship_name, fellowship_type, leader_email, co_leader_email, meeting_day, meeting_time, description` |
| `departments.csv` | `department_name, lead_email, deputy_email, description` |

Rules:

- **No ids anywhere.** Rows are linked by natural keys: branch by name, person by **email**, department by name, fellowship by name within the branch.
- Every person appears **once** across all branches. A leader who serves in two branches is listed in their home branch's `people.csv`; the other branch just uses their email. The loader loads all selected branches' people before any groups, so order does not matter. When loading a single branch whose leader belongs to a branch not loaded yet, the load stops and says which one to load first.
- Dates are `YYYY-MM-DD`, times are 24-hour `HH:MM`, phone numbers keep their leading zero.
- Columns starting with `_` are ignored (use them for notes).
- Department names must exist in `reference/departments.csv`. To add a department, add it there (it is shared by all branches), regenerate the template, and re-share.

## What the loader does

Load order inside one transaction (a failure rolls everything back):

1. **Reference data**: regions, the eight authority roles (`Branch System Admin` and `Safeguarding Lead` are not created by the Drizzle migrations), departments.
2. **Branches**, then **people** (`members`) for every selected branch.
3. **`branch_leadership`** (Main Pastor / Elder) and branch-level **`member_roles`** from `app_access`.
4. **Fellowships**, then the leader's `fellowship_members` row and `Fellowship Leader` grants for leader and co-leader.
5. **`branch_departments`**, then `department_members` rows and `Department Lead` / `Department Deputy` grants.

Steps 4 and 5 reproduce what the API does when a fellowship or department is created, so loaded data behaves exactly like data entered in the app.

Loaded people are created as approved, confirmed members with `must_change_password` set and a random password nobody knows, so they can only sign in after using **Forgot password**. The loader sends no emails.

The load is **idempotent** and non-destructive: existing rows are matched by natural key, only blank fields are filled, nothing is ever deleted, and a conflicting existing leader is left alone with a warning. Running it twice changes nothing.

A non-local `DATABASE_URL` is refused unless `--allow-remote` is passed.

## Rehearsing on a clean database

`db:fresh` loads demo data (London, Manchester, ...), which would clash with real branches. For a rehearsal use an empty database:

```bash
psql -h localhost -U kairos -d postgres -c "create database kairos_onboard"
export DATABASE_URL=postgresql://kairos:kairos@localhost:5432/kairos_onboard
cd packages/database && npx drizzle-kit migrate
cd ../../database/migrations
psql "$DATABASE_URL" -f 09_row_level_security.sql -f 11_audit_trail.sql
cd ../../packages/database
npm run onboard:load -- --dry-run
```

To try the sample, copy `example/sample-town` into a temporary folder's `branches/` directory and point at it with `--dir`:

```bash
mkdir -p /tmp/onb/branches && ln -s "$PWD/../../database/onboarding/reference" /tmp/onb/reference
cp -R ../../database/onboarding/example/sample-town /tmp/onb/branches/
npm run onboard:load -- --dir /tmp/onb
```

## Rebuilding a whole new database

Because the CSVs are the source of truth, rebuilding is repeatable:

```bash
createdb ... && npx drizzle-kit migrate              # schema
psql ... -f database/migrations/09_row_level_security.sql -f database/migrations/11_audit_trail.sql -f database/migrations/12_pgaudit.sql
npm run onboard:validate                              # every branch
npm run onboard:load                                  # every branch, one transaction
```

Do not run `db:fresh` or `db:seed` for a real database: they add demo data. Create the platform admin with `npm run db:seed-admin` (see `src/seed-admin.ts`).

## Checks after a load

```sql
-- every fellowship / department with a leader has the matching grant
SELECT f.fellowship_name FROM fellowships f
WHERE f.leader_id IS NOT NULL AND NOT EXISTS (
  SELECT 1 FROM member_roles mr JOIN roles r ON r.id = mr.role_id
  WHERE r.role_name = 'Fellowship Leader' AND mr.scope_kind = 'fellowship'
    AND mr.scope_id = f.id AND mr.member_id = f.leader_id AND mr.is_active);

-- each branch has at most one current Main Pastor (enforced by an index) and at least one admin
SELECT b.branch_name FROM branches b WHERE NOT EXISTS (
  SELECT 1 FROM member_roles mr JOIN roles r ON r.id = mr.role_id
  WHERE mr.scope_kind = 'branch' AND mr.scope_id = b.id AND mr.is_active
    AND r.role_name IN ('Branch System Admin', 'Branch Data Admin'));
```

## Changing the template or lists

- Edit `reference/*.csv`, then `npm run onboard:build-template` in `packages/database` and re-share the regenerated `template/BuildOnboardingSheet.gs`.
- Changing the **columns** means editing `SHEET_COLUMNS` in `packages/database/src/onboarding/types.ts`, the validator, the loader and `BuildOnboardingSheet.template.gs`; a test fails if the template and `SHEET_COLUMNS` disagree.
- `reference/departments.csv` carries a `review_note` column flagging likely overlaps (for example Music / Choir, the media team cluster, Welcome / Host / Hospitality). Settle these with the central team **before** sheets go out, because the spelling chosen here is what every branch will pick.

## Privacy

`branches/` is git-ignored because it holds personal data. Keep the exported CSVs in a private, access-controlled location and delete the Drive folders once loaded. Tell contacts what the information is used for (the sheet's Instructions tab says so).
