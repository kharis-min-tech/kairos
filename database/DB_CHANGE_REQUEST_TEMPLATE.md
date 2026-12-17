# Database Change Request (DCR)

> Submit this form to the Database Administrator when requesting changes to the **app** (production) schema.
> Copy this template, fill in all applicable sections, and attach to your request ticket.

---

## 1. Request Information

| Field              | Value                     |
|--------------------|---------------------------|
| **DCR Number**     | DCR-YYYY-NNN              |
| **Date Submitted** |                           |
| **Requested By**   |                           |
| **Team / Module**  |                           |
| **Priority**       | Low / Medium / High / Critical |
| **Target Release** |                           |
| **Related Ticket** | _(link to issue/story)_   |

---

## 2. Summary

_One-paragraph description of the change and why it is needed._

---

## 3. Schema Changes

### 3.1 New Tables

_Skip this section if no new tables are being added._

| Table Name | Purpose | Estimated Row Volume |
|------------|---------|----------------------|
|            |         |                      |

For each new table, provide the full column specification:

**Table: `app.<table_name>`**

| Column | Data Type | Nullable | Default | Constraints | Description |
|--------|-----------|----------|---------|-------------|-------------|
|        |           | YES / NO |         |             |             |

- **Primary Key:**
- **Foreign Keys:**
- **Unique Constraints:**
- **Check Constraints:**
- **Indexes Required:**
- **Trigger Required (updated_at):** YES / NO

---

### 3.2 Table Alterations

_For each altered table, list every change. Repeat the block for multiple tables._

**Table: `app.<table_name>`**

#### New Columns

| Column | Data Type | Nullable | Default | Constraints | Reason |
|--------|-----------|----------|---------|-------------|--------|
|        |           | YES / NO |         |             |        |

#### Modified Columns

| Column | Current Definition | New Definition | Reason |
|--------|--------------------|----------------|--------|
|        |                    |                |        |

#### Dropped Columns

| Column | Current Definition | Reason | Data Migration Needed |
|--------|--------------------|--------|-----------------------|
|        |                    |        | YES / NO              |

#### Constraint Changes

| Type (FK / UNIQUE / CHECK) | Action (ADD / DROP / ALTER) | Definition | Reason |
|----------------------------|-----------------------------|------------|--------|
|                            |                             |            |        |

#### Index Changes

| Index Name | Action (ADD / DROP) | Definition | Reason |
|------------|---------------------|------------|--------|
|            |                     |            |        |

---

### 3.3 New or Modified Views

| View Name | Action (CREATE / ALTER / DROP) | Dependencies | Purpose |
|-----------|-------------------------------|--------------|---------|
|           |                               |              |         |

---

### 3.4 New or Modified Functions / Triggers

| Name | Type (FUNCTION / TRIGGER) | Action | Attached To | Purpose |
|------|---------------------------|--------|-------------|---------|
|      |                           |        |             |         |

---

## 4. Data Migration

_Describe any data that must be transformed, backfilled, or moved as part of this change._

| Step | Description | SQL / Approach | Reversible |
|------|-------------|----------------|------------|
| 1    |             |                | YES / NO   |

---

## 5. Impact Assessment

### 5.1 Affected Application Queries

_List queries, API endpoints, or reports that will break or need updating._

| Component / Endpoint | Current Behaviour | New Behaviour |
|----------------------|-------------------|---------------|
|                      |                   |               |

### 5.2 Downstream Dependencies

- [ ] Reporting views (`database/reports/reporting_views.sql`)
- [ ] Power BI / ETL pipelines (`etl` / `marts` / `dw` schemas)
- [ ] Seed data (`database/migrations/07_seed_data.sql`)
- [ ] Other: ___

### 5.3 Permission Changes

_Are grants needed for `powerbi_ro`, `etl_rw`, or `app_ro` on new objects?_

| Role | Object | Privilege | Reason |
|------|--------|-----------|--------|
|      |        |           |        |

---

## 6. Rollback Plan

_Exact steps to revert the change if deployment fails._

```sql
-- Rollback SQL
```

---

## 7. Testing Evidence

- [ ] Change tested on local dev schema
- [ ] Existing queries verified after change
- [ ] Migration script is idempotent (safe to re-run)
- [ ] Rollback script tested

_Attach screenshots or query output if applicable._

---

## 8. DBA Review Section

_To be completed by the Database Administrator._

| Field                  | Value              |
|------------------------|--------------------|
| **Reviewed By**        |                    |
| **Review Date**        |                    |
| **Approved**           | YES / NO           |
| **Scheduled For**      |                    |
| **Execution Window**   |                    |
| **Backup Confirmed**   | YES / NO           |
| **Post-Deploy Checks** |                    |
| **Notes / Conditions** |                    |

---

_End of Database Change Request_
