/**
 * db:giftaid-purge-staging — delete from STAGING only the declarations that
 * were exported and have been verified in production.
 *
 * Staging held real donor names, addresses and financial declarations while
 * its controls were justified on the basis that it held none. Leaving them
 * after the migration is a standing exposure with no purpose, and staging is
 * re-seeded routinely.
 *
 * It deletes by **the exact ids in the export**, never `DELETE FROM`. A
 * declaration submitted after the export was taken is not in that list and
 * survives, so a late submission cannot be lost to a migration that never
 * saw it. If the table holds ids the export does not, it says so and leaves
 * them alone.
 *
 *   DATABASE_URL='<staging>' npm run db:giftaid-purge-staging --workspace=@kairos/database -- ./giftaid --dry-run
 *   DATABASE_URL='<staging>' npm run db:giftaid-purge-staging --workspace=@kairos/database -- ./giftaid --confirm
 */
import postgres from 'postgres';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';

async function main() {
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required. Point it at STAGING.');
    process.exit(1);
  }
  const prefix = process.argv.slice(2).find((a) => !a.startsWith('-')) ?? './giftaid';
  const confirm = process.argv.includes('--confirm');

  const body = readFileSync(`${prefix}.jsonl`, 'utf8');
  const manifest = JSON.parse(readFileSync(`${prefix}.manifest.json`, 'utf8')) as { sha256: string; rowCount: number };
  if (createHash('sha256').update(body).digest('hex') !== manifest.sha256) {
    throw new Error('Checksum mismatch. Refusing to delete anything against an export that is incomplete or edited.');
  }
  const ids = body.split('\n').filter((l) => l.trim()).map((l) => (JSON.parse(l) as { id: string }).id);

  const sql = postgres(url, { max: 1, prepare: false });
  try {
    console.log(`Target: ${redact(url)}`);
    console.log(`Mode:   ${confirm ? 'DELETING.' : 'DRY RUN. Pass --confirm to delete.'}\n`);

    const [totalRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM gift_aid_declarations`;
    const total = Number(totalRow?.n ?? 0);
    const present = await sql<{ id: string }[]>`
      SELECT id FROM gift_aid_declarations WHERE id IN ${sql(ids)}
    `;
    const extra = total - present.length;

    console.log(`staging holds:        ${total}`);
    console.log(`in the export:        ${present.length}`);
    console.log(`arrived since export: ${extra}${extra > 0 ? '   <-- these are NOT deleted. Re-export them.' : ''}`);

    if (!confirm) {
      console.log(`\nWould delete ${present.length} rows. Nothing was written.`);
      return;
    }

    const deleted = await sql`DELETE FROM gift_aid_declarations WHERE id IN ${sql(ids)} RETURNING id`;
    console.log(`\nDeleted ${deleted.length} rows.`);
    const [afterRow] = await sql<{ n: string }[]>`SELECT count(*)::text AS n FROM gift_aid_declarations`;
    console.log(`staging now holds:    ${afterRow?.n ?? '?'}`);
    if (extra > 0) {
      console.log('\nThe rows that arrived after the export are still here. Export and');
      console.log('import those before staging is next re-seeded.');
    }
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
