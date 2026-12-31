/**
 * The production rebuild, rehearsed end to end against a REAL Postgres
 * (PGlite, in-process) before it is ever pointed at production.
 *
 * This is not a unit test of a helper. It applies all 79 migration files to
 * an empty database, then drives the exact functions `db:seed-reference`
 * runs, and asserts the shape of the result. The point is that the first time
 * this sequence executes must not be against the live church database.
 *
 * What it would have caught: a branch type the CHECK rejects, a department
 * name the catalogue does not carry, a null coordinate, a migration that
 * stopped seeding the roles it used to, and the 46-row arithmetic being
 * wrong.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  REFERENCE_REGIONS,
  REFERENCE_BRANCHES,
  DAY_ONE_DEPARTMENTS,
} from './production-reference-data';
import {
  preflight,
  upsertRegions,
  upsertBranches,
  upsertBranchDepartments,
  type Sql,
} from './seed-production-reference';

const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');

let pg: PGlite;
let sql: Sql;

/**
 * postgres.js resolves a tagged template to the row array itself; PGlite
 * resolves to `{ rows }`. One adapter, so the production functions run
 * unmodified rather than being paraphrased into the test.
 */
function adapter(pglite: PGlite): Sql {
  const tag = async (strings: TemplateStringsArray, ...values: unknown[]) => {
    const text = strings.reduce((acc, s, i) => acc + s + (i < values.length ? `$${i + 1}` : ''), '');
    const res = await pglite.query(text, values as unknown[]);
    return res.rows;
  };
  return tag as unknown as Sql;
}

async function count(table: string, where = ''): Promise<number> {
  const res = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} ${where}`);
  return res.rows[0]?.n ?? 0;
}

beforeAll(async () => {
  pg = new PGlite();
  await pg.waitReady;
  const files = readdirSync(DRIZZLE_DIR).filter((f) => f.endsWith('.sql')).sort();
  for (const f of files) {
    await pg.exec(readFileSync(join(DRIZZLE_DIR, f), 'utf8'));
  }
  sql = adapter(pg);
});

describe('what the migrations alone provide', () => {
  it('seeds the twelve-role catalogue the capability map expects', async () => {
    expect(await count('roles')).toBe(12);
  });

  it('seeds 38 departments and exactly one Follow-Up Team', async () => {
    expect(await count('departments')).toBe(38);
    // assignments-service.ts joins on this literal. A second near-identical
    // row silently breaks follow-up assignment for whoever leads the other.
    expect(await count('departments', "WHERE department_name = 'Follow-Up Team'")).toBe(1);
    expect(await count('departments', "WHERE department_name = 'Follow Up'")).toBe(0);
  });

  it('leaves regions and branches empty, which is why this script exists', async () => {
    expect(await count('regions')).toBe(0);
    expect(await count('branches')).toBe(0);
  });

  it('accepts Main and Phase2 and rejects the dropped types', async () => {
    const def = await pg.query<{ d: string }>(
      `SELECT pg_get_constraintdef(oid) AS d FROM pg_constraint
       WHERE conrelid = 'branches'::regclass AND pg_get_constraintdef(oid) LIKE '%branch_type%'`,
    );
    const text = def.rows.map((r) => r.d).join(' ');
    expect(text).toContain('Main');
    expect(text).toContain('Phase2');
    expect(text).not.toContain('Satellite');
  });
});

describe('the reference seed', () => {
  it('passes preflight against a freshly migrated schema', async () => {
    await expect(preflight(sql)).resolves.toBeUndefined();
  });

  it('builds 3 regions, 23 branches and 46 branch_departments', async () => {
    const regionIds = await upsertRegions(sql);
    const branchIds = await upsertBranches(sql, regionIds);
    await upsertBranchDepartments(sql, branchIds);

    expect(await count('regions')).toBe(REFERENCE_REGIONS.length);
    expect(await count('branches')).toBe(REFERENCE_BRANCHES.length);
    expect(await count('branch_departments', 'WHERE is_active = true'))
      .toBe(REFERENCE_BRANCHES.length * DAY_ONE_DEPARTMENTS.length);
    expect(REFERENCE_BRANCHES.length).toBe(23);
  });

  it('gives every branch coordinates, without which it is invisible on the map', async () => {
    expect(await count('branches', 'WHERE latitude IS NULL OR longitude IS NULL')).toBe(0);
  });

  it('splits 17 Main and 6 Phase2 across the three regions', async () => {
    expect(await count('branches', "WHERE branch_type = 'Main'")).toBe(17);
    expect(await count('branches', "WHERE branch_type = 'Phase2'")).toBe(6);
    const byRegion = await pg.query<{ region_name: string; n: number }>(
      `SELECT r.region_name, count(*)::int AS n FROM branches b
       JOIN regions r ON r.id = b.region_id GROUP BY r.region_name ORDER BY r.region_name`,
    );
    expect(Object.fromEntries(byRegion.rows.map((r) => [r.region_name, r.n])))
      .toEqual({ Ghana: 1, 'Sierra Leone': 1, 'United Kingdom': 21 });
  });

  it('opens Admin and Follow-Up Team in every branch, with no lead yet', async () => {
    for (const name of DAY_ONE_DEPARTMENTS) {
      const n = await count(
        'branch_departments bd JOIN departments d ON d.id = bd.department_id',
        `WHERE d.department_name = '${name}' AND bd.is_active = true`,
      );
      expect(n, `${name} should be open in all 23 branches`).toBe(23);
    }
    // Inert until a branch fills them. A lead here would confer Branch Data
    // Admin on someone nobody chose.
    expect(await count('branch_departments', 'WHERE lead_member_id IS NOT NULL OR deputy_member_id IS NOT NULL')).toBe(0);
  });

  it('resolves Reading, which DEFAULT_HOME_BRANCH_ID must point at', async () => {
    const res = await pg.query<{ id: string }>("SELECT id FROM branches WHERE branch_name = 'Reading'");
    expect(res.rows).toHaveLength(1);
    expect(res.rows[0]?.id).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('is idempotent: a second run inserts nothing', async () => {
    const before = [await count('regions'), await count('branches'), await count('branch_departments')];
    const regionIds = await upsertRegions(sql);
    const branchIds = await upsertBranches(sql, regionIds);
    await upsertBranchDepartments(sql, branchIds);
    const after = [await count('regions'), await count('branches'), await count('branch_departments')];
    expect(after).toEqual(before);
  });

  it('distinguishes the two branches in each doubled city', async () => {
    // Birmingham and London each appear twice. The KP2 prefix is the only
    // thing telling them apart, so a bare name would collide.
    for (const pair of [['Birmingham', 'KP2 Birmingham'], ['London', 'KP2 London']]) {
      for (const n of pair) expect(await count('branches', `WHERE branch_name = '${n}'`), n).toBe(1);
    }
  });
});
