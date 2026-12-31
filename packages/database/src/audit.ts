/**
 * db:audit — READ-ONLY row counts for every table, plus a verdict.
 *
 * Stage 1 of the production rebuild. The plan decided to rebuild production
 * from empty on the understanding that it holds nothing but the admin
 * bootstrap. Production has had a reachable signup page for weeks, so that is
 * an assumption, and this script is what turns it into a fact.
 *
 * It issues SELECTs only and never writes. It exits 0 when the database looks
 * empty of real data and **exits 2 when it does not**, so a CI step or a shell
 * `&&` chain cannot walk past a surprise into a destructive rebuild.
 *
 *   DATABASE_URL='postgresql://…' npm run db:audit --workspace=@kairos/database
 */
import postgres from 'postgres';

type Sql = ReturnType<typeof postgres>;

/**
 * Tables a freshly bootstrapped database is expected to carry rows in, because
 * a migration inserted them. Rows here are not evidence of use.
 *
 * `departments` is listed because 0052 and 0077 seed the catalogue, and
 * `roles` because 0076 and its predecessors do. Both are reference data.
 */
const SEEDED_BY_MIGRATION = new Set(['roles', 'departments', 'drizzle_migrations', '__drizzle_migrations']);

/**
 * Tables whose contents mean a real person has used production. These are
 * reported separately and loudly: one row in any of them ends the rebuild
 * until a human has looked.
 */
const EVIDENCE_OF_USE = [
  'members', 'gift_aid_declarations', 'attendance_records', 'member_followups',
  'concerns', 'souls', 'first_timers', 'membership_interest', 'oauth_accounts',
  'consent_acceptances', 'member_mfa', 'fellowships', 'outreach_programmes',
];

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required. Set it to the target you mean to audit.');
    process.exit(1);
  }
  const sql = postgres(url, { max: 1, prepare: false });
  try {
    console.log(`Target: ${redact(url)}`);
    console.log('Mode:   READ ONLY. This script issues no writes.\n');

    const tables = await sql<{ table_name: string }[]>`
      SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
      ORDER BY table_name
    `;
    if (tables.length === 0) {
      console.log('No tables in the public schema. The database is unprovisioned.');
      console.log('\nVERDICT: empty. Safe to rebuild.');
      return;
    }

    const counts: Array<{ table: string; rows: number }> = [];
    for (const { table_name } of tables) {
      const [row] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM ${sql(table_name)}`;
      counts.push({ table: table_name, rows: Number(row?.n ?? 0) });
    }

    const nonEmpty = counts.filter((c) => c.rows > 0);
    console.log(`${tables.length} tables, ${nonEmpty.length} of them with rows.\n`);
    if (nonEmpty.length > 0) {
      const w = Math.max(...nonEmpty.map((c) => c.table.length));
      for (const c of nonEmpty) console.log(`  ${c.table.padEnd(w)}  ${String(c.rows).padStart(8)}`);
      console.log('');
    }

    // Anything with rows that no migration put there.
    const unexpected = nonEmpty.filter((c) => !SEEDED_BY_MIGRATION.has(c.table));
    const used = counts.filter((c) => c.rows > 0 && EVIDENCE_OF_USE.includes(c.table));

    if (used.length > 0) {
      console.log('EVIDENCE OF REAL USE. A person has put data in production:\n');
      for (const c of used) console.log(`  ${c.table}: ${c.rows}`);
      console.log('');
    }

    if (unexpected.length === 0) {
      console.log('VERDICT: nothing but migration-seeded reference data. Safe to rebuild.');
      return;
    }

    if (process.argv.includes('--who')) await describe(sql);

    console.log('VERDICT: STOP. These tables hold rows no migration inserted:\n');
    for (const c of unexpected) console.log(`  ${c.table}: ${c.rows}`);
    console.log('\nThe rebuild assumed production was empty. Take this to the owner');
    console.log('before anything is dropped. Exiting 2 so no chained command runs.');
    process.exit(2);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

/**
 * `--who`: enough detail to decide whether the rows are the admin bootstrap
 * or a real member who signed up. Still read-only. Prints no password hash,
 * no token, no phone number.
 */
async function describe(sql: Sql): Promise<void> {
  const members = await sql<Record<string, unknown>[]>`
    SELECT email, first_name, last_name, system_role, is_active, created_at
    FROM members ORDER BY created_at
  `;
  console.log('members:');
  for (const m of members) console.log(' ', JSON.stringify(m));

  const branches = await sql<Record<string, unknown>[]>`
    SELECT branch_name, branch_type, created_at FROM branches ORDER BY created_at
  `;
  console.log('\nbranches:');
  for (const b of branches) console.log(' ', JSON.stringify(b));

  const regions = await sql<Record<string, unknown>[]>`
    SELECT region_name, country FROM regions ORDER BY created_at
  `;
  console.log('\nregions:');
  for (const r of regions) console.log(' ', JSON.stringify(r));

  const audit = await sql<Record<string, unknown>[]>`
    SELECT action, count(*)::text AS n, max(created_at) AS latest
    FROM audit_log GROUP BY action ORDER BY max(created_at) DESC LIMIT 15
  `;
  console.log('\naudit_log by action:');
  for (const a of audit) console.log(' ', JSON.stringify(a));
  console.log('');
}

/** Never print credentials, even into a terminal the owner is watching. */
function redact(url: string): string {
  return url.replace(/\/\/[^@]*@/, '//***:***@');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
