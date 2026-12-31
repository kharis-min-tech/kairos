/**
 * What the Team section says, to someone who may not see who is in it.
 *
 * The bug this covers was reported from the pilot: the departments LIST shows a
 * "4 members" badge, you tap through, and the department says "Team 0 — No
 * members recorded yet." Both numbers were working as designed, and together
 * they read as a broken tool.
 *
 * Three separate things were true at once:
 *   - `listBranchDepartments` computed `memberCount` with a plain SQL
 *     subquery and no capability filter, so the badge was always the real
 *     number.
 *   - `listDepartmentMembers` answered `[]` to a caller who is neither a
 *     member of the department nor a lead over it.
 *   - The screen took its Team count from `members.data.length`, so the
 *     withheld roster rendered as an empty one.
 *
 * The roster endpoint still answers `[]` — it has to, since the alternative is
 * a 403 on an ordinary browse. What changed is that the DETAIL response now
 * carries `memberCount` and `rosterAccess`, so the client can tell "empty" from
 * "withheld" and say which. These tests assert the copy rather than the
 * mechanism, because the complaint was about the copy.
 */
import { render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import DepartmentDetail from '../app/departments/[id]';

const DEPT_ID = 'bd-1';
const BRANCH = 'b-1';

const mockGet = jest.fn();
const mockMembersList = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'bd-1' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children, ...p }: { children?: React.ReactNode }) =>
      React.createElement(View, p, children),
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { LinearGradient: ({ children, ...p }: { children?: React.ReactNode }) =>
    React.createElement(View, p, children) };
});

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

jest.mock('@/components/member-picker-sheet', () => ({ MemberPickerSheet: () => null }));
jest.mock('@/components/department-apply-sheet', () => ({ DepartmentApplySheet: () => null }));

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { id: 'me', homeBranchId: 'b-1', systemRole: 'member' }, accessToken: null }),
}));

// A plain member: no grants, so no capability reaches this department.
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    systemRole: 'member' as const,
    grants: [],
    grantsOf: () => [],
    has: () => false,
  }),
  useRequireCapability: () => undefined,
  DIRECTORY_CAPABILITIES: [],
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    departments: {
      get: (...a: unknown[]) => mockGet(...a),
      members: {
        list: (...a: unknown[]) => mockMembersList(...a),
        add: jest.fn(),
        remove: jest.fn(),
      },
      joinRequests: {
        listMine: jest.fn(async () => ({ data: [] })),
        create: jest.fn(),
        withdraw: jest.fn(),
        respondToOffer: jest.fn(),
      },
      uniforms: { upcoming: jest.fn(async () => ({ data: [] })) },
    },
  },
}));

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <DepartmentDetail />
    </QueryClientProvider>,
  );
}

/** The detail response, as the API now shapes it. */
function detail(over: Record<string, unknown> = {}) {
  return {
    data: {
      id: DEPT_ID,
      branchId: BRANCH,
      branchName: 'Kharis London Central',
      departmentId: 'd-1',
      departmentName: 'Choir',
      iconKey: null,
      leadMemberId: 'someone-else',
      leadFirstName: 'Sarah',
      leadLastName: 'Williams',
      deputyMemberId: null,
      description: 'Sunday worship team',
      isActive: true,
      probationDays: 30,
      memberCount: 4,
      rosterAccess: 'none',
      ...over,
    },
  };
}

beforeEach(() => {
  jest.clearAllMocks();
  mockMembersList.mockResolvedValue({ data: [] });
});

describe('Department Team section — a member who has not joined', () => {
  it('reports the real team size instead of zero', async () => {
    mockGet.mockResolvedValue(detail());
    const { findByText } = renderScreen();

    // The number the list badge promised, not the length of a withheld array.
    await findByText('4');
  });

  it('says the list is visible once you join, not that nobody is on the team', async () => {
    mockGet.mockResolvedValue(detail());
    const { findByText, queryByText } = renderScreen();

    await findByText(/visible once you join/i);
    // The old copy, which contradicted the badge on the previous screen.
    expect(queryByText('No members recorded yet.')).toBeNull();
  });

  it('reads naturally when exactly one person serves', async () => {
    mockGet.mockResolvedValue(detail({ memberCount: 1 }));
    const { findByText } = renderScreen();

    await findByText(/One person serves here/i);
  });
});

describe('Department Team section — a genuinely empty department', () => {
  /**
   * The distinction the whole change exists for: "withheld" and "empty" used to
   * arrive identical, and now they do not. A lead looking at a department with
   * nobody in it must still get the honest empty state.
   */
  it('still says nobody is recorded when the team really is empty', async () => {
    mockGet.mockResolvedValue(detail({ memberCount: 0, rosterAccess: 'full' }));
    const { findByText, queryByText } = renderScreen();

    await findByText('No members recorded yet.');
    expect(queryByText(/visible once you join/i)).toBeNull();
  });
});

describe('Department Team section — a member of the department', () => {
  it('lists teammates once the caller is a peer', async () => {
    mockGet.mockResolvedValue(detail({ memberCount: 2, rosterAccess: 'peer' }));
    // Exactly what a peer now receives: who is on the team, nothing about them.
    mockMembersList.mockResolvedValue({
      data: [
        {
          id: 'dm-1',
          branchDepartmentId: DEPT_ID,
          memberId: 'other-1',
          memberFirstName: 'Ada',
          memberLastName: 'Obi',
          memberPhotoUrl: null,
          isActive: true,
        },
      ],
    });

    const { findByText, queryByText } = renderScreen();

    await findByText('Ada Obi');
    expect(queryByText(/visible once you join/i)).toBeNull();
    // A peer row carries no probation status, so no chip can render from one.
    expect(queryByText(/probation/i)).toBeNull();
  });
});
