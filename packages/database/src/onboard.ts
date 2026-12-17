/**
 * Branch onboarding: validate and load leadership data captured per branch.
 *
 * Usage (from packages/database):
 *   npm run onboard:validate                       # all branches
 *   npm run onboard:validate -- --branch coventry  # one branch
 *   npm run onboard:load -- --dry-run              # everything, rolled back
 *   npm run onboard:load -- --branch coventry      # one branch, committed
 *
 * Options:
 *   --branch <slug>   Folder under database/onboarding/branches (repeatable)
 *   --dry-run         Run the whole load in a transaction, then roll it back
 *   --allow-remote    Required when DATABASE_URL is not localhost
 *   --dir <path>      Override the onboarding directory
 *
 * The load is idempotent: people are matched by email, branches by name +
 * region, groups by name + branch. Existing values are never overwritten, only
 * blanks are filled. Nothing is ever deleted.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './index';
import { listBranchSlugs, readBranch, readReference } from './onboarding/files';
import { loadOnboarding, LoadError } from './onboarding/load';
import { formatIssues, normaliseEmail, validateBranch } from './onboarding/validate';
import type { BranchData, Issue } from './onboarding/types';

const DEFAULT_URL = 'postgresql://kairos:kairos@localhost:5432/kairos';
const defaultDir = join(dirname(fileURLToPath(import.meta.url)), '../../../database/onboarding');

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const branches: string[] = [];
  let dryRun = false;
  let allowRemote = false;
  let dir = defaultDir;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--branch') branches.push(rest[++i] ?? '');
    else if (a === '--dry-run') dryRun = true;
    else if (a === '--allow-remote') allowRemote = true;
    else if (a === '--dir') dir = resolve(rest[++i] ?? '');
    else throw new Error(`Unknown option: ${a}`);
  }
  return { command, branches, dryRun, allowRemote, dir };
}

function usage(): never {
  console.error('Usage: onboard <validate|load> [--branch <slug>]... [--dry-run] [--allow-remote]');
  process.exit(2);
}

function validateAll(selected: string[], all: BranchData[], ref: ReturnType<typeof readReference>) {
  let errors = 0;
  let warnings = 0;
  for (const slug of selected) {
    const data = all.find((b) => b.slug === slug)!;
    const otherPeople = new Map<string, string>();
    const otherPhones = new Map<string, string>();
    for (const other of all) {
      if (other.slug === slug) continue;
      for (const p of other.people) {
        const email = normaliseEmail(p.v['email'] ?? '');
        if (email) otherPeople.set(email, other.slug);
        const phone = (p.v['phone'] ?? '').replace(/[\s()-]/g, '');
        if (phone) otherPhones.set(phone, email);
      }
    }
    const issues: Issue[] = validateBranch(data, ref, { otherPeople, otherPhones });
    console.log(formatIssues(slug, issues));
    errors += issues.filter((i) => i.severity === 'error').length;
    warnings += issues.filter((i) => i.severity === 'warning').length;
  }
  console.log(`\n${selected.length} branch(es) checked: ${errors} error(s), ${warnings} warning(s)`);
  return errors;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command !== 'validate' && args.command !== 'load') usage();

  const ref = readReference(join(args.dir, 'reference'));
  const branchesDir = join(args.dir, 'branches');
  const slugs = listBranchSlugs(branchesDir);
  const selected = args.branches.length > 0 ? args.branches : slugs;

  for (const s of selected) {
    if (!slugs.includes(s)) throw new Error(`No branch folder "${s}" under ${branchesDir}`);
  }
  if (selected.length === 0) {
    console.log(`No branch folders found under ${branchesDir}`);
    return;
  }

  const all = slugs.map((s) => readBranch(branchesDir, s));
  const errors = validateAll(selected, all, ref);
  if (errors > 0) {
    console.error('\nFix the errors above before loading.');
    process.exit(1);
  }
  if (args.command === 'validate') return;

  const url = process.env['DATABASE_URL'] ?? DEFAULT_URL;
  const host = new URL(url).hostname;
  const isLocal = host === 'localhost' || host === '127.0.0.1' || host === '::1';
  if (!isLocal && !args.allowRemote) {
    throw new Error(`DATABASE_URL points at ${host}, which is not local. Re-run with --allow-remote if this is intended.`);
  }

  const db = createDb(url, { postgresOptions: { max: 1 } });
  console.log(`\n${args.dryRun ? 'DRY RUN against' : 'Loading into'} ${host}/${new URL(url).pathname.slice(1)}`);

  const report = await loadOnboarding(
    db,
    ref,
    selected.map((s) => all.find((b) => b.slug === s)!),
    { dryRun: args.dryRun },
  );

  const tables = [...new Set([...Object.keys(report.created), ...Object.keys(report.updated)])].sort();
  console.log('\nTable'.padEnd(26) + 'created'.padStart(9) + 'updated'.padStart(9));
  for (const t of tables) {
    console.log(t.padEnd(25) + String(report.created[t] ?? 0).padStart(9) + String(report.updated[t] ?? 0).padStart(9));
  }
  if (tables.length === 0) console.log('(nothing to change - already loaded)');
  for (const w of report.warnings) console.log(`WARNING: ${w}`);
  console.log(args.dryRun ? '\nDry run complete - nothing was saved.' : '\nLoad committed.');
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof LoadError ? `Load failed: ${err.message}` : err instanceof Error ? err.message : err);
  process.exit(1);
});
