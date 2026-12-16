#!/usr/bin/env node
/**
 * Fails when `drizzle/meta/_journal.json` and the `.sql` files beside it
 * disagree.
 *
 * Why this exists: `drizzle-kit migrate` applies the journal, not the folder.
 * A migration file with no journal entry is skipped **and the migrator still
 * prints `[✓] migrations applied successfully!`**, so the only symptom is a
 * missing table or column discovered much later. We lost four migrations that
 * way (0071 to 0074) before anyone noticed, and 0073 arrived from another
 * branch with the same gap.
 *
 * It is easy to forget here because only 7 of the migrations have a
 * `meta/*_snapshot.json`, so `drizzle-kit generate` is not usable in this repo
 * and every migration is hand-written, journal entry included.
 *
 * Note the deploy path is different: `src/bootstrap.ts` reads the folder and
 * applies by file hash, ignoring the journal. So a gap breaks local
 * `db:fresh` and `drizzle-kit migrate` while staging and production stay
 * correct, which is exactly the shape of bug that survives for weeks.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const migrationsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'drizzle');
const journalPath = join(migrationsDir, 'meta', '_journal.json');

const problems = [];

const files = readdirSync(migrationsDir)
  .filter((f) => f.endsWith('.sql'))
  .sort();

let journal;
try {
  journal = JSON.parse(readFileSync(journalPath, 'utf8'));
} catch (err) {
  console.error(`Cannot read ${journalPath}: ${err.message}`);
  process.exit(1);
}

const entries = Array.isArray(journal.entries) ? journal.entries : [];
if (entries.length === 0) {
  problems.push('The journal has no entries at all, which cannot be right.');
}

const tags = entries.map((e) => e.tag);
const tagSet = new Set(tags);

// 1. The silent one: a file nobody journalled. `drizzle-kit migrate` skips it
//    and reports success.
for (const file of files) {
  const tag = file.replace(/\.sql$/, '');
  if (!tagSet.has(tag)) {
    problems.push(
      `${file} has no journal entry, so \`drizzle-kit migrate\` will skip it and still report success.`,
    );
  }
}

// 2. The loud one: an entry with no file. The migrator throws, so this is
//    caught in CI rather than in production, but it is still broken.
const fileSet = new Set(files);
for (const entry of entries) {
  if (!fileSet.has(`${entry.tag}.sql`)) {
    problems.push(`The journal lists "${entry.tag}" but ${entry.tag}.sql does not exist.`);
  }
}

// 3. A tag listed twice applies the same SQL twice.
const seen = new Set();
for (const tag of tags) {
  if (seen.has(tag)) problems.push(`"${tag}" appears in the journal more than once.`);
  seen.add(tag);
}

// 4. `idx` should match the array position. Drizzle writes it that way, and a
//    mismatch means a hand-inserted entry was numbered by eye.
entries.forEach((entry, position) => {
  if (entry.idx !== position) {
    problems.push(
      `Journal position ${position} holds "${entry.tag}" with idx ${entry.idx}. idx must equal the position.`,
    );
  }
});

// 5. The journal's array order IS the apply order, so an entry inserted at the
//    end for a file numbered in the middle applies out of sequence. Numeric
//    prefixes must not go backwards. Non-decreasing rather than strictly
//    ascending: 0003 and 0014 are each used by two migrations from early in
//    the project, which is untidy but applies in the right order.
let highest = -1;
let highestTag = '';
for (const entry of entries) {
  const number = Number.parseInt(entry.tag, 10);
  if (Number.isNaN(number)) {
    problems.push(`"${entry.tag}" does not start with a migration number.`);
    continue;
  }
  if (number < highest) {
    problems.push(
      `"${entry.tag}" is listed after "${highestTag}", so it would apply out of order.`,
    );
  } else {
    highest = number;
    highestTag = entry.tag;
  }
}

// 6. `when` must ascend. The migrator reads the highest `created_at` already
//    in `drizzle.__drizzle_migrations` ONCE, before the loop, then applies only
//    migrations dated above it. On a fresh database there is no such row, so
//    everything applies and the problem is invisible; on a database that has
//    already been migrated, anything dated below the high-water mark is
//    skipped and the migrator still prints success. Twenty entries (0034 to
//    0053) were hand-stamped on a ladder that overshot into 2027 and sat above
//    everything after them, which made `drizzle-kit migrate` apply nothing at
//    all on an existing database. Proved on a scratch database: 0 of 76
//    applied, "[✓] migrations applied successfully!".
let highestWhen = -1;
let highestWhenTag = '';
for (const entry of entries) {
  if (typeof entry.when !== 'number') {
    problems.push(`"${entry.tag}" has no numeric "when".`);
    continue;
  }
  if (entry.when <= highestWhen) {
    problems.push(
      `"${entry.tag}" is dated ${entry.when}, at or below "${highestWhenTag}" at ${highestWhen}. ` +
        `\`drizzle-kit migrate\` will skip it on any database already migrated past that date, and still report success.`,
    );
  } else {
    highestWhen = entry.when;
    highestWhenTag = entry.tag;
  }
}

if (problems.length > 0) {
  console.error(`Migration journal check failed (${problems.length}):\n`);
  for (const problem of problems) console.error(`  - ${problem}`);
  console.error(
    `\nThe journal lives at packages/database/drizzle/meta/_journal.json.` +
      `\nAn entry is { "idx": <position>, "version": "7", "when": <epoch ms>, "tag": "<file name without .sql>", "breakpoints": true }.` +
      `\nInsert it in migration-number order, not at the end, then renumber idx so each equals its position.`,
  );
  process.exit(1);
}

console.log(
  `Migration journal OK: ${files.length} files, ${entries.length} journal entries, all matched.`,
);
