/**
 * Branch onboarding: validate and load the data captured per branch.
 *
 * Each branch has two Google Sheets that are collected and loaded separately:
 *   leadership   Branch, People, Leadership, Departments -> onboarding/branches/<slug>/
 *   fellowships  Branch, People, Fellowships             -> onboarding/fellowships/<slug>/
 * Load the leadership sheet first: it creates the branch the fellowships hang off.
 *
 * Usage (from packages/database):
 *   npm run onboard:validate                           # both sets, every branch
 *   npm run onboard:validate -- --set fellowships      # one set
 *   npm run onboard:validate -- --branch coventry      # one branch
 *   npm run onboard:load -- --dry-run                  # leadership, rolled back
 *   npm run onboard:load -- --branch coventry          # leadership, committed
 *   npm run onboard:load-fellowships -- --branch coventry
 *
 * Options:
 *   --set <leadership|fellowships|all>  Which sheets (validate: default all; load: default leadership)
 *   --branch <slug>      Folder name under the set's directory (repeatable)
 *   --dry-run            Run the whole load in a transaction, then roll it back
 *   --allow-remote       Required when DATABASE_URL is not localhost
 *   --dir <path>         Override the onboarding directory
 *   --branches-file <p>  Override the master branch list (database/legacy_data_load/groups/branches.csv)
 *
 * The load is idempotent: people are matched by email, branches by name +
 * region, groups by name + branch. Existing values are never overwritten, only
 * blanks are filled. Nothing is ever deleted.
 */
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDb } from './index';
import { listBranchSlugs, readFellowships, readLeadership, readReference } from './onboarding/files';
import { loadFellowships, loadLeadership, LoadError, type LoadReport } from './onboarding/load';
import { SHEET_FOLDER, SHEET_SETS, type FellowshipData, type Issue, type LeadershipData, type SheetSet } from './onboarding/types';
import { formatIssues, normaliseEmail, validateFellowships, validateLeadership, type ValidationContext } from './onboarding/validate';

const DEFAULT_URL = 'postgresql://kairos:kairos@localhost:5432/kairos';
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const defaultDir = join(repoRoot, 'database/onboarding');
const defaultBranchesFile = join(repoRoot, 'database/legacy_data_load/groups/branches.csv');

type SetChoice = SheetSet | 'all';

function parseArgs(argv: string[]) {
  const [command, ...rest] = argv;
  const branches: string[] = [];
  let set: SetChoice | undefined;
  let dryRun = false;
  let allowRemote = false;
  let dir = defaultDir;
  let branchesFile = defaultBranchesFile;
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (a === '--branch') branches.push(rest[++i] ?? '');
    else if (a === '--set') {
      const v = rest[++i] ?? '';
      if (v !== 'all' && !SHEET_SETS.includes(v as SheetSet)) throw new Error(`--set must be one of: ${[...SHEET_SETS, 'all'].join(', ')}`);
      set = v as SetChoice;
    } else if (a === '--dry-run') dryRun = true;
    else if (a === '--allow-remote') allowRemote = true;
    else if (a === '--dir') dir = resolve(rest[++i] ?? '');
    else if (a === '--branches-file') branchesFile = resolve(rest[++i] ?? '');
    else throw new Error(`Unknown option: ${a}`);
  }
  return { command, branches, set, dryRun, allowRemote, dir, branchesFile };
}

function usage(): never {
  console.error('Usage: onboard <validate|load> [--set leadership|fellowships|all] [--branch <slug>]... [--dry-run] [--allow-remote]');
  process.exit(2);
}

const cleanPhone = (v: string | undefined) => (v ?? '').replace(/[\s()-]/g, '');

interface AllData {
  leadership: LeadershipData[];
  fellowships: FellowshipData[];
}

/** Who else is on the other sheets, so references resolve and phone numbers stay unique. */
function contextFor(set: SheetSet, slug: string, all: AllData): ValidationContext {
  const otherPeople = new Map<string, string>();
  const otherPhones = new Map<string, string>();
  const elsewhere = new Map<string, string>();

  const folders: [SheetSet, (LeadershipData | FellowshipData)[]][] = [
    ['leadership', all.leadership],
    ['fellowships', all.fellowships],
  ];
  for (const [otherSet, list] of folders) {
    for (const other of list) {
      if (otherSet === set && other.slug === slug) continue;
      for (const p of other.people) {
        const email = normaliseEmail(p.v['email'] ?? '');
        if (email && otherSet === set) otherPeople.set(email, other.slug);
        // Leadership people can be referenced from a fellowships sheet. The
        // reverse is not allowed: leadership is loaded first.
        if (email && otherSet !== set && set === 'fellowships') elsewhere.set(email, `leadership/${other.slug}`);
        const phone = cleanPhone(p.v['phone']);
        if (phone) otherPhones.set(phone, email);
      }
    }
  }
  return { otherPeople, otherPhones, elsewhere };
}

function validateSet(set: SheetSet, selected: string[], all: AllData, ref: ReturnType<typeof readReference>) {
  let errors = 0;
  let warnings = 0;
  for (const slug of selected) {
    const ctx = contextFor(set, slug, all);
    const issues: Issue[] =
      set === 'leadership'
        ? validateLeadership(all.leadership.find((b) => b.slug === slug)!, ref, ctx)
        : validateFellowships(all.fellowships.find((b) => b.slug === slug)!, ref, ctx);
    console.log(formatIssues(`${set}/${slug}`, issues));
    errors += issues.filter((i) => i.severity === 'error').length;
    warnings += issues.filter((i) => i.severity === 'warning').length;
  }
  console.log(`\n${selected.length} ${set} sheet(s) checked: ${errors} error(s), ${warnings} warning(s)`);
  return errors;
}

function printReport(report: LoadReport, dryRun: boolean) {
  const tables = [...new Set([...Object.keys(report.created), ...Object.keys(report.updated)])].sort();
  console.log('\nTable'.padEnd(26) + 'created'.padStart(9) + 'updated'.padStart(9));
  for (const t of tables) {
    console.log(t.padEnd(25) + String(report.created[t] ?? 0).padStart(9) + String(report.updated[t] ?? 0).padStart(9));
  }
  if (tables.length === 0) console.log('(nothing to change - already loaded)');
  for (const w of report.warnings) console.log(`WARNING: ${w}`);
  console.log(dryRun ? '\nDry run complete - nothing was saved.' : '\nLoad committed.');
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.command !== 'validate' && args.command !== 'load') usage();

  const setChoice: SetChoice = args.set ?? (args.command === 'validate' ? 'all' : 'leadership');
  if (args.command === 'load' && setChoice === 'all') {
    throw new Error('Leadership and fellowship sheets are loaded separately. Use --set leadership or --set fellowships.');
  }
  const sets: SheetSet[] = setChoice === 'all' ? [...SHEET_SETS] : [setChoice];

  const ref = readReference(join(args.dir, 'reference'), args.branchesFile);
  const slugsBySet = {} as Record<SheetSet, string[]>;
  for (const set of SHEET_SETS) slugsBySet[set] = listBranchSlugs(join(args.dir, SHEET_FOLDER[set]));

  const all: AllData = {
    leadership: slugsBySet.leadership.map((s) => readLeadership(join(args.dir, SHEET_FOLDER.leadership), s)),
    fellowships: slugsBySet.fellowships.map((s) => readFellowships(join(args.dir, SHEET_FOLDER.fellowships), s)),
  };

  const selectedBySet = {} as Record<SheetSet, string[]>;
  for (const set of sets) {
    const selected = args.branches.length > 0 ? args.branches : slugsBySet[set];
    for (const s of selected) {
      if (!slugsBySet[set].includes(s)) {
        throw new Error(`No ${set} folder "${s}" under ${join(args.dir, SHEET_FOLDER[set])}`);
      }
    }
    selectedBySet[set] = selected;
  }

  if (sets.every((set) => selectedBySet[set].length === 0)) {
    console.log(`No sheet folders found under ${args.dir} (${sets.map((s) => SHEET_FOLDER[s]).join(', ')})`);
    return;
  }

  let errors = 0;
  for (const set of sets) {
    if (selectedBySet[set].length === 0) continue;
    console.log(`\n== ${set} ==`);
    errors += validateSet(set, selectedBySet[set], all, ref);
  }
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
  console.log(`\n${args.dryRun ? 'DRY RUN against' : 'Loading into'} ${host}/${new URL(url).pathname.slice(1)} (${setChoice})`);

  const opts = { dryRun: args.dryRun };
  const report =
    setChoice === 'leadership'
      ? await loadLeadership(db, ref, all.leadership.filter((b) => selectedBySet.leadership.includes(b.slug)), opts)
      : await loadFellowships(db, ref, all.fellowships.filter((b) => selectedBySet.fellowships.includes(b.slug)), opts);

  printReport(report, args.dryRun);
  process.exit(0);
}

main().catch((err) => {
  console.error(err instanceof LoadError ? `Load failed: ${err.message}` : err instanceof Error ? err.message : err);
  process.exit(1);
});
