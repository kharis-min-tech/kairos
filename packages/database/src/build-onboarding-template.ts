/**
 * Generates the Google Apps Scripts that build the branch onboarding sheets.
 *
 * Two sheets are produced from one template, one per set of data that is
 * collected and loaded separately:
 *   BuildLeadershipSheet.gs   Branch, People, Leadership, Departments
 *   BuildFellowshipSheet.gs   Branch, People, Fellowships
 *
 * The dropdown lists come from database/onboarding/reference/*.csv and the
 * master branch list (database/legacy_data_load/groups/branches.csv), so the
 * templates can never drift from what the validator and loader accept.
 *
 * Usage (from packages/database):
 *   npm run onboard:build-template
 *   npm run onboard:build-template -- --check   # fail if the committed files are stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReference } from './onboarding/files';
import type { SheetSet } from './onboarding/types';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '../../..');
const dir = join(repoRoot, 'database/onboarding');
const templatePath = join(dir, 'template/BuildOnboardingSheet.template.gs');

const OUTPUTS: Record<SheetSet, { file: string; title: string; folder: string }> = {
  leadership: { file: 'BuildLeadershipSheet.gs', title: 'branch leadership', folder: 'branches' },
  fellowships: { file: 'BuildFellowshipSheet.gs', title: 'branch fellowships', folder: 'fellowships' },
};

const byName = (a: string, b: string) => a.localeCompare(b);
const ref = readReference(join(dir, 'reference'), join(repoRoot, 'database/legacy_data_load/groups/branches.csv'));

const lists = {
  branches: [...ref.branches.keys()].sort(byName),
  regions: [...ref.regions.keys()],
  branchTypes: [...ref.branchTypes],
  leadershipRoles: [...ref.leadershipRoles],
  appAccess: [...ref.appAccess.keys()],
  honorifics: [...ref.honorifics],
  fellowshipTypes: [...ref.fellowshipTypes],
  departments: ref.departments.map((d) => d.name).sort(byName),
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  genders: ['Male', 'Female'],
};

const template = readFileSync(templatePath, 'utf8');
for (const placeholder of ['/*__REFERENCE__*/ {}', "/*__KIND__*/ 'leadership'"]) {
  if (!template.includes(placeholder)) throw new Error(`Placeholder ${placeholder} not found in the template`);
}

function render(kind: SheetSet): string {
  const { title, folder } = OUTPUTS[kind];
  return template
    .replace('/*__REFERENCE__*/ {}', JSON.stringify(lists, null, 2))
    .replace("/*__KIND__*/ 'leadership'", `'${kind}'`)
    .replace('__TITLE__', title)
    .replace('__FOLDER__', folder);
}

const check = process.argv.includes('--check');
let stale = false;
for (const kind of Object.keys(OUTPUTS) as SheetSet[]) {
  const outputPath = join(dir, 'template', OUTPUTS[kind].file);
  const output = render(kind);
  if (check) {
    let current = '';
    try {
      current = readFileSync(outputPath, 'utf8');
    } catch {
      // missing counts as stale
    }
    if (current !== output) {
      console.error(`${OUTPUTS[kind].file} is out of date.`);
      stale = true;
    } else {
      console.log(`${OUTPUTS[kind].file} is up to date`);
    }
  } else {
    writeFileSync(outputPath, output);
    console.log(`Wrote ${outputPath}`);
  }
}
if (stale) {
  console.error('Run: npm run onboard:build-template');
  process.exit(1);
}
