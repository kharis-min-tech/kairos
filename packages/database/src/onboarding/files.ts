import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { parseTable } from './csv';
import {
  SHEET_COLUMNS,
  type BranchData,
  type Reference,
  type SheetFile,
} from './types';

function table(path: string) {
  return parseTable(readFileSync(path, 'utf8'));
}

export function readReference(dir: string): Reference {
  const t = (name: string) => table(join(dir, name)).rows.map((r) => r.v);

  return {
    regions: new Map(t('regions.csv').map((r) => [r['region_name']!, r['country']!])),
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

/** Folder names under branches/ (skipping hidden and "_" folders such as _example). */
export function listBranchSlugs(branchesDir: string): string[] {
  if (!existsSync(branchesDir)) return [];
  return readdirSync(branchesDir)
    .filter((n) => !n.startsWith('.') && !n.startsWith('_'))
    .filter((n) => statSync(join(branchesDir, n)).isDirectory())
    .sort();
}

export function readBranch(branchesDir: string, slug: string): BranchData {
  const dir = join(branchesDir, slug);
  const files = Object.keys(SHEET_COLUMNS) as SheetFile[];
  const headers = {} as Record<SheetFile, string[]>;
  const rows = {} as Record<SheetFile, ReturnType<typeof table>['rows']>;

  for (const f of files) {
    const path = join(dir, f);
    if (!existsSync(path)) {
      throw new Error(`Branch "${slug}" is missing ${f} (${path})`);
    }
    const t = table(path);
    headers[f] = t.headers;
    rows[f] = t.rows;
  }

  return {
    slug,
    branch: rows['branch.csv'],
    people: rows['people.csv'],
    leadership: rows['leadership.csv'],
    fellowships: rows['fellowships.csv'],
    departments: rows['departments.csv'],
    headers,
  };
}
