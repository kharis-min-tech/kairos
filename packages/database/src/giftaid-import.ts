/**
 * db:giftaid-import — import the Gift Aid declarations exported from staging.
 *
 * These rows are HMRC evidence. The cost of a silent truncation is a
 * repayment with interest, so this script treats "looks fine" as a failure
 * mode and proves the result instead of reporting it.
 *
 * What it does, in order:
 *   1. Verifies the file against the SHA-256 in its manifest, so it cannot
 *      import a half-written or edited export.
 *   2. Resolves every `__branch_name` against production's branches. **Any
 *      name that does not resolve stops the import**, rather than importing
 *      with a null and quietly detaching a declaration from its branch.
 *   3. Inserts every row inside one transaction, preserving the original id
 *      and every column the export captured.
 *   4. Reads every row back and compares every column against the file. Not
 *      a sample. The volume is small and the failure is expensive.
 *
 * `member_id` and `captured_by_id` are deliberately nulled: they pointed at
 * staging members who do not exist here, and the schema stores the donor's
 * name and address on the row itself precisely so a declaration survives
 * without them. The Gift Aid admin screen reconciles donors to members later.
 *
 * Branch names that no longer exist are remapped with an optional overrides
 * file, `<prefix>.branch-map.json`:
 *
 *   {
 *     "byName": { "Kharis London Central": "London" },
 *     "byId":   { "<declaration uuid>": "Chatham" }
 *   }
 *
 * `byId` wins over `byName`, because two declarations captured at the same
 * old branch do not necessarily belong at the same new one. It holds uuids
 * and branch names only, never donor details, so it is safe to keep.
 *
 *   DATABASE_URL='<production>' npm run db:giftaid-import --workspace=@kairos/database -- ./giftaid --dry-run
 *   DATABASE_URL='<production>' npm run db:giftaid-import --workspace=@kairos/database -- ./giftaid
 */
import postgres from 'postgres';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';

type Row = Record<string, unknown>;
type Sql = ReturnType<typeof postgres>;

/** Set on the row by the export, not columns of the table. */
const SYNTHETIC = new Set(['__branch_name']);
/** Deliberately not carried over. See the header. */
const DROPPED = new Set(['member_id', 'captured_by_id']);
/**
 * Remapped on purpose, so the exported value is the staging id and comparing
 * the two is meaningless. `verify` checks it separately, against the branch
 * the row was mapped to. Leaving it in the generic compare made the first
 * production run report two false failures on exactly the two rows the
 * branch map had correctly moved.
 */
const REMAPPED = new Set(['branch_id']);

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required. Point it at PRODUCTION.');
    process.exit(1);
  }
  const prefix = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? './giftaid';
  const dryRun = process.argv.includes('--dry-run');

  const { rows, manifest } = readExport(prefix);
  console.log(`Target:   ${redact(url)}`);
  console.log(`Mode:     ${dryRun ? 'DRY RUN. Nothing is written.' : 'WRITING.'}`);
  console.log(`Export:   ${manifest.rowCount} rows, sha256 verified, taken ${manifest.exportedAt}\n`);

  if (rows.length !== manifest.rowCount) {
    throw new Error(`Manifest says ${manifest.rowCount} rows; the file holds ${rows.length}.`);
  }

  const overrides = readBranchMap(prefix);
  if (overrides.byName.size || overrides.byId.size) {
    console.log(`Branch map: ${overrides.byName.size} by name, ${overrides.byId.size} by id\n`);
  }

  const verifyOnly = process.argv.includes('--verify-only');

  const sql = postgres(url, { max: 1, prepare: false });
  try {
    const branchIds = await resolveBranches(sql, rows, overrides);

    if (verifyOnly) {
      // Re-check an import that already ran. The first production run
      // inserted correctly and then failed its own verification on a bug in
      // the comparison, so re-proving without re-importing has to be possible.
      await verify(sql, rows, branchIds, insertColumns(rows), overrides);
      return;
    }

    const [existingRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM gift_aid_declarations`;
    const existing = Number(existingRow?.n ?? 0);
    if (existing > 0) {
      throw new Error(`gift_aid_declarations already holds ${existing} rows. This script imports into an empty table only, so it cannot half-merge two sets of HMRC evidence.`);
    }

    if (dryRun) {
      console.log(`Would insert ${rows.length} rows.`);
      console.log('Every branch name resolved. Nothing was written.');
      return;
    }

    const columns = insertColumns(rows);
    await sql.begin(async (tx) => {
      for (const r of rows) {
        const values: Row = {};
        for (const c of columns) values[c] = r[c] ?? null;
        // Not in `columns`: remapped, so it is set from the branch map below
        // rather than copied from the export.
        const target = targetBranch(r, overrides);
        values['branch_id'] = target ? branchIds.get(target)! : null;
        values['member_id'] = null;
        values['captured_by_id'] = null;
        await (tx as unknown as Sql)`INSERT INTO gift_aid_declarations ${(tx as unknown as Sql)(values as never)}`;
      }
    });
    console.log(`Inserted ${rows.length} rows.\n`);

    await verify(sql, rows, branchIds, columns, overrides);
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function readExport(prefix: string) {
  const body = readFileSync(`${prefix}.jsonl`, 'utf8');
  const manifest = JSON.parse(readFileSync(`${prefix}.manifest.json`, 'utf8')) as {
    rowCount: number; sha256: string; exportedAt: string; columns: string[];
  };
  const actual = createHash('sha256').update(body).digest('hex');
  if (actual !== manifest.sha256) {
    throw new Error(`Checksum mismatch. The manifest says ${manifest.sha256}, the file hashes to ${actual}. The export is incomplete or has been edited.`);
  }
  const rows = body.split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l) as Row);
  return { rows, manifest };
}

/**
 * A renamed branch must not silently detach a declaration, so an unresolved
 * name ends the run before anything is written.
 */
async function resolveBranches(sql: Sql, rows: Row[], overrides: BranchMap): Promise<Map<string, string>> {
  const wanted = new Set(rows.map((r) => targetBranch(r, overrides)).filter((n): n is string => typeof n === 'string'));
  const found = await sql<{ id: string; branch_name: string }[]>`SELECT id, branch_name FROM branches`;
  const byName = new Map(found.map((b) => [b.branch_name, b.id]));

  const unresolved = [...wanted].filter((n) => !byName.has(n));
  if (unresolved.length > 0) {
    console.error('STOP. These branch names on the export match no production branch:\n');
    for (const n of unresolved) {
      const n2 = rows.filter((r) => targetBranch(r, overrides) === n).length;
      console.error(`  ${n}  (${n2} declarations)`);
    }
    console.error('\nProduction has:', found.map((b) => b.branch_name).sort().join(', '));
    console.error('\nImporting these with a null branch would detach HMRC evidence from');
    console.error('the branch that holds it. Map the names first. Nothing was written.');
    process.exit(2);
  }
  const nulls = rows.filter((r) => !targetBranch(r, overrides)).length;
  console.log(`branches: ${wanted.size} distinct names, all resolved${nulls ? `; ${nulls} rows carried no branch and stay null` : ''}`);
  return byName;
}

/**
 * Every column of every row, against the file. Not a sample: the volume is
 * small and a silent truncation costs an HMRC repayment with interest.
 */
async function verify(sql: Sql, rows: Row[], branchIds: Map<string, string>, columns: string[], overrides: BranchMap): Promise<void> {
  const [countRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM gift_aid_declarations`;
  const n = Number(countRow?.n ?? 0);
  if (n !== rows.length) throw new Error(`VERIFY FAILED: imported ${n} rows, the export holds ${rows.length}.`);

  const stored = await sql<Row[]>`SELECT * FROM gift_aid_declarations`;
  const byId = new Map(stored.map((r) => [String(r['id']), r]));

  const problems: string[] = [];
  for (const r of rows) {
    const got = byId.get(String(r['id']));
    if (!got) { problems.push(`row ${String(r['id'])} is missing`); continue; }
    for (const c of columns) {
      if (!same(r[c], got[c])) {
        problems.push(`row ${String(r['id'])} column ${c}: exported ${JSON.stringify(r[c])}, stored ${JSON.stringify(got[c])}`);
      }
    }
    const t = targetBranch(r, overrides);
    const wantBranch = t ? branchIds.get(t) : null;
    if (String(got['branch_id'] ?? '') !== String(wantBranch ?? '')) {
      problems.push(`row ${String(r['id'])} branch_id: expected ${wantBranch}, stored ${String(got['branch_id'])}`);
    }
  }

  if (problems.length > 0) {
    console.error(`VERIFY FAILED: ${problems.length} discrepancies.\n`);
    for (const p of problems.slice(0, 25)) console.error('  ' + p);
    if (problems.length > 25) console.error(`  ... and ${problems.length - 25} more`);
    process.exit(2);
  }

  const names = new Map([...branchIds].map(([name, id]) => [id, name]));
  const moved = rows.filter((r) => overrides.byId.has(String(r['id'])));
  if (moved.length > 0) {
    console.log('remapped rows landed at:');
    for (const r of moved) {
      const got = byId.get(String(r['id']));
      console.log(`  ${String(r['id'])} -> ${names.get(String(got?.['branch_id'])) ?? 'NULL'}`);
    }
    console.log('');
  }
  console.log(`VERIFIED: ${n} rows, ${columns.length} columns each, every value equal to the export.`);
  console.log('Only now is it safe to delete the staging rows and the local export file.');
}

interface BranchMap { byName: Map<string, string>; byId: Map<string, string>; }

/**
 * Where a declaration should land. byId first: two rows captured at the same
 * retired branch do not necessarily belong at the same new one.
 */
function targetBranch(r: Row, m: BranchMap): string | null {
  const byId = m.byId.get(String(r['id']));
  if (byId) return byId;
  const name = r['__branch_name'];
  if (typeof name !== 'string' || !name) return null;
  return m.byName.get(name) ?? name;
}

function readBranchMap(prefix: string): BranchMap {
  const path = `${prefix}.branch-map.json`;
  if (!existsSync(path)) return { byName: new Map(), byId: new Map() };
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    byName?: Record<string, string>; byId?: Record<string, string>;
  };
  return {
    byName: new Map(Object.entries(raw.byName ?? {})),
    byId: new Map(Object.entries(raw.byId ?? {})),
  };
}

/** The columns this script writes, and therefore the ones worth comparing. */
function insertColumns(rows: Row[]): string[] {
  return Object.keys(rows[0] ?? {}).filter(
    (c) => !SYNTHETIC.has(c) && !DROPPED.has(c) && !REMAPPED.has(c),
  );
}

/** Dates arrive as ISO strings from JSON and as Date objects from pg. */
function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a == null && b == null) return true;
  if (a == null || b == null) return false;
  if (b instanceof Date) return new Date(String(a)).getTime() === b.getTime();
  return String(a) === String(b);
}

function redact(url: string): string {
  return url.replace(/\/\/[^@]*@/, '//***:***@');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
