/**
 * db:seed-reference — the 3 regions, 23 branches and 46 branch_departments
 * production is built from. Stage 6 step 4 of docs/go-live-runbook.md.
 *
 * Idempotent by name, so a second run changes nothing and a half-finished
 * first run can simply be repeated. `--dry-run` prints the same plan and
 * writes nothing; run it first, every time.
 *
 *   DATABASE_URL='postgresql://…' npm run db:seed-reference --workspace=@kairos/database -- --dry-run
 *   DATABASE_URL='postgresql://…' npm run db:seed-reference --workspace=@kairos/database
 *
 * This is NOT `seed.ts`. That one TRUNCATEs `roles` among other tables and
 * must never run against production. This script only inserts, never deletes,
 * and touches exactly three tables.
 */
import postgres from 'postgres';
import {
  REFERENCE_REGIONS,
  REFERENCE_BRANCHES,
  DAY_ONE_DEPARTMENTS,
} from './production-reference-data';

/**
 * The driver handle these functions take. Exported with the functions so the
 * PGlite rehearsal in seed-production-reference.pg.test.ts can drive this
 * exact code rather than a paraphrase of it.
 */
export type Sql = ReturnType<typeof postgres>;

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required.');
    process.exit(1);
  }
  const dryRun = process.argv.includes('--dry-run');

  const sql = postgres(url, { max: 1, prepare: false });
  try {
    console.log(`Target: ${redact(url)}`);
    console.log(`Mode:   ${dryRun ? 'DRY RUN. Nothing is written.' : 'WRITING.'}\n`);

    await preflight(sql);

    if (dryRun) {
      await plan(sql);
      return;
    }

    // One transaction. A branch without its two departments is worse than no
    // branch at all: it looks open and nobody in it can take a register.
    await sql.begin(async (tx) => {
      const regionIds = await upsertRegions(tx as unknown as Sql);
      const branchIds = await upsertBranches(tx as unknown as Sql, regionIds);
      await upsertBranchDepartments(tx as unknown as Sql, branchIds);
    });

    await report(sql);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * Refuse to run against a schema that is not ready, rather than inserting
 * rows that then fail a constraint halfway through.
 */
export async function preflight(sql: Sql): Promise<void> {
  const [tableRow] = await sql<{ n: string }[]>`
    SELECT count(*)::text AS n FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name IN ('regions', 'branches', 'branch_departments', 'departments')
  `;
  const branchTables = tableRow?.n ?? '0';
  if (Number(branchTables) !== 4) {
    throw new Error(
      `Expected regions, branches, branch_departments and departments to exist; found ${branchTables} of 4. Run db:bootstrap first.`,
    );
  }

  // 0078 narrows branch_type to Main and Phase2. Without it the six Phase2
  // rows violate the old five-value CHECK and the whole transaction rolls
  // back, which is correct but opaque. Say so up front instead.
  const [okRow] = await sql<{ ok: boolean }[]>`
    SELECT EXISTS (
      SELECT 1 FROM pg_constraint
      WHERE conrelid = 'branches'::regclass
        AND pg_get_constraintdef(oid) LIKE '%Phase2%'
    ) AS ok
  `;
  if (!okRow?.ok) {
    throw new Error("branches has no CHECK accepting 'Phase2'. Migration 0078 has not been applied.");
  }

  // The catalogue is what branch_departments points at. 0077 seeds it.
  const missing: string[] = [];
  for (const name of DAY_ONE_DEPARTMENTS) {
    const [deptRow] = await sql<{ n: string }[]>`
      SELECT count(*)::text AS n FROM departments WHERE department_name = ${name}
    `;
    const n = deptRow?.n ?? '0';
    if (Number(n) !== 1) missing.push(`${name} (found ${n})`);
  }
  if (missing.length > 0) {
    throw new Error(`Expected exactly one department row for each of ${DAY_ONE_DEPARTMENTS.join(', ')}. Problem with: ${missing.join('; ')}`);
  }

  console.log('Preflight passed: schema present, 0078 applied, day-one departments in the catalogue.\n');
}

async function plan(sql: Sql): Promise<void> {
  let newRegions = 0;
  for (const r of REFERENCE_REGIONS) {
    const [row] = await sql<{ n: string }[]>`
      SELECT count(*)::text AS n FROM regions WHERE region_name = ${r.regionName} AND country = ${r.country}
    `;
    if (Number(row?.n ?? 0) === 0) newRegions++;
  }
  let newBranches = 0;
  for (const b of REFERENCE_BRANCHES) {
    const [row] = await sql<{ n: string }[]>`
      SELECT count(*)::text AS n FROM branches WHERE branch_name = ${b.branchName}
    `;
    if (Number(row?.n ?? 0) === 0) newBranches++;
  }
  const [bdRow] = await sql<{ n: string }[]>`
    SELECT count(*)::text AS n FROM branch_departments WHERE is_active = true
  `;
  const existingBd = bdRow?.n ?? '0';
  console.log(`Would insert ${newRegions} of ${REFERENCE_REGIONS.length} regions.`);
  console.log(`Would insert ${newBranches} of ${REFERENCE_BRANCHES.length} branches.`);
  console.log(`Would ensure ${REFERENCE_BRANCHES.length * DAY_ONE_DEPARTMENTS.length} branch_departments rows (${existingBd} active today).`);
  console.log('\nNothing was written.');
}

export async function upsertRegions(sql: Sql): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  for (const r of REFERENCE_REGIONS) {
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO regions (region_name, country)
      VALUES (${r.regionName}, ${r.country})
      ON CONFLICT (region_name, country) DO UPDATE SET updated_at = now()
      RETURNING id
    `;
    ids.set(r.regionName, row!.id);
  }
  console.log(`regions:            ${ids.size} present`);
  return ids;
}

export async function upsertBranches(sql: Sql, regionIds: Map<string, string>): Promise<Map<string, string>> {
  const ids = new Map<string, string>();
  let inserted = 0;
  for (const b of REFERENCE_BRANCHES) {
    const regionId = regionIds.get(b.region);
    if (!regionId) throw new Error(`Branch ${b.branchName} names region ${b.region}, which is not in REFERENCE_REGIONS.`);

    const [existing] = await sql<{ id: string }[]>`
      SELECT id FROM branches WHERE branch_name = ${b.branchName} AND region_id = ${regionId}
    `;
    if (existing) {
      // Already there. Bring the columns this script owns up to date without
      // touching anything a branch admin may have changed since.
      await sql`
        UPDATE branches SET
          branch_type = ${b.branchType}, address = ${b.address}, city = ${b.city},
          postal_code = ${b.postalCode}, latitude = ${b.latitude}, longitude = ${b.longitude},
          updated_at = now()
        WHERE id = ${existing.id}
      `;
      ids.set(b.branchName, existing.id);
      continue;
    }
    const [row] = await sql<{ id: string }[]>`
      INSERT INTO branches (branch_name, region_id, branch_type, address, city, postal_code, latitude, longitude)
      VALUES (${b.branchName}, ${regionId}, ${b.branchType}, ${b.address}, ${b.city}, ${b.postalCode}, ${b.latitude}, ${b.longitude})
      RETURNING id
    `;
    ids.set(b.branchName, row!.id);
    inserted++;
  }
  console.log(`branches:           ${ids.size} present, ${inserted} newly inserted`);
  return ids;
}

export async function upsertBranchDepartments(sql: Sql, branchIds: Map<string, string>): Promise<void> {
  const deptIds = new Map<string, string>();
  for (const name of DAY_ONE_DEPARTMENTS) {
    const [row] = await sql<{ id: string }[]>`SELECT id FROM departments WHERE department_name = ${name}`;
    deptIds.set(name, row!.id);
  }

  let inserted = 0;
  for (const [, branchId] of branchIds) {
    for (const name of DAY_ONE_DEPARTMENTS) {
      const departmentId = deptIds.get(name)!;
      // The unique index is partial on is_active, so ON CONFLICT cannot name
      // it without repeating the predicate. An explicit check reads better
      // and costs one round trip on 46 rows.
      const [existing] = await sql<{ id: string }[]>`
        SELECT id FROM branch_departments
        WHERE branch_id = ${branchId} AND department_id = ${departmentId} AND is_active = true
      `;
      if (existing) continue;
      await sql`
        INSERT INTO branch_departments (branch_id, department_id)
        VALUES (${branchId}, ${departmentId})
      `;
      inserted++;
    }
  }
  console.log(`branch_departments: ${branchIds.size * DAY_ONE_DEPARTMENTS.length} expected, ${inserted} newly inserted`);
}

/** What the owner needs next, printed rather than looked up by hand. */
async function report(sql: Sql): Promise<void> {
  const [reading] = await sql<{ id: string }[]>`SELECT id FROM branches WHERE branch_name = 'Reading'`;
  const [coordRow] = await sql<{ n: string }[]>`
    SELECT count(*)::text AS n FROM branches WHERE latitude IS NULL OR longitude IS NULL
  `;
  const noCoords = coordRow?.n ?? '0';
  const [branchRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM branches`;
  const branchCount = branchRow?.n ?? '0';
  const [bdCountRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM branch_departments WHERE is_active = true`;
  const bdCount = bdCountRow?.n ?? '0';

  console.log('\nDone.');
  console.log(`  branches:                 ${branchCount}`);
  console.log(`  active branch_departments:${bdCount}`);
  console.log(`  branches without coords:  ${noCoords}${Number(noCoords) > 0 ? '   <-- these are invisible on the map' : ''}`);
  if (reading) {
    console.log(`\nStage 6 step 6. Set this as the Worker secret DEFAULT_HOME_BRANCH_ID:`);
    console.log(`  ${reading.id}`);
  }
}

function redact(url: string): string {
  return url.replace(/\/\/[^@]*@/, '//***:***@');
}

// Only when run as a script. The test imports the functions above, and an
// import must not fire main() and exit the test runner on a missing
// DATABASE_URL.
const invokedDirectly =
  typeof process !== 'undefined' &&
  Array.isArray(process.argv) &&
  (process.argv[1] ?? '').includes('seed-production-reference');

if (invokedDirectly) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
