import { describe, expect, it } from 'vitest';
import type { Row } from './csv';
import { SHEET_COLUMNS, type BranchData, type Reference, type SheetFile } from './types';
import { validateBranch } from './validate';

const ref: Reference = {
  regions: new Map([['United Kingdom', 'United Kingdom']]),
  branchTypes: new Set(['Main', 'Satellite']),
  leadershipRoles: new Set(['Main Pastor', 'Elder']),
  fellowshipTypes: new Set(['K-Groups']),
  appAccess: new Map([
    ['None', ''],
    ['Branch System Admin', 'Branch System Admin'],
  ]),
  authorityRoles: [],
  departments: [
    { name: 'Choir', description: '' },
    { name: 'Admin', description: '' },
  ],
  honorifics: new Set(['Pastor', 'Dr']),
};

const rows = (...items: Record<string, string>[]): Row[] =>
  items.map((v, i) => ({ line: i + 2, v }));

function sheet(overrides: Partial<Omit<BranchData, 'headers' | 'slug'>> = {}): BranchData {
  const headers = {} as Record<SheetFile, string[]>;
  for (const f of Object.keys(SHEET_COLUMNS) as SheetFile[]) headers[f] = [...SHEET_COLUMNS[f]];
  return {
    slug: 'sample',
    headers,
    branch: rows({ branch_name: 'Sample', region_name: 'United Kingdom', branch_type: 'Satellite' }),
    people: rows(
      { first_name: 'Ann', last_name: 'Lee', email: 'ann@x.io' },
      { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io' },
    ),
    leadership: rows({ email: 'ann@x.io', leadership_role: 'Main Pastor', app_access: 'Branch System Admin' }),
    fellowships: rows({ fellowship_name: 'Central', fellowship_type: 'K-Groups', leader_email: 'ann@x.io' }),
    departments: rows({ department_name: 'Choir', lead_email: 'bob@x.io', deputy_email: 'ann@x.io' }),
    ...overrides,
  };
}

const ctx = { otherPeople: new Map<string, string>(), otherPhones: new Map<string, string>() };
const errors = (d: BranchData, c = ctx) =>
  validateBranch(d, ref, c, new Date('2026-12-13')).filter((i) => i.severity === 'error');
const messages = (d: BranchData, c = ctx) => errors(d, c).map((i) => i.message);

describe('validateBranch', () => {
  it('accepts a complete, consistent sheet', () => {
    expect(errors(sheet())).toEqual([]);
  });

  it('requires an email for every person and rejects duplicates', () => {
    const d = sheet({
      people: rows(
        { first_name: 'Ann', last_name: 'Lee', email: '' },
        { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io' },
        { first_name: 'Bobby', last_name: 'Ray', email: 'BOB@x.io' },
      ),
      leadership: [],
      fellowships: [],
      departments: [],
    });
    const m = messages(d);
    expect(m.some((x) => x.includes('Email is required'))).toBe(true);
    expect(m.some((x) => x.includes('already listed on row 3'))).toBe(true);
  });

  it('flags a leader that is missing from the People tab', () => {
    const d = sheet({ departments: rows({ department_name: 'Choir', lead_email: 'ghost@x.io' }) });
    expect(messages(d)).toContain('Lead ghost@x.io is not listed in the People tab. Add them there first.');
  });

  it('accepts a leader who is listed in another branch folder', () => {
    const d = sheet({ departments: rows({ department_name: 'Choir', lead_email: 'far@x.io' }) });
    const c = { ...ctx, otherPeople: new Map([['far@x.io', 'elsewhere']]) };
    expect(errors(d, c)).toEqual([]);
  });

  it('rejects a person who is already listed in another branch', () => {
    const c = { ...ctx, otherPeople: new Map([['ann@x.io', 'elsewhere']]) };
    expect(messages(sheet(), c).some((x) => x.includes('already listed under branch "elsewhere"'))).toBe(true);
  });

  it('allows only one Main Pastor', () => {
    const d = sheet({
      leadership: rows(
        { email: 'ann@x.io', leadership_role: 'Main Pastor' },
        { email: 'bob@x.io', leadership_role: 'Main Pastor' },
      ),
    });
    expect(messages(d).some((x) => x.includes('2 Main Pastors'))).toBe(true);
  });

  it('suggests the master-list spelling for departments', () => {
    const d = sheet({ departments: rows({ department_name: 'choir' }) });
    expect(messages(d)).toContain('Department "choir" is not spelled as in the master list - use "Choir"');
  });

  it('requires a valid fellowship type, weekday and 24-hour time', () => {
    const d = sheet({
      fellowships: rows(
        { fellowship_name: 'A', fellowship_type: '' },
        { fellowship_name: 'B', fellowship_type: 'K-Groups', meeting_day: 'Fri', meeting_time: '7pm' },
      ),
    });
    const m = messages(d);
    expect(m.some((x) => x.includes('Fellowship type is required'))).toBe(true);
    expect(m.some((x) => x.includes('Meeting day "Fri"'))).toBe(true);
    expect(m.some((x) => x.includes('Meeting time "7pm"'))).toBe(true);
  });

  it('rejects the same person as lead and deputy, and duplicate departments', () => {
    const d = sheet({
      departments: rows(
        { department_name: 'Choir', lead_email: 'ann@x.io', deputy_email: 'ann@x.io' },
        { department_name: 'Choir' },
      ),
    });
    const m = messages(d);
    expect(m.some((x) => x.includes('cannot be the same person'))).toBe(true);
    expect(m.some((x) => x.includes('is listed twice'))).toBe(true);
  });

  it('requires ISO dates and rejects under-16 leaders', () => {
    const d = sheet({
      people: rows(
        { first_name: 'Ann', last_name: 'Lee', email: 'ann@x.io', date_of_birth: '17/03/1980' },
        { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io', date_of_birth: '2015-01-01' },
      ),
    });
    const m = messages(d);
    expect(m.some((x) => x.includes('not a valid date'))).toBe(true);
    expect(m.some((x) => x.includes('16 or over'))).toBe(true);
  });

  it('flags missing template columns', () => {
    const d = sheet();
    d.headers['people.csv'] = d.headers['people.csv'].filter((h) => h !== 'email');
    expect(messages(d).some((x) => x.includes('Column "email" is missing'))).toBe(true);
  });
});
