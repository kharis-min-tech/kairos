import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it, expect } from 'vitest';
import { DB_ROLE_NAME_TO_FUNCTIONAL } from './grants';
import { ADMIN_DEPARTMENT, FOLLOW_UP_TEAM_DEPARTMENT } from './department-names';

// ── What the migrations must create ────────────────────────
//
// Production is built from migrations alone — `seed.ts` never runs against it
// — and two catalogues decide what authority can exist at all: `roles` and
// `departments`. A name the code expects and no migration creates is not a
// crash. It is authority that cannot be granted, and nothing says so.
//
// It has already happened twice. `Branch System Admin` and `Safeguarding Lead`
// lived only in the seed until migration 0076, so a migrations-only production
// would have launched with no way to grant a role inside a branch and no way
// for a branch to have a safeguarding lead. The reverse happened too: Worship
// Lead, Youth Coordinator, Media Team and Welcome Team were seeded, granted,
// and conferred nothing, because `resolveGrants` skips a role name it cannot
// map. All four were dropped on 24/12/2026.
//
// These tests read the .sql files rather than a database on purpose: they must
// fail in CI, before a deploy, not after one.

/** Walk up from this file to the repo root — the directory holding the drizzle folder. */
function drizzleDir(): string {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 12; i += 1) {
    const candidate = path.join(dir, 'packages', 'database', 'drizzle');
    if (fs.existsSync(candidate)) return candidate;
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error('Could not locate packages/database/drizzle from catalogue-invariants.test.ts');
}

function unquote(raw: string): string {
  return raw.replace(/''/g, "'");
}

/**
 * The first column of every row an `INSERT INTO <table>` writes, across every
 * migration, keyed by file.
 *
 * Scoped to INSERT statements deliberately. 0076 and 0077 also list their
 * expected names inside `DO $$ ... $$` assertion blocks; counting those would
 * let this test pass on an assertion rather than on the insert, which is the
 * one way it could be worthless.
 *
 * Handles both shapes the migrations use:
 *   INSERT INTO t (...) VALUES ('A', '...'), ('B', '...');
 *   INSERT INTO t (...) SELECT 'A', '...' WHERE NOT EXISTS (...);
 *   INSERT INTO t (...) SELECT v.x FROM (VALUES ('A', '...')) AS v(...);
 */
function firstColumnOfInserts(table: string): Map<string, string[]> {
  const dir = drizzleDir();
  const byFile = new Map<string, string[]>();
  const statementRe = new RegExp(`INSERT\\s+INTO\\s+${table}\\b[\\s\\S]*?;`, 'gi');

  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
    const sql = fs.readFileSync(path.join(dir, file), 'utf8');
    const names: string[] = [];

    for (const statement of sql.match(statementRe) ?? []) {
      const valuesAt = statement.toUpperCase().lastIndexOf('VALUES');
      if (valuesAt !== -1) {
        // Row-literal form. Each row opens with '(' and its first element is
        // the name — true of the bare VALUES list and of `FROM (VALUES ...)`.
        for (const m of statement.slice(valuesAt).matchAll(/\(\s*'((?:[^']|'')*)'/g)) {
          names.push(unquote(m[1]!));
        }
      } else {
        const selectAt = statement.toUpperCase().indexOf('SELECT');
        if (selectAt === -1) continue;
        const m = statement.slice(selectAt + 'SELECT'.length).match(/\s*'((?:[^']|'')*)'/);
        if (m) names.push(unquote(m[1]!));
      }
    }

    if (names.length > 0) byFile.set(file, names);
  }

  return byFile;
}

describe('role catalogue', () => {
  const insertedBy = firstColumnOfInserts('roles');
  const inserted = new Set([...insertedBy.values()].flat());
  const mapped = Object.keys(DB_ROLE_NAME_TO_FUNCTIONAL);

  it('finds role inserts in the migrations at all', () => {
    // Guards the parser. If the regex stops matching, every assertion below
    // either fails for the wrong reason or passes vacuously.
    expect(insertedBy.size).toBeGreaterThan(0);
    expect(inserted.size).toBeGreaterThan(0);
  });

  it.each(Object.keys(DB_ROLE_NAME_TO_FUNCTIONAL))(
    '%s is created by a migration, not only by the seed',
    (roleName) => {
      expect(inserted.has(roleName)).toBe(true);
    },
  );

  it('inserts no role the API cannot resolve', () => {
    // The converse. A role in the database that `resolveGrants` does not know
    // is authority that reads as given and is not: the member_roles row is
    // written and the grant is skipped.
    const unmapped = [...inserted].filter((name) => !(name in DB_ROLE_NAME_TO_FUNCTIONAL));
    expect(unmapped).toEqual([]);
  });

  it('is the twelve roles production carries, exactly', () => {
    // A count as well as a set, so adding a role to the map without a
    // migration — or the reverse — fails here even if the lists above are
    // adjusted to match each other.
    expect(mapped.length).toBe(12);
    expect([...inserted].sort()).toEqual([...mapped].sort());
  });
});

describe('department catalogue', () => {
  const insertedBy = firstColumnOfInserts('departments');
  const inserted = [...insertedBy.values()].flat();
  const insertedSet = new Set(inserted);

  it('finds department inserts in the migrations at all', () => {
    expect(insertedBy.size).toBeGreaterThan(0);
    expect(inserted.length).toBeGreaterThan(0);
  });

  it('creates the Admin department the Branch Data Admin derivation needs', () => {
    // `auth/service.ts` reads the lead and deputy of this department as Branch
    // Data Admin with no role grant. Without the catalogue row no branch can
    // open the department, so no branch has a data admin, nobody can take a
    // register and nobody can capture a first-timer.
    expect(insertedSet.has(ADMIN_DEPARTMENT)).toBe(true);
  });

  it('creates the follow-up department the branch queue joins on', () => {
    // `followups/assignments-service.ts` joins on this exact name to decide who
    // may assign on the branch follow-up queue.
    expect(insertedSet.has(FOLLOW_UP_TEAM_DEPARTMENT)).toBe(true);
  });

  it('creates the follow-up department exactly once', () => {
    // 0052 created it and 0077 must not create it again. Two rows and the join
    // stops identifying one department.
    const occurrences = inserted.filter((n) => n === FOLLOW_UP_TEAM_DEPARTMENT);
    expect(occurrences).toHaveLength(1);
  });

  it('never creates a second, near-identical follow-up department', () => {
    // The church's own list said "Follow Up". Seeded as written it would sit
    // beside the name the code reads, and whoever leads it would be refused
    // with no explanation. Migration 0077 skips it; this is the guard against
    // a later list putting it back.
    const lookalikes = inserted.filter(
      (name) =>
        name !== FOLLOW_UP_TEAM_DEPARTMENT &&
        name.toLowerCase().replace(/[^a-z]/g, '').startsWith('followup'),
    );
    expect(lookalikes).toEqual([]);
  });

  it('creates no duplicate department name', () => {
    const seen = new Map<string, number>();
    for (const name of inserted) seen.set(name, (seen.get(name) ?? 0) + 1);
    expect([...seen.entries()].filter(([, n]) => n > 1)).toEqual([]);
  });

  it('is the 38 departments the church asked for', () => {
    // 37 from migration 0077 plus Follow-Up Team from 0052. A branch runs only
    // what somebody opens there, so the catalogue being generous is the design.
    expect(insertedSet.size).toBe(38);
  });
});
