/**
 * Generates the Google Apps Script that builds a branch onboarding sheet.
 *
 * The dropdown lists come from database/onboarding/reference/*.csv, so the
 * template can never drift from what the validator and loader accept.
 *
 * Usage (from packages/database):
 *   npm run onboard:build-template
 *   npm run onboard:build-template -- --check   # fail if the committed file is stale
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readReference } from './onboarding/files';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../../../database/onboarding');
const templatePath = join(dir, 'template/BuildOnboardingSheet.template.gs');
const outputPath = join(dir, 'template/BuildOnboardingSheet.gs');

const ref = readReference(join(dir, 'reference'));

const lists = {
  regions: [...ref.regions.keys()],
  branchTypes: [...ref.branchTypes],
  leadershipRoles: [...ref.leadershipRoles],
  appAccess: [...ref.appAccess.keys()],
  honorifics: [...ref.honorifics],
  fellowshipTypes: [...ref.fellowshipTypes],
  departments: ref.departments.map((d) => d.name).sort((a, b) => a.localeCompare(b)),
  days: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'],
  genders: ['Male', 'Female'],
};

const template = readFileSync(templatePath, 'utf8');
if (!template.includes('/*__REFERENCE__*/')) {
  throw new Error('Placeholder /*__REFERENCE__*/ not found in the template');
}
const output = template.replace('/*__REFERENCE__*/ {}', JSON.stringify(lists, null, 2));

if (process.argv.includes('--check')) {
  const current = readFileSync(outputPath, 'utf8');
  if (current !== output) {
    console.error('BuildOnboardingSheet.gs is out of date. Run: npm run onboard:build-template');
    process.exit(1);
  }
  console.log('BuildOnboardingSheet.gs is up to date');
} else {
  writeFileSync(outputPath, output);
  console.log(`Wrote ${outputPath}`);
}
