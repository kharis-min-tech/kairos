import type { Row } from './csv';
import {
  SHEET_COLUMNS,
  type BranchData,
  type Issue,
  type Reference,
  type SheetFile,
} from './types';

export interface ValidationContext {
  /** email -> branch slug, for people listed in OTHER branch folders. */
  otherPeople: Map<string, string>;
  /** phone -> email, for people listed in OTHER branch folders. */
  otherPhones: Map<string, string>;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE_RE = /^\+?[0-9][0-9 ()-]{5,18}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const GENDERS = ['Male', 'Female'];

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

function closest(value: string, options: Iterable<string>): string | undefined {
  const lower = value.toLowerCase();
  for (const o of options) if (o.toLowerCase() === lower) return o;
  return undefined;
}

export function validateBranch(
  data: BranchData,
  ref: Reference,
  ctx: ValidationContext,
  now: Date = new Date(),
): Issue[] {
  const issues: Issue[] = [];
  const add = (
    severity: Issue['severity'],
    file: string,
    line: number,
    message: string,
    field?: string,
  ) => issues.push({ severity, file, line, message, ...(field ? { field } : {}) });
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

  // ── Missing columns ──────────────────────────────────────
  for (const file of Object.keys(SHEET_COLUMNS) as SheetFile[]) {
    for (const col of SHEET_COLUMNS[file]) {
      if (!data.headers[file].includes(col)) {
        error(file, 1, `Column "${col}" is missing. Do not rename or delete columns in the template.`);
      }
    }
  }

  // ── branch.csv ───────────────────────────────────────────
  const BRANCH = 'branch.csv';
  if (data.branch.length === 0) {
    error(BRANCH, 2, 'The Branch tab is empty. Fill in one row for your branch.');
  } else if (data.branch.length > 1) {
    error(BRANCH, data.branch[1]!.line, 'The Branch tab must have exactly one row.');
  }
  for (const row of data.branch.slice(0, 1)) {
    requireCell(BRANCH, row, 'branch_name', 'Branch name');
    const region = requireCell(BRANCH, row, 'region_name', 'Region');
    if (region !== '' && !ref.regions.has(region)) {
      const hint = closest(region, ref.regions.keys());
      error(BRANCH, row.line, `Region "${region}" is not in the list${hint ? ` (did you mean "${hint}"?)` : ''}. Pick it from the dropdown.`, 'region_name');
    }
    const type = requireCell(BRANCH, row, 'branch_type', 'Branch type');
    if (type !== '' && !ref.branchTypes.has(type)) {
      error(BRANCH, row.line, `Branch type "${type}" is not in the list. Pick it from the dropdown.`, 'branch_type');
    }
    checkEmail(BRANCH, row, 'email', 'Branch email');
    checkPhone(BRANCH, row, 'phone', 'Branch phone');
    checkDate(BRANCH, row, 'established_date', 'Established date');
  }

  // ── people.csv ───────────────────────────────────────────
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
        error(PEOPLE, row.line, `${email} is already listed under branch "${other}". Leave them out here and just use their email in Leadership/Groups.`, 'email');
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
      if (owner) {
        error(PEOPLE, row.line, `Phone ${row.v['phone']} is already used by ${owner}. Phone numbers must be unique.`, 'phone');
      } else {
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

  const resolvable = (email: string) => localEmails.has(email) || ctx.otherPeople.has(email);
  const used = new Set<string>();

  const checkPersonRef = (file: string, row: Row, field: string, label: string): string => {
    const email = checkEmail(file, row, field, label);
    if (email === '') return '';
    used.add(email);
    if (!resolvable(email)) {
      error(file, row.line, `${label} ${email} is not listed in the People tab. Add them there first.`, field);
    }
    return email;
  };

  // ── leadership.csv ───────────────────────────────────────
  const LEADERSHIP = 'leadership.csv';
  const seenLeadership = new Set<string>();
  let mainPastors = 0;
  for (const row of data.leadership) {
    const email = checkPersonRef(LEADERSHIP, row, 'email', 'Person');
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

    const leader = checkPersonRef(FELLOWSHIPS, row, 'leader_email', 'Leader');
    const coLeader = checkPersonRef(FELLOWSHIPS, row, 'co_leader_email', 'Co-leader');
    if (leader === '') warn(FELLOWSHIPS, row.line, `Fellowship "${name}" has no leader yet`, 'leader_email');
    else if (leader === coLeader) {
      error(FELLOWSHIPS, row.line, 'The leader and the co-leader cannot be the same person', 'co_leader_email');
    }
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

    const lead = checkPersonRef(DEPARTMENTS, row, 'lead_email', 'Lead');
    const deputy = checkPersonRef(DEPARTMENTS, row, 'deputy_email', 'Deputy');
    if (lead === '') warn(DEPARTMENTS, row.line, `Department "${name}" has no lead yet`, 'lead_email');
    else if (lead === deputy) {
      error(DEPARTMENTS, row.line, 'The lead and the deputy cannot be the same person', 'deputy_email');
    }
  }

  // ── People never referenced ──────────────────────────────
  for (const row of data.people) {
    const email = normaliseEmail(row.v['email'] ?? '');
    if (email !== '' && !used.has(email) && !data.leadership.some((l) => normaliseEmail(l.v['email'] ?? '') === email)) {
      warn(PEOPLE, row.line, `${email} is listed but has no leadership role or group. They will still be created as a person.`);
    }
  }

  return issues;
}

export function formatIssues(slug: string, issues: Issue[]): string {
  if (issues.length === 0) return `  ${slug}: OK`;
  return issues
    .map((i) => `  ${slug} | ${i.file} row ${i.line} | ${i.severity.toUpperCase()}: ${i.message}`)
    .join('\n');
}
