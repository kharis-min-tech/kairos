import type { Row } from './csv';

const PEOPLE_COLUMNS = [
  'first_name',
  'middle_name',
  'last_name',
  'honorific',
  'gender',
  'email',
  'phone',
  'date_of_birth',
] as const;

const FELLOWSHIP_COLUMNS = [
  'fellowship_name',
  'fellowship_type',
  'leader_email',
  'co_leader_email',
  'meeting_day',
  'meeting_time',
  'description',
] as const;

/**
 * Column contract between the Google Sheet templates, the validator and the
 * loader. There are two independent sheets per branch, collected and loaded
 * separately:
 *   leadership  -> database/onboarding/branches/<slug>/
 *   fellowships -> database/onboarding/fellowships/<slug>/
 */
export const SHEET_COLUMNS = {
  leadership: {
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
    'people.csv': PEOPLE_COLUMNS,
    'leadership.csv': ['email', 'leadership_role', 'app_access', 'start_date'],
    'departments.csv': ['department_name', 'lead_email', 'deputy_email', 'description'],
  },
  fellowships: {
    'branch.csv': ['branch_name'],
    'people.csv': PEOPLE_COLUMNS,
    'fellowships.csv': FELLOWSHIP_COLUMNS,
  },
} as const;

export type SheetSet = keyof typeof SHEET_COLUMNS;

export const SHEET_SETS = Object.keys(SHEET_COLUMNS) as SheetSet[];

/** Folder under database/onboarding that holds each set's exported CSVs. */
export const SHEET_FOLDER: Record<SheetSet, string> = {
  leadership: 'branches',
  fellowships: 'fellowships',
};

interface SheetBase {
  slug: string;
  branch: Row[];
  people: Row[];
  /** Headers actually present per file, so missing columns can be reported. */
  headers: Record<string, string[]>;
}

export interface LeadershipData extends SheetBase {
  leadership: Row[];
  departments: Row[];
}

export interface FellowshipData extends SheetBase {
  fellowships: Row[];
}

export type SheetData = LeadershipData | FellowshipData;

export interface AuthorityRole {
  roleName: string;
  scopeKind: string;
  description: string;
}

export interface MasterBranch {
  regionName: string;
  branchType: string;
}

export interface Reference {
  /** region_name -> country */
  regions: Map<string, string>;
  /** Master branch list (legacy_data_load/groups/branches.csv): branch_name -> details. */
  branches: Map<string, MasterBranch>;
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
