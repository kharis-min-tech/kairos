import type { Row } from './csv';
import {
  SHEET_COLUMNS,
  type FellowshipData,
  type Issue,
  type LeadershipData,
  type Reference,
  type SheetData,
  type SheetSet,
} from './types';

export interface ValidationContext {
  /**
   * email -> folder slug for people listed in OTHER folders of the SAME set.
   * Listing someone twice is an error; they can still be referenced by email.
   */
  otherPeople: Map<string, string>;
  /** phone -> email for people in every other folder of both sets. */
  otherPhones: Map<string, string>;
  /**
   * email -> label for people listed in the OTHER set. They can be referenced
   * and listed again (the loader merges people by email). Used by the
   * fellowships sheet so a leader already on the leadership sheet resolves.
   */
  elsewhere?: Map<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ()-]{5,18}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const GENDERS = ['Male', 'Female'];
const BRANCH_LIST_FILE = 'database/legacy_data_load/groups/branches.csv';

export function normaliseEmail(value: string): string {
  return value.trim().toLowerCase();
}

function parseIsoDate(value: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const d = new Date(`${value}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value ? null : d;
}

function ageOn(dob: Date, now: Date): number {
  let age = now.getUTCFullYear() - dob.getUTCFullYear();
  const m = now.getUTCMonth() - dob.getUTCMonth();
  if (m < 0 || (m === 0 && now.getUTCDate() < dob.getUTCDate())) age--;
  return age;
}

function editDistance(a: string, b: string): number {
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1));
    }
    prev = cur;
  }
  return prev[b.length]!;
}

/** Case-insensitive match first, then the nearest spelling (a typo or two away). */
function closest(value: string, options: Iterable<string>): string | undefined {
  const lower = value.toLowerCase();
  let best: string | undefined;
  let bestDistance = Infinity;
  for (const o of options) {
    if (o.toLowerCase() === lower) return o;
    const d = editDistance(lower, o.toLowerCase());
    if (d < bestDistance) {
      best = o;
      bestDistance = d;
    }
  }
  return bestDistance <= Math.min(3, Math.max(1, Math.floor(value.length / 4))) ? best : undefined;
}

function createChecks() {
  const issues: Issue[] = [];
  const add = (severity: Issue['severity'], file: string, line: number, message: string, field?: string) =>
    issues.push({ severity, file, line, message, ...(field ? { field } : {}) });
  const error = (file: string, line: number, message: string, field?: string) =>
    add('error', file, line, message, field);
  const warn = (file: string, line: number, message: string, field?: string) =>
    add('warning', file, line, message, field);

  const requireCell = (file: string, row: Row, field: string, label: string): string => {
    const value = row.v[field] ?? '';
    if (value === '') error(file, row.line, `${label} is required`, field);
    return value;
  };

  const checkDate = (file: string, row: Row, field: string, label: string): Date | null => {
    const value = row.v[field] ?? '';
    if (value === '') return null;
    const d = parseIsoDate(value);
    if (!d) error(file, row.line, `${label} "${value}" is not a valid date (use YYYY-MM-DD, e.g. 2024-03-17)`, field);
    return d;
  };

  const checkEmail = (file: string, row: Row, field: string, label: string): string => {
    const value = normaliseEmail(row.v[field] ?? '');
    if (value !== '' && !EMAIL_RE.test(value)) {
      error(file, row.line, `${label} "${row.v[field]}" does not look like an email address`, field);
    }
    return value;
  };

  const checkPhone = (file: string, row: Row, field: string, label: string) => {
    const value = row.v[field] ?? '';
    if (value !== '' && !PHONE_RE.test(value)) {
      error(file, row.line, `${label} "${value}" does not look like a phone number (digits, spaces, + - ( ) only; keep the leading 0)`, field);
    }
  };

  return { issues, error, warn, requireCell, checkDate, checkEmail, checkPhone };
}

type Checks = ReturnType<typeof createChecks>;

function checkColumns(set: SheetSet, data: SheetData, { error }: Checks) {
  const files = SHEET_COLUMNS[set] as Record<string, readonly string[]>;
  for (const [file, columns] of Object.entries(files)) {
    for (const col of columns) {
      if (!(data.headers[file] ?? []).includes(col)) {
        error(file, 1, `Column "${col}" is missing. Do not rename or delete columns in the template.`);
      }
    }
  }
}

/** Branch name must be spelled exactly as in the master branch list. */
function checkBranchName(row: Row, ref: Reference, { error, requireCell }: Checks): string {
  const name = requireCell('branch.csv', row, 'branch_name', 'Branch name');
  if (name !== '' && !ref.branches.has(name)) {
    const hint = closest(name, ref.branches.keys());
    error(
      'branch.csv',
      row.line,
      hint
        ? `Branch "${name}" is not spelled as in the master branch list - use "${hint}". Pick it from the dropdown.`
        : `Branch "${name}" is not in the master branch list. Pick it from the dropdown, or ask the central team to add it to ${BRANCH_LIST_FILE}.`,
      'branch_name',
    );
  }
  return name;
}

function checkSingleBranchRow(data: SheetData, { error }: Checks, what: string) {
  if (data.branch.length === 0) {
    error('branch.csv', 2, `The Branch tab is empty. ${what}`);
  } else if (data.branch.length > 1) {
    error('branch.csv', data.branch[1]!.line, 'The Branch tab must have exactly one row.');
  }
}

function checkPeople(
  data: SheetData,
  ref: Reference,
  ctx: ValidationContext,
  now: Date,
  checks: Checks,
  useEmailIn: string,
): Map<string, number> {
  const { error, warn, requireCell, checkDate, checkEmail, checkPhone } = checks;
  const PEOPLE = 'people.csv';
  const localEmails = new Map<string, number>();
  const localPhones = new Map<string, string>();

  for (const row of data.people) {
    requireCell(PEOPLE, row, 'first_name', 'First name');
    requireCell(PEOPLE, row, 'last_name', 'Last name');
    const email = checkEmail(PEOPLE, row, 'email', 'Email');
    if (email === '') {
      error(PEOPLE, row.line, 'Email is required (it is the person\'s login and how they are linked to groups)', 'email');
    } else {
      const firstSeen = localEmails.get(email);
      if (firstSeen !== undefined) {
        error(PEOPLE, row.line, `${email} is already listed on row ${firstSeen}. List each person once.`, 'email');
      } else {
        localEmails.set(email, row.line);
      }
      const other = ctx.otherPeople.get(email);
      if (other) {
        error(PEOPLE, row.line, `${email} is already listed under branch "${other}". Leave them out here and just use their email in ${useEmailIn}.`, 'email');
      }
    }

    const gender = row.v['gender'] ?? '';
    if (gender !== '' && !GENDERS.includes(gender)) {
      error(PEOPLE, row.line, `Gender "${gender}" must be Male or Female (or left blank)`, 'gender');
    }
    const honorific = row.v['honorific'] ?? '';
    if (honorific !== '' && !ref.honorifics.has(honorific)) {
      warn(PEOPLE, row.line, `Title "${honorific}" is not in the usual list (${[...ref.honorifics].join(', ')}). It will be loaded as typed.`, 'honorific');
    }

    checkPhone(PEOPLE, row, 'phone', 'Phone');
    const phone = (row.v['phone'] ?? '').replace(/[\s()-]/g, '');
    if (phone !== '') {
      const owner = localPhones.get(phone) ?? ctx.otherPhones.get(phone);
      if (owner && owner !== email) {
        error(PEOPLE, row.line, `Phone ${row.v['phone']} is already used by ${owner}. Phone numbers must be unique.`, 'phone');
      } else if (!owner) {
        localPhones.set(phone, email || `row ${row.line}`);
      }
    }

    const dob = checkDate(PEOPLE, row, 'date_of_birth', 'Date of birth');
    if (dob) {
      const age = ageOn(dob, now);
      if (age < 16) error(PEOPLE, row.line, 'Leaders must be 16 or over (under-16s are treated as children in Kairos)', 'date_of_birth');
      else if (age < 18) warn(PEOPLE, row.line, 'This leader is under 18 - please confirm', 'date_of_birth');
    }
  }
  return localEmails;
}

/** Returns a checker for "email must be a person on the People tab (or listed elsewhere)". */
function personReference(localEmails: Map<string, number>, ctx: ValidationContext, checks: Checks) {
  const used = new Set<string>();
  const resolvable = (email: string) =>
    localEmails.has(email) || ctx.otherPeople.has(email) || (ctx.elsewhere?.has(email) ?? false);

  const check = (file: string, row: Row, field: string, label: string): string => {
    const email = checks.checkEmail(file, row, field, label);
    if (email === '') return '';
    used.add(email);
    if (!resolvable(email)) {
      checks.error(file, row.line, `${label} ${email} is not listed in the People tab. Add them there first.`, field);
    }
    return email;
  };
  return { check, used };
}

function warnUnusedPeople(
  data: SheetData,
  used: Set<string>,
  { warn }: Checks,
  what: string,
) {
  for (const row of data.people) {
    const email = normaliseEmail(row.v['email'] ?? '');
    if (email !== '' && !used.has(email)) {
      warn('people.csv', row.line, `${email} is listed but ${what}. They will still be created as a person.`);
    }
  }
}

export function validateLeadership(
  data: LeadershipData,
  ref: Reference,
  ctx: ValidationContext,
  now: Date = new Date(),
): Issue[] {
  const checks = createChecks();
  const { error, warn, requireCell, checkDate, checkEmail, checkPhone } = checks;

  checkColumns('leadership', data, checks);

  // ── branch.csv ───────────────────────────────────────────
  const BRANCH = 'branch.csv';
  checkSingleBranchRow(data, checks, 'Fill in one row for your branch.');
  for (const row of data.branch.slice(0, 1)) {
    const name = checkBranchName(row, ref, checks);
    const master = ref.branches.get(name);

    const region = requireCell(BRANCH, row, 'region_name', 'Region');
    if (region !== '' && !ref.regions.has(region)) {
      const hint = closest(region, ref.regions.keys());
      error(BRANCH, row.line, `Region "${region}" is not in the list${hint ? ` (did you mean "${hint}"?)` : ''}. Pick it from the dropdown.`, 'region_name');
    } else if (master && region !== '' && master.regionName !== '' && master.regionName !== region) {
      warn(BRANCH, row.line, `Region "${region}" differs from the master branch list ("${master.regionName}") - please check`, 'region_name');
    }
    const type = requireCell(BRANCH, row, 'branch_type', 'Branch type');
    if (type !== '' && !ref.branchTypes.has(type)) {
      error(BRANCH, row.line, `Branch type "${type}" is not in the list. Pick it from the dropdown.`, 'branch_type');
    } else if (master && type !== '' && master.branchType !== '' && master.branchType !== type) {
      warn(BRANCH, row.line, `Branch type "${type}" differs from the master branch list ("${master.branchType}") - please check`, 'branch_type');
    }
    checkEmail(BRANCH, row, 'email', 'Branch email');
    checkPhone(BRANCH, row, 'phone', 'Branch phone');
    checkDate(BRANCH, row, 'established_date', 'Established date');
  }

  const localEmails = checkPeople(data, ref, ctx, now, checks, 'Leadership/Departments');
  const people = personReference(localEmails, ctx, checks);

  // ── leadership.csv ───────────────────────────────────────
  const LEADERSHIP = 'leadership.csv';
  const seenLeadership = new Set<string>();
  let mainPastors = 0;
  for (const row of data.leadership) {
    const email = people.check(LEADERSHIP, row, 'email', 'Person');
    if ((row.v['email'] ?? '') === '') error(LEADERSHIP, row.line, 'Person is required', 'email');

    const role = row.v['leadership_role'] ?? '';
    const access = row.v['app_access'] ?? '';
    if (role !== '' && !ref.leadershipRoles.has(role)) {
      error(LEADERSHIP, row.line, `Leadership role "${role}" is not in the list. Pick it from the dropdown.`, 'leadership_role');
    }
    if (access !== '' && !ref.appAccess.has(access)) {
      error(LEADERSHIP, row.line, `App access "${access}" is not in the list. Pick it from the dropdown.`, 'app_access');
    }
    if (role === '' && (access === '' || access === 'None')) {
      warn(LEADERSHIP, row.line, 'This row has no leadership role and no app access, so nothing will be loaded for it');
    }
    if (role === 'Main Pastor') mainPastors++;
    const key = `${email}|${role}|${access}`;
    if (email !== '' && seenLeadership.has(key)) {
      error(LEADERSHIP, row.line, 'This exact row appears twice');
    }
    seenLeadership.add(key);
    checkDate(LEADERSHIP, row, 'start_date', 'Start date');
  }
  if (mainPastors > 1) {
    error(LEADERSHIP, 2, `The branch has ${mainPastors} Main Pastors. Only one person can be the Main Pastor (use Elder for others).`, 'leadership_role');
  }
  if (data.leadership.length > 0 && mainPastors === 0) {
    warn(LEADERSHIP, 2, 'No Main Pastor is listed for this branch');
  }

  // ── departments.csv ──────────────────────────────────────
  const DEPARTMENTS = 'departments.csv';
  const departmentNames = new Set(ref.departments.map((d) => d.name));
  const seenDepartments = new Set<string>();
  for (const row of data.departments) {
    const name = requireCell(DEPARTMENTS, row, 'department_name', 'Department name');
    if (name !== '') {
      if (seenDepartments.has(name.toLowerCase())) {
        error(DEPARTMENTS, row.line, `Department "${name}" is listed twice`, 'department_name');
      }
      seenDepartments.add(name.toLowerCase());

      if (!departmentNames.has(name)) {
        const hint = closest(name, departmentNames);
        error(
          DEPARTMENTS,
          row.line,
          hint
            ? `Department "${name}" is not spelled as in the master list - use "${hint}"`
            : `Department "${name}" is not in the master list. Pick it from the dropdown, or tell the central team so it can be added.`,
          'department_name',
        );
      }
    }

    const lead = people.check(DEPARTMENTS, row, 'lead_email', 'Lead');
    const deputy = people.check(DEPARTMENTS, row, 'deputy_email', 'Deputy');
    if (lead === '') warn(DEPARTMENTS, row.line, `Department "${name}" has no lead yet`, 'lead_email');
    else if (lead === deputy) {
      error(DEPARTMENTS, row.line, 'The lead and the deputy cannot be the same person', 'deputy_email');
    }
  }

  warnUnusedPeople(data, people.used, checks, 'has no leadership role or department');
  return checks.issues;
}

export function validateFellowships(
  data: FellowshipData,
  ref: Reference,
  ctx: ValidationContext,
  now: Date = new Date(),
): Issue[] {
  const checks = createChecks();
  const { error, warn, requireCell } = checks;

  checkColumns('fellowships', data, checks);

  // ── branch.csv (just the branch name) ────────────────────
  checkSingleBranchRow(data, checks, 'Pick your branch.');
  for (const row of data.branch.slice(0, 1)) checkBranchName(row, ref, checks);

  const localEmails = checkPeople(data, ref, ctx, now, checks, 'Fellowships');
  const people = personReference(localEmails, ctx, checks);

  // ── fellowships.csv ──────────────────────────────────────
  const FELLOWSHIPS = 'fellowships.csv';
  const seenFellowships = new Set<string>();
  for (const row of data.fellowships) {
    const name = requireCell(FELLOWSHIPS, row, 'fellowship_name', 'Fellowship name');
    if (name !== '') {
      if (seenFellowships.has(name.toLowerCase())) {
        error(FELLOWSHIPS, row.line, `Fellowship "${name}" is listed twice`, 'fellowship_name');
      }
      seenFellowships.add(name.toLowerCase());
    }

    const type = row.v['fellowship_type'] ?? '';
    if (type === '') error(FELLOWSHIPS, row.line, 'Fellowship type is required', 'fellowship_type');
    else if (!ref.fellowshipTypes.has(type)) {
      error(FELLOWSHIPS, row.line, `Fellowship type "${type}" is not in the list. Pick it from the dropdown.`, 'fellowship_type');
    }

    const day = row.v['meeting_day'] ?? '';
    if (day !== '' && !DAYS.includes(day)) {
      error(FELLOWSHIPS, row.line, `Meeting day "${day}" must be a weekday name such as Friday`, 'meeting_day');
    }
    const time = row.v['meeting_time'] ?? '';
    if (time !== '' && !TIME_RE.test(time)) {
      error(FELLOWSHIPS, row.line, `Meeting time "${time}" must be 24-hour HH:MM, e.g. 19:00`, 'meeting_time');
    }

    const leader = people.check(FELLOWSHIPS, row, 'leader_email', 'Leader');
    const coLeader = people.check(FELLOWSHIPS, row, 'co_leader_email', 'Co-leader');
    if (leader === '') warn(FELLOWSHIPS, row.line, `Fellowship "${name}" has no leader yet`, 'leader_email');
    else if (leader === coLeader) {
      error(FELLOWSHIPS, row.line, 'The leader and the co-leader cannot be the same person', 'co_leader_email');
    }
  }

  warnUnusedPeople(data, people.used, checks, 'does not lead a fellowship');
  return checks.issues;
}

export function formatIssues(slug: string, issues: Issue[]): string {
  if (issues.length === 0) return `  ${slug}: OK`;
  return issues
    .map((i) => `  ${slug} | ${i.file} row ${i.line} | ${i.severity.toUpperCase()}: ${i.message}`)
    .join('\n');
}
