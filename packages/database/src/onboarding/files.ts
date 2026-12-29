import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseTable } from './csv';
import {
  SHEET_COLUMNS,
  type FellowshipData,
  type LeadershipData,
  type Reference,
  type SheetSet,
} from './types';

function table(path: string) {
  return parseTable(readFileSync(path, 'utf8'));
}

/**
 * @param dir reference folder (database/onboarding/reference)
 * @param branchesFile master branch list; its branch_name column feeds the
 *   branch dropdown and is what the validator checks branch names against
 */
export function readReference(dir: string, branchesFile: string): Reference {
  const t = (name: string) => table(join(dir, name)).rows.map((r) => r.v);

  if (!existsSync(branchesFile)) {
    throw new Error(`Master branch list not found: ${branchesFile}`);
  }
  const branchRows = table(branchesFile).rows.map((r) => r.v).filter((r) => (r['branch_name'] ?? '') !== '');

  return {
    regions: new Map(t('regions.csv').map((r) => [r['region_name']!, r['country']!])),
    branches: new Map(
      branchRows.map((r) => [
        r['branch_name']!,
        { regionName: r['region_name'] ?? '', branchType: r['branch_type'] ?? '' },
      ]),
    ),
    branchTypes: new Set(t('branch_types.csv').map((r) => r['branch_type']!)),
    leadershipRoles: new Set(t('leadership_roles.csv').map((r) => r['leadership_role']!)),
    fellowshipTypes: new Set(t('fellowship_types.csv').map((r) => r['fellowship_type']!)),
    appAccess: new Map(t('app_access.csv').map((r) => [r['app_access']!, r['db_role_name'] ?? ''])),
    authorityRoles: t('authority_roles.csv').map((r) => ({
      roleName: r['role_name']!,
      scopeKind: r['scope_kind']!,
      description: r['description'] ?? '',
    })),
    departments: t('departments.csv').map((r) => ({
      name: r['department_name']!,
      description: r['description'] ?? '',
    })),
    honorifics: new Set(t('honorifics.csv').map((r) => r['honorific']!)),
  };
}

/** Folder names under branches/ or fellowships/ (skipping hidden and "_" folders). */
export function listBranchSlugs(setDir: string): string[] {
  if (!existsSync(setDir)) return [];
  return readdirSync(setDir)
    .filter((n) => !n.startsWith('.') && !n.startsWith('_'))
    .filter((n) => statSync(join(setDir, n)).isDirectory())
    .sort();
}

function readSet(set: SheetSet, setDir: string, slug: string) {
  const dir = join(setDir, slug);
  const headers: Record<string, string[]> = {};
  const rows: Record<string, ReturnType<typeof table>['rows']> = {};

  for (const f of Object.keys(SHEET_COLUMNS[set])) {
    const path = join(dir, f);
    if (!existsSync(path)) {
      throw new Error(`Branch "${slug}" is missing ${f} (${path})`);
    }
    const t = table(path);
    headers[f] = t.headers;
    rows[f] = t.rows;
  }
  return { slug, headers, rows };
}

export function readLeadership(setDir: string, slug: string): LeadershipData {
  const { headers, rows } = readSet('leadership', setDir, slug);
  return {
    slug,
    branch: rows['branch.csv']!,
    people: rows['people.csv']!,
    leadership: rows['leadership.csv']!,
    departments: rows['departments.csv']!,
    headers,
  };
}

export function readFellowships(setDir: string, slug: string): FellowshipData {
  const { headers, rows } = readSet('fellowships', setDir, slug);
  return {
    slug,
    branch: rows['branch.csv']!,
    people: rows['people.csv']!,
    fellowships: rows['fellowships.csv']!,
    headers,
  };
}
