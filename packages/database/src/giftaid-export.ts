/**
 * db:giftaid-export — READ-ONLY export of every Gift Aid declaration.
 *
 * These rows are HMRC evidence and none may be lost, so this does not sample,
 * does not select a column list anyone has to keep in step with the schema,
 * and does not transform. It reads every column `information_schema` reports,
 * writes one JSON object per line, and records a SHA-256 of the file so the
 * import can prove it is reading what the export wrote.
 *
 * JSON Lines rather than CSV deliberately: `declaration_text` and
 * `user_agent` carry commas, quotes and newlines, and a CSV dialect
 * disagreement between two scripts is exactly how a silent truncation
 * happens.
 *
 * The file holds donor names, addresses and financial declarations. Keep it
 * local, and delete it once the import has verified.
 *
 *   DATABASE_URL='<staging>' npm run db:giftaid-export --workspace=@kairos/database -- ./giftaid
 */
import postgres from 'postgres';
import { writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required. Point it at STAGING.');
    process.exit(1);
  }
  const prefix = process.argv.find((a) => !a.startsWith('-') && a.endsWith('giftaid')) ?? './giftaid';

  const sql = postgres(url, { max: 1, prepare: false });
  try {
    console.log(`Target: ${redact(url)}`);
    console.log('Mode:   READ ONLY.\n');

    const cols = await sql<{ column_name: string }[]>`
      SELECT column_name FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = 'gift_aid_declarations'
      ORDER BY ordinal_position
    `;
    if (cols.length === 0) throw new Error('gift_aid_declarations does not exist here. Is DATABASE_URL pointing at staging?');

    // The branch NAME travels, not the id. Production's ids are new, so an id
    // would be meaningless there and a null would silently detach the row
    // from its branch.
    const rows = await sql<Record<string, unknown>[]>`
      SELECT g.*, b.branch_name AS __branch_name
      FROM gift_aid_declarations g
      LEFT JOIN branches b ON b.id = g.branch_id
      ORDER BY g.declared_at, g.id
    `;

    const body = rows.map((r) => JSON.stringify(r)).join('\n') + (rows.length ? '\n' : '');
    const dataPath = `${prefix}.jsonl`;
    writeFileSync(dataPath, body, 'utf8');
    const sha256 = createHash('sha256').update(body).digest('hex');

    const manifest = {
      exportedAt: new Date().toISOString(),
      rowCount: rows.length,
      columns: cols.map((c) => c.column_name),
      sha256,
    };
    writeFileSync(`${prefix}.manifest.json`, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    const byBranch = new Map<string, number>();
    for (const r of rows) {
      const n = (r['__branch_name'] as string | null) ?? '(no branch)';
      byBranch.set(n, (byBranch.get(n) ?? 0) + 1);
    }

    console.log(`rows:     ${rows.length}`);
    console.log(`columns:  ${cols.length}`);
    console.log(`sha256:   ${sha256}`);
    console.log(`written:  ${dataPath}`);
    console.log(`          ${prefix}.manifest.json\n`);
    console.log('by branch name, which the import must resolve against production:');
    for (const [name, n] of [...byBranch].sort()) console.log(`  ${name}: ${n}`);
    console.log('\nThis file holds donor names and addresses. Keep it local and delete it');
    console.log('once the import has verified.');
  } finally {
    await sql.end({ timeout: 5 });
  }
}

function redact(url: string): string {
  return url.replace(/\/\/[^@]*@/, '//***:***@');
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
