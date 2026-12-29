# Branch onboarding

How leadership data for each branch is captured, checked and loaded into the Drizzle-managed `public` schema. Only **leaders** are onboarded for now (branch leadership, fellowship leaders, department leads and deputies). Ordinary members come later.

Each branch is collected on **two separate Google Sheets**, validated and loaded separately:

| Sheet | Tabs | Exported to | Loads |
|-------|------|-------------|-------|
| **Branch leadership** | Branch, People, Leadership, Departments | `branches/<slug>/` | the branch, its pastors / elders, app access, departments and their leads |
| **Fellowships** | Branch, People, Fellowships | `fellowships/<slug>/` | the fellowships (Kgroups) and their leaders |

```
Contact fills a Google Sheet ──▶ central team exports CSVs ──▶ validate ──▶ load
   (leadership sheet first, then the fellowships sheet)
```

The branch name on both sheets is a **dropdown** fed by the master branch list, `database/legacy_data_load/groups/branches.csv`, so it cannot be misspelt. The validator checks it again against the same list.

## What is in this folder

| Path | In git? | Purpose |
|------|---------|---------|
| `reference/` | yes | Master lists: regions, branch types, leadership roles, fellowship types, app access, authority roles, honorifics, **departments**. Single source of truth for the templates, validator and loader. |
| `../legacy_data_load/groups/branches.csv` | yes | Master **branch list**: feeds the branch dropdown and the validator. Add a new branch here, then regenerate the templates. |
| `template/BuildLeadershipSheet.gs` | yes | Generated Google Apps Script that builds the leadership sheet. |
| `template/BuildFellowshipSheet.gs` | yes | Generated Google Apps Script that builds the fellowships sheet. |
| `template/BuildOnboardingSheet.template.gs` | yes | The hand-edited source of both scripts. |
| `example/leadership/sample-town/`, `example/fellowships/sample-town/` | yes | A filled-in fictitious branch showing the exact file layout of each sheet. `example/branches.csv` is a matching one-row branch list. |
| `branches/<branch>/` | **no (git-ignored)** | Exported leadership CSVs. They contain names, emails and phone numbers - back them up privately, never commit them. |
| `fellowships/<branch>/` | **no (git-ignored)** | Exported fellowship CSVs. Same privacy rules. |
| `manifest.csv` | yes | Tracks each branch: status, and received / validated / loaded dates for each sheet. |

## Process for each branch

Do steps 1-3 once for the **leadership** sheet (script `BuildLeadershipSheet.gs`) and once for the **fellowships** sheet (script `BuildFellowshipSheet.gs`). Each sheet is its own Google Sheet and can go to a different contact.

1. **Prepare the sheet** (central team)
   - Create a Google Sheet, then *Extensions → Apps Script*, paste the matching script, save, reload.
   - Menu **Kairos onboarding → 1. Set up this sheet (run once)**. This creates the Instructions and data tabs with dropdowns and a "Check" column per row.
   - Optionally pre-fill known fellowships and departments (from `database/legacy_data_load/groups/`) so the branch only adds names and emails.
   - Share the sheet with the contact.
2. **The contact fills it in.** They only need the Instructions tab. Every row should say OK in the Check column.
3. **Export**: menu **Kairos onboarding → 2. Export CSV files** saves the CSVs in a Drive folder. Download them into `branches/<branch-slug>/` (leadership) or `fellowships/<branch-slug>/` (fellowships). The slug is the branch name in lower case with dashes, e.g. `kharis-phase-2-london`.
4. **Validate**
   ```bash
   cd packages/database
   npm run onboard:validate -- --branch <branch-slug>                     # both sheets
   npm run onboard:validate -- --branch <branch-slug> --set fellowships   # one sheet
   ```
   Errors name the file, row and problem in plain words; send them back to the contact. Warnings (for example "no leader yet") do not block a load.
5. **Review app access** (central team). The `app_access` column in `leadership.csv` decides who gets Branch System Admin, Branch Data Admin or Safeguarding Lead. Check it before loading.
6. **Rehearse, then load: leadership first.** The fellowships load needs the branch to exist and refuses to run otherwise.
   ```bash
   npm run onboard:load -- --branch <branch-slug> --dry-run              # leadership; runs everything, then rolls back
   npm run onboard:load -- --branch <branch-slug>

   npm run onboard:load-fellowships -- --branch <branch-slug> --dry-run  # fellowships
   npm run onboard:load-fellowships -- --branch <branch-slug>
   ```
7. Update `manifest.csv`.

Loading without `--branch` processes every folder of that sheet. `onboard:load` never loads both sheets in one go.

## File contract (one folder per branch, per sheet)

Leadership sheet, `branches/<slug>/`:

| File | Columns |
|------|---------|
| `branch.csv` | `branch_name, region_name, branch_type, address, city, postal_code, phone, email, established_date` (exactly one row) |
| `people.csv` | `first_name, middle_name, last_name, honorific, gender, email, phone, date_of_birth` |
| `leadership.csv` | `email, leadership_role, app_access, start_date` |
| `departments.csv` | `department_name, lead_email, deputy_email, description` |

Fellowships sheet, `fellowships/<slug>/`:

| File | Columns |
|------|---------|
| `branch.csv` | `branch_name` (exactly one row; must already exist in the database) |
| `people.csv` | same columns as above |
| `fellowships.csv` | `fellowship_name, fellowship_type, leader_email, co_leader_email, meeting_day, meeting_time, description` |

Rules:

- **No ids anywhere.** Rows are linked by natural keys: branch by name, person by **email**, department by name, fellowship by name within the branch.
- `branch_name` must be spelled exactly as in `legacy_data_load/groups/branches.csv`. The validator names the closest match when it is not.
- Within one sheet, every person appears **once** across all branches. A leader who serves in two branches is listed in their home branch's `people.csv`; the other branch just uses their email. The loader loads all selected branches' people before any groups, so order does not matter. When loading a single branch whose leader belongs to a branch not loaded yet, the load stops and says which one to load first.
- **Across the two sheets** a person may be listed on both (for example an elder who also leads a Kgroup): people are matched by email and only blanks are filled. A fellowship leader who is on the leadership sheet may also simply be referenced by email without being listed again. A leadership row can never rely on someone who is only on a fellowships sheet, because leadership is loaded first. Phone numbers stay unique: the same number on two different people is an error.
- Dates are `YYYY-MM-DD`, times are 24-hour `HH:MM`, phone numbers keep their leading zero.
- Columns starting with `_` are ignored (use them for notes).
- Department names must exist in `reference/departments.csv`. To add a department, add it there (it is shared by all branches), regenerate the templates, and re-share.

## What the loader does

Each load runs in one transaction (a failure rolls everything back).

**Leadership load** (`npm run onboard:load`):

1. **Reference data**: regions, the eight authority roles (`Branch System Admin` and `Safeguarding Lead` are not created by the Drizzle migrations), departments.
2. **Branches**, then **people** (`members`) for every selected branch.
3. **`branch_leadership`** (Main Pastor / Elder) and branch-level **`member_roles`** from `app_access`.
4. **`branch_departments`**, then `department_members` rows and `Department Lead` / `Department Deputy` grants.

**Fellowships load** (`npm run onboard:load-fellowships`):

1. The authority roles (as above). It creates nothing else for the branch: the branch is looked up by name and the load stops if it does not exist yet (or the name matches more than one region).
2. **People** (`members`) listed on the fellowships sheet. Anyone who already exists is matched by email and only blanks are filled.
3. **Fellowships**, then the leader's `fellowship_members` row and `Fellowship Leader` grants for leader and co-leader.

The fellowship and department steps reproduce what the API does when a fellowship or department is created, so loaded data behaves exactly like data entered in the app.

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

To try the samples, copy them into a temporary folder and point at it with `--dir`. The sample branch ("Sample Town") is not in the real master branch list, so also pass the sample list with `--branches-file`:

```bash
mkdir -p /tmp/onb/branches /tmp/onb/fellowships && ln -s "$PWD/../../database/onboarding/reference" /tmp/onb/reference
cp -R ../../database/onboarding/example/leadership/sample-town /tmp/onb/branches/
cp -R ../../database/onboarding/example/fellowships/sample-town /tmp/onb/fellowships/
S="--dir /tmp/onb --branches-file ../../database/onboarding/example/branches.csv"
npm run onboard:validate -- $S
npm run onboard:load -- $S                       # leadership first
npm run onboard:load-fellowships -- $S
```

## Rebuilding a whole new database

Because the CSVs are the source of truth, rebuilding is repeatable:

```bash
createdb ... && npx drizzle-kit migrate              # schema
psql ... -f database/migrations/09_row_level_security.sql -f database/migrations/11_audit_trail.sql -f database/migrations/12_pgaudit.sql
npm run onboard:validate                              # every branch, both sheets
npm run onboard:load                                  # every leadership sheet, one transaction
npm run onboard:load-fellowships                      # then every fellowships sheet, one transaction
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

- Edit `reference/*.csv` or the master branch list `database/legacy_data_load/groups/branches.csv`, then `npm run onboard:build-template` in `packages/database` and re-share the regenerated `template/BuildLeadershipSheet.gs` and `template/BuildFellowshipSheet.gs`. Do not edit those two files by hand (a hand edit is lost the next time they are generated). `npm run onboard:build-template -- --check` fails when they are stale.
- Adding a branch to `branches.csv` is what makes it selectable in the dropdown and valid for the validator. Keep `region_name` to a region in `reference/regions.csv`; a test checks this.
- Changing the **columns** means editing `SHEET_COLUMNS` in `packages/database/src/onboarding/types.ts`, the validator, the loader and `BuildOnboardingSheet.template.gs`; a test fails if the template and `SHEET_COLUMNS` disagree.
- `reference/departments.csv` carries a `review_note` column flagging likely overlaps (for example Music / Choir, the media team cluster, Welcome / Host / Hospitality). Settle these with the central team **before** sheets go out, because the spelling chosen here is what every branch will pick.

## Privacy

`branches/` and `fellowships/` are git-ignored because they hold personal data. Keep the exported CSVs in a private, access-controlled location and delete the Drive folders once loaded. Tell contacts what the information is used for (the sheet's Instructions tab says so).
