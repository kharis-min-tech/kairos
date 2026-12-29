import { describe, expect, it } from 'vitest';
import type { Row } from './csv';
import {
  SHEET_COLUMNS,
  type FellowshipData,
  type LeadershipData,
  type Reference,
  type SheetSet,
} from './types';
import { validateFellowships, validateLeadership, type ValidationContext } from './validate';

const ref: Reference = {
  regions: new Map([['United Kingdom', 'United Kingdom']]),
  branches: new Map([
    ['Sample', { regionName: 'United Kingdom', branchType: 'Satellite' }],
    ['Coventry', { regionName: 'United Kingdom', branchType: 'Satellite' }],
    ['Nottingham', { regionName: 'United Kingdom', branchType: 'Satellite' }],
  ]),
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

const headersFor = (set: SheetSet) => {
  const headers: Record<string, string[]> = {};
  for (const [file, columns] of Object.entries(SHEET_COLUMNS[set])) headers[file] = [...columns];
  return headers;
};

const people = rows(
  { first_name: 'Ann', last_name: 'Lee', email: 'ann@x.io' },
  { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io' },
);

function leadershipSheet(overrides: Partial<Omit<LeadershipData, 'headers' | 'slug'>> = {}): LeadershipData {
  return {
    slug: 'sample',
    headers: headersFor('leadership'),
    branch: rows({ branch_name: 'Sample', region_name: 'United Kingdom', branch_type: 'Satellite' }),
    people,
    leadership: rows({ email: 'ann@x.io', leadership_role: 'Main Pastor', app_access: 'Branch System Admin' }),
    departments: rows({ department_name: 'Choir', lead_email: 'bob@x.io', deputy_email: 'ann@x.io' }),
    ...overrides,
  };
}

function fellowshipSheet(overrides: Partial<Omit<FellowshipData, 'headers' | 'slug'>> = {}): FellowshipData {
  return {
    slug: 'sample',
    headers: headersFor('fellowships'),
    branch: rows({ branch_name: 'Sample' }),
    people,
    fellowships: rows({ fellowship_name: 'Central', fellowship_type: 'K-Groups', leader_email: 'ann@x.io' }),
    ...overrides,
  };
}

const ctx: ValidationContext = { otherPeople: new Map(), otherPhones: new Map() };
const NOW = new Date('2026-12-13');
const leadershipMessages = (d: LeadershipData, c = ctx) =>
  validateLeadership(d, ref, c, NOW).filter((i) => i.severity === 'error').map((i) => i.message);
const fellowshipMessages = (d: FellowshipData, c = ctx) =>
  validateFellowships(d, ref, c, NOW).filter((i) => i.severity === 'error').map((i) => i.message);

describe('validateLeadership', () => {
  it('accepts a complete, consistent sheet', () => {
    expect(leadershipMessages(leadershipSheet())).toEqual([]);
  });

  it('requires an email for every person and rejects duplicates', () => {
    const d = leadershipSheet({
      people: rows(
        { first_name: 'Ann', last_name: 'Lee', email: '' },
        { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io' },
        { first_name: 'Bobby', last_name: 'Ray', email: 'BOB@x.io' },
      ),
      leadership: [],
      departments: [],
    });
    const m = leadershipMessages(d);
    expect(m.some((x) => x.includes('Email is required'))).toBe(true);
    expect(m.some((x) => x.includes('already listed on row 3'))).toBe(true);
  });

  it('flags a leader that is missing from the People tab', () => {
    const d = leadershipSheet({ departments: rows({ department_name: 'Choir', lead_email: 'ghost@x.io' }) });
    expect(leadershipMessages(d)).toContain('Lead ghost@x.io is not listed in the People tab. Add them there first.');
  });

  it('accepts a leader who is listed in another branch folder', () => {
    const d = leadershipSheet({ departments: rows({ department_name: 'Choir', lead_email: 'far@x.io' }) });
    const c = { ...ctx, otherPeople: new Map([['far@x.io', 'elsewhere']]) };
    expect(leadershipMessages(d, c)).toEqual([]);
  });

  it('rejects a person who is already listed in another branch', () => {
    const c = { ...ctx, otherPeople: new Map([['ann@x.io', 'elsewhere']]) };
    expect(leadershipMessages(leadershipSheet(), c).some((x) => x.includes('already listed under branch "elsewhere"'))).toBe(true);
  });

  it('allows only one Main Pastor', () => {
    const d = leadershipSheet({
      leadership: rows(
        { email: 'ann@x.io', leadership_role: 'Main Pastor' },
        { email: 'bob@x.io', leadership_role: 'Main Pastor' },
      ),
    });
    expect(leadershipMessages(d).some((x) => x.includes('2 Main Pastors'))).toBe(true);
  });

  it('suggests the master-list spelling for departments', () => {
    const d = leadershipSheet({ departments: rows({ department_name: 'choir' }) });
    expect(leadershipMessages(d)).toContain('Department "choir" is not spelled as in the master list - use "Choir"');
  });

  it('rejects the same person as lead and deputy, and duplicate departments', () => {
    const d = leadershipSheet({
      departments: rows(
        { department_name: 'Choir', lead_email: 'ann@x.io', deputy_email: 'ann@x.io' },
        { department_name: 'Choir' },
      ),
    });
    const m = leadershipMessages(d);
    expect(m.some((x) => x.includes('cannot be the same person'))).toBe(true);
    expect(m.some((x) => x.includes('is listed twice'))).toBe(true);
  });

  it('requires ISO dates and rejects under-16 leaders', () => {
    const d = leadershipSheet({
      people: rows(
        { first_name: 'Ann', last_name: 'Lee', email: 'ann@x.io', date_of_birth: '17/03/1980' },
        { first_name: 'Bob', last_name: 'Ray', email: 'bob@x.io', date_of_birth: '2015-01-01' },
      ),
    });
    const m = leadershipMessages(d);
    expect(m.some((x) => x.includes('not a valid date'))).toBe(true);
    expect(m.some((x) => x.includes('16 or over'))).toBe(true);
  });

  it('flags missing template columns', () => {
    const d = leadershipSheet();
    d.headers['people.csv'] = d.headers['people.csv']!.filter((h) => h !== 'email');
    expect(leadershipMessages(d).some((x) => x.includes('Column "email" is missing'))).toBe(true);
  });

  it('does not expect a fellowships.csv', () => {
    const d = leadershipSheet();
    expect(Object.keys(d.headers)).not.toContain('fellowships.csv');
    expect(leadershipMessages(d)).toEqual([]);
  });
});

describe('branch name (master branch list)', () => {
  it('suggests the right spelling for a misspelt branch', () => {
    const d = leadershipSheet({
      branch: rows({ branch_name: 'Coventy', region_name: 'United Kingdom', branch_type: 'Satellite' }),
    });
    expect(leadershipMessages(d)).toContain(
      'Branch "Coventy" is not spelled as in the master branch list - use "Coventry". Pick it from the dropdown.',
    );
  });

  it('rejects a branch that is not in the list at all', () => {
    const d = leadershipSheet({
      branch: rows({ branch_name: 'Atlantis', region_name: 'United Kingdom', branch_type: 'Satellite' }),
    });
    expect(leadershipMessages(d).some((x) => x.includes('Branch "Atlantis" is not in the master branch list'))).toBe(true);
  });

  it('suggests the listed spelling when only the case is wrong', () => {
    const d = fellowshipSheet({ branch: rows({ branch_name: 'nottingham' }) });
    expect(fellowshipMessages(d)).toContain(
      'Branch "nottingham" is not spelled as in the master branch list - use "Nottingham". Pick it from the dropdown.',
    );
  });

  it('only warns when region or type differ from the master list', () => {
    const d = leadershipSheet({
      branch: rows({ branch_name: 'Sample', region_name: 'United Kingdom', branch_type: 'Main' }),
    });
    const issues = validateLeadership(d, ref, ctx, NOW);
    expect(issues.filter((i) => i.severity === 'error')).toEqual([]);
    expect(issues.some((i) => i.severity === 'warning' && i.message.includes('differs from the master branch list'))).toBe(true);
  });
});

describe('validateFellowships', () => {
  it('accepts a complete, consistent sheet', () => {
    expect(fellowshipMessages(fellowshipSheet())).toEqual([]);
  });

  it('needs exactly one branch row', () => {
    expect(fellowshipMessages(fellowshipSheet({ branch: [] })).some((x) => x.includes('Branch tab is empty'))).toBe(true);
    const two = fellowshipSheet({ branch: rows({ branch_name: 'Sample' }, { branch_name: 'Coventry' }) });
    expect(fellowshipMessages(two)).toContain('The Branch tab must have exactly one row.');
  });

  it('requires a valid fellowship type, weekday and 24-hour time', () => {
    const d = fellowshipSheet({
      fellowships: rows(
        { fellowship_name: 'A', fellowship_type: '' },
        { fellowship_name: 'B', fellowship_type: 'K-Groups', meeting_day: 'Fri', meeting_time: '7pm' },
      ),
    });
    const m = fellowshipMessages(d);
    expect(m.some((x) => x.includes('Fellowship type is required'))).toBe(true);
    expect(m.some((x) => x.includes('Meeting day "Fri"'))).toBe(true);
    expect(m.some((x) => x.includes('Meeting time "7pm"'))).toBe(true);
  });

  it('rejects duplicate fellowships and the same leader and co-leader', () => {
    const d = fellowshipSheet({
      fellowships: rows(
        { fellowship_name: 'Central', fellowship_type: 'K-Groups', leader_email: 'ann@x.io', co_leader_email: 'ann@x.io' },
        { fellowship_name: 'central', fellowship_type: 'K-Groups' },
      ),
    });
    const m = fellowshipMessages(d);
    expect(m.some((x) => x.includes('cannot be the same person'))).toBe(true);
    expect(m.some((x) => x.includes('is listed twice'))).toBe(true);
  });

  it('flags a leader who is on no sheet', () => {
    const d = fellowshipSheet({
      fellowships: rows({ fellowship_name: 'Central', fellowship_type: 'K-Groups', leader_email: 'ghost@x.io' }),
    });
    expect(fellowshipMessages(d)).toContain('Leader ghost@x.io is not listed in the People tab. Add them there first.');
  });

  it('accepts a leader who is on the leadership sheet and lets them be listed again', () => {
    const d = fellowshipSheet({
      people: rows({ first_name: 'Cy', last_name: 'Doe', email: 'cy@x.io' }),
      fellowships: rows({ fellowship_name: 'Central', fellowship_type: 'K-Groups', leader_email: 'ann@x.io', co_leader_email: 'cy@x.io' }),
    });
    const c = { ...ctx, elsewhere: new Map([['ann@x.io', 'leadership/sample']]) };
    expect(fellowshipMessages(d, c)).toEqual([]);

    const listedAgain = { ...ctx, elsewhere: new Map([['ann@x.io', 'leadership/sample'], ['cy@x.io', 'leadership/sample']]) };
    expect(fellowshipMessages(d, listedAgain)).toEqual([]);
  });

  it('allows the same person and phone on both sheets but not a different person with that phone', () => {
    const d = fellowshipSheet({
      people: rows({ first_name: 'Ann', last_name: 'Lee', email: 'ann@x.io', phone: '07700 900001' }),
    });
    const same = { ...ctx, otherPhones: new Map([['07700900001', 'ann@x.io']]) };
    expect(fellowshipMessages(d, same)).toEqual([]);

    const clash = { ...ctx, otherPhones: new Map([['07700900001', 'someone@x.io']]) };
    expect(fellowshipMessages(d, clash).some((x) => x.includes('already used by someone@x.io'))).toBe(true);
  });

  it('flags missing template columns', () => {
    const d = fellowshipSheet();
    d.headers['fellowships.csv'] = d.headers['fellowships.csv']!.filter((h) => h !== 'leader_email');
    expect(fellowshipMessages(d).some((x) => x.includes('Column "leader_email" is missing'))).toBe(true);
  });
});
