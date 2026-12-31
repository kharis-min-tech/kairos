/**
 * Migration 0079, rehearsed against a REAL Postgres (PGlite, in-process)
 * before it is pointed at the live church database.
 *
 * Two things have to hold, and neither is provable by reading the SQL:
 *
 *  1. On a database holding mixed-case addresses it lowercases them and
 *     leaves everything else alone.
 *  2. On a database where two members' addresses differ only by case it
 *     REFUSES. Choosing which of two people's accounts survives is not a
 *     migration's decision, and silently collapsing them would take one
 *     member's follow-ups, consent records and Gift Aid declarations and
 *     attach them to somebody else.
 */
import { beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const DRIZZLE_DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
const NORMALISATION = '0079_normalise_member_emails.sql';

const migrationFiles = readdirSync(DRIZZLE_DIR)
  .filter((f) => f.endsWith('.sql'))
  .sort();

let pg: PGlite;
let branchId: string;

/** Everything up to, but not including, the migration under test. */
async function applyUpToNormalisation(db: PGlite): Promise<void> {
  for (const f of migrationFiles) {
    if (f === NORMALISATION) return;
    await db.exec(readFileSync(join(DRIZZLE_DIR, f), 'utf8'));
  }
  throw new Error(`${NORMALISATION} is not in ${DRIZZLE_DIR}`);
}

async function applyNormalisation(db: PGlite): Promise<void> {
  await db.exec(readFileSync(join(DRIZZLE_DIR, NORMALISATION), 'utf8'));
}

async function addMember(email: string): Promise<void> {
  await pg.query(
    `INSERT INTO members (first_name, last_name, email, password_hash, home_branch_id)
     VALUES ($1, $2, $3, $4, $5)`,
    ['Test', 'Member', email, 'x', branchId],
  );
}

beforeEach(async () => {
  pg = new PGlite();
  await pg.waitReady;
  await applyUpToNormalisation(pg);

  const region = await pg.query<{ id: string }>(
    `INSERT INTO regions (region_name, country) VALUES ('Test', 'United Kingdom') RETURNING id`,
  );
  const branch = await pg.query<{ id: string }>(
    `INSERT INTO branches (branch_name, branch_type, region_id) VALUES ('Reading', 'Main', $1) RETURNING id`,
    [region.rows[0]!.id],
  );
  branchId = branch.rows[0]!.id;
});

describe('0079, the state it is meant to fix', () => {
  it('the column alone lets two members hold one address in different cases', async () => {
    await addMember('Daniel@kharis.org');
    await addMember('daniel@kharis.org');
    const res = await pg.query<{ n: number }>(`SELECT count(*)::int AS n FROM members`);
    expect(res.rows[0]!.n).toBe(2);
  });
});

describe('0079 on a database with no case collisions', () => {
  it('lowercases and trims what is stored', async () => {
    await addMember('  Daniel.Bolarinwa@Kharis.ORG ');
    await addMember('ruth@kharis.org');
    await applyNormalisation(pg);

    const res = await pg.query<{ email: string }>(`SELECT email FROM members ORDER BY email`);
    expect(res.rows.map((r) => r.email)).toEqual([
      'daniel.bolarinwa@kharis.org',
      'ruth@kharis.org',
    ]);
  });

  it('refuses a new member whose address differs only by case', async () => {
    await addMember('daniel@kharis.org');
    await applyNormalisation(pg);

    await expect(addMember('Daniel@Kharis.org')).rejects.toThrow(/idx_members_email_lower|unique/i);
  });

  it('still accepts a genuinely different address', async () => {
    await addMember('daniel@kharis.org');
    await applyNormalisation(pg);
    await expect(addMember('ruth@kharis.org')).resolves.toBeUndefined();
  });
});

describe('0079 on a database that already holds a case collision', () => {
  it('refuses to run, and names the count rather than picking a winner', async () => {
    await addMember('Daniel@kharis.org');
    await addMember('daniel@kharis.org');

    await expect(applyNormalisation(pg)).rejects.toThrow(/Refusing to normalise: 1/);
  });

  it('changes nothing when it refuses', async () => {
    await addMember('Daniel@kharis.org');
    await addMember('daniel@kharis.org');
    await applyNormalisation(pg).catch(() => undefined);

    const res = await pg.query<{ email: string }>(`SELECT email FROM members ORDER BY email`);
    expect(res.rows.map((r) => r.email)).toEqual(['Daniel@kharis.org', 'daniel@kharis.org']);
  });
});
