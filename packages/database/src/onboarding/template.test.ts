import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { readReference } from './files';
import { SHEET_COLUMNS, SHEET_SETS } from './types';

const root = join(dirname(fileURLToPath(import.meta.url)), '../../../../database');
const templatePath = join(root, 'onboarding/template/BuildOnboardingSheet.template.gs');

interface Context {
  __tabsByKind?: Record<string, { file: string; columns: { key: string; type: string }[] }[]>;
}

function evaluate(): Required<Context>['__tabsByKind'] {
  const ctx: Context = {};
  runInNewContext(`${readFileSync(templatePath, 'utf8')}\n;this.__tabsByKind = TABS_BY_KIND;`, ctx);
  return ctx.__tabsByKind!;
}

describe('Google Sheet template', () => {
  it.each(SHEET_SETS)('%s sheet exports exactly the columns the validator and loader expect', (set) => {
    const exported = Object.fromEntries(evaluate()[set]!.map((t) => [t.file, t.columns.map((c) => c.key)]));
    expect(exported).toEqual(SHEET_COLUMNS[set]);
  });

  it('builds both sheets from the same People columns', () => {
    const tabs = evaluate();
    const columns = (set: string) => tabs[set]!.find((t) => t.file === 'people.csv')!.columns.map((c) => c.key);
    expect(columns('fellowships')).toEqual(columns('leadership'));
  });

  it('makes the branch name a dropdown on both sheets', () => {
    const tabs = evaluate();
    for (const set of SHEET_SETS) {
      const branchName = tabs[set]!.find((t) => t.file === 'branch.csv')!.columns.find((c) => c.key === 'branch_name');
      expect(branchName?.type).toBe('list:branches');
    }
  });
});

describe('master branch list', () => {
  it('is read from legacy_data_load/groups/branches.csv', () => {
    const ref = readReference(
      join(root, 'onboarding/reference'),
      join(root, 'legacy_data_load/groups/branches.csv'),
    );
    expect(ref.branches.has('London')).toBe(true);
    expect(ref.branches.has('Kharis Phase 2 London')).toBe(true);
    expect(ref.branches.get('Coventry')?.regionName).toBe('United Kingdom');
    // every region used by a listed branch must be a region the loader can resolve
    for (const [name, b] of ref.branches) {
      expect(ref.regions.has(b.regionName), `${name} uses unknown region "${b.regionName}"`).toBe(true);
    }
  });
});
