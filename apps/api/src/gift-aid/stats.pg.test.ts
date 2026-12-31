/**
 * The Gift Aid tally, against a REAL Postgres (PGlite, in-process).
 *
 * `service.test.ts` mocks the Drizzle chain, so it hands back whatever the
 * test provides and never executes a line of SQL. It cannot tell a working
 * `COUNT(*) FILTER (WHERE ...)` from one that fails at the database, and this
 * function is nothing but that aggregate: mocked, it would pass with the
 * query misspelled.
 *
 * So these run the real counts over real rows.
 */
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { drizzle } from 'drizzle-orm/pglite';
import type { Database } from '@kairos/database';
import type { AuthContext } from '@kairos/types';
import { CHURCH_SCOPE, FunctionalRole } from '@kairos/types';
import { getDeclarationStats } from './service';

const BRANCH_ID = '33333333-3333-3333-3333-333333333333';
const MEMBER_ID = '22222222-2222-2222-2222-222222222222';

const giftAidAdmin: AuthContext = {
  memberId: MEMBER_ID,
  email: 'finance@kharis.org',
  systemRole: 'member',
  branchId: BRANCH_ID,
  grants: [{ role: FunctionalRole.GiftAidAdmin, scope: CHURCH_SCOPE, branchId: BRANCH_ID }],
} as unknown as AuthContext;

let db: Database;
let pg: PGlite;

beforeAll(async () => {
  pg = new PGlite();
  // Only the columns the tally touches.
  await pg.exec(`
    CREATE TABLE gift_aid_declarations (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      member_id uuid,
      branch_id uuid,
      status varchar(20) NOT NULL DEFAULT 'active'
    );
  `);
  db = drizzle(pg) as unknown as Database;
});

beforeEach(async () => {
  await pg.exec('DELETE FROM gift_aid_declarations;');
});

async function seed(rows: { status: string; matched: boolean }[]) {
  for (const r of rows) {
    await pg.query('INSERT INTO gift_aid_declarations (member_id, status) VALUES ($1, $2)', [
      r.matched ? MEMBER_ID : null,
      r.status,
    ]);
  }
}

describe('getDeclarationStats against real Postgres', () => {
  it('counts an empty register as zeroes, not nulls', async () => {
    await expect(getDeclarationStats(db, giftAidAdmin)).resolves.toEqual({
      total: 0,
      active: 0,
      cancelled: 0,
      invalid: 0,
      unmatched: 0,
    });
  });

  it('splits the statuses and counts unmatched across all of them', async () => {
    await seed([
      { status: 'active', matched: true },
      { status: 'active', matched: false },
      { status: 'active', matched: false },
      { status: 'cancelled', matched: true },
      { status: 'invalid', matched: false },
    ]);

    await expect(getDeclarationStats(db, giftAidAdmin)).resolves.toEqual({
      total: 5,
      active: 3,
      cancelled: 1,
      invalid: 1,
      // Unmatched is a separate axis from status: one of these is `invalid`,
      // and it still counts. Were it a fourth status value this would be 2.
      unmatched: 3,
    });
  });

  it('returns numbers, not the strings a bigint COUNT would arrive as', async () => {
    await seed([{ status: 'active', matched: true }]);
    const stats = await getDeclarationStats(db, giftAidAdmin);
    // Without the ::int casts COUNT(*) comes back as a string and the page
    // renders "1" by luck, then concatenates on any arithmetic.
    expect(typeof stats.total).toBe('number');
    expect(typeof stats.unmatched).toBe('number');
    expect(stats.total + stats.active).toBe(2);
  });
});
