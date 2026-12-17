import type { Row } from './csv';

/** Column contract between the Google Sheet template, the validator and the loader. */
export const SHEET_COLUMNS = {
  'branch.csv': [
    'branch_name',
    'region_name',
    'branch_type',
    'address',
    'city',
    'postal_code',
    'phone',
    'email',
    'established_date',
  ],
  'people.csv': [
    'first_name',
    'middle_name',
    'last_name',
    'honorific',
    'gender',
    'email',
    'phone',
    'date_of_birth',
  ],
  'leadership.csv': ['email', 'leadership_role', 'app_access', 'start_date'],
  'fellowships.csv': [
    'fellowship_name',
    'fellowship_type',
    'leader_email',
    'co_leader_email',
    'meeting_day',
    'meeting_time',
    'description',
  ],
  'departments.csv': ['department_name', 'lead_email', 'deputy_email', 'description'],
} as const;

export type SheetFile = keyof typeof SHEET_COLUMNS;

export interface BranchData {
  slug: string;
  branch: Row[];
  people: Row[];
  leadership: Row[];
  fellowships: Row[];
  departments: Row[];
  /** Headers actually present per file, so missing columns can be reported. */
  headers: Record<SheetFile, string[]>;
}

export interface AuthorityRole {
  roleName: string;
  scopeKind: string;
  description: string;
}

export interface Reference {
  /** region_name -> country */
  regions: Map<string, string>;
  branchTypes: Set<string>;
  leadershipRoles: Set<string>;
  fellowshipTypes: Set<string>;
  /** app_access label -> db role name ('' for "None") */
  appAccess: Map<string, string>;
  authorityRoles: AuthorityRole[];
  departments: { name: string; description: string }[];
  honorifics: Set<string>;
}

export interface Issue {
  severity: 'error' | 'warning';
  file: string;
  line: number;
  field?: string;
  message: string;
}
