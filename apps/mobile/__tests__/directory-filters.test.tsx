import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FellowshipsDirectory from '../app/fellowships/index';
import DepartmentsDirectory from '../app/departments/index';
import BranchesDirectory from '../app/branches/index';
import FormsSubmissions from '../app/forms/submissions/index';
import { clearAllListFilters } from '../lib/list-filters';

/**
 * The four directories after the members screen, each testing the thing its
 * own shape made easy to get wrong.
 *
 * Fellowships keeps a branch scope and filters client-side, so its risk is
 * the search term's case. Departments and form submissions both hold sets
 * over the eight-value ceiling, so their risk is that a picker was wired to
 * the wrong field. Branches has no filters at all, so its risk is a Filters
 * button that opens an empty sheet.
 */

const mockFellowshipsList = jest.fn();
const mockDepartmentsList = jest.fn();
const mockDepartmentsListGlobal = jest.fn();
const mockBranchesList = jest.fn();
const mockSubmissionsList = jest.fn();
let mockSystemRole: 'admin' | 'member' = 'admin';

/**
 * The signed-in member. Registered at Bristol and not visiting, unless a test
 * says otherwise.
 */
let mockUser: {
  homeBranchId: string;
  secondaryBranchId: string | null;
  isAtSecondaryBranch: boolean;
} = { homeBranchId: 'b-bristol', secondaryBranchId: null, isAtSecondaryBranch: false };

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({}),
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

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy({}, { get: () => () => React.createElement(View) });
});

jest.mock('@/lib/capabilities', () => ({
  DIRECTORY_CAPABILITIES: ['branch:read'],
  useCapabilities: () => ({ systemRole: mockSystemRole, has: () => true }),
  useRequireCapability: () => undefined,
}));

jest.mock('@/store/auth', () => ({
  useAuthStore: (select: (s: unknown) => unknown) => select({ user: mockUser }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    fellowships: { list: (...a: unknown[]) => mockFellowshipsList(...a) },
    departments: {
      list: (...a: unknown[]) => mockDepartmentsList(...a),
      listGlobal: (...a: unknown[]) => mockDepartmentsListGlobal(...a),
    },
    branches: { list: (...a: unknown[]) => mockBranchesList(...a) },
    forms: { submissions: { list: (...a: unknown[]) => mockSubmissionsList(...a) } },
  },
}));

const META = { page: 1, limit: 25, total: 1, totalPages: 1 };

function renderScreen(Screen: () => React.ReactElement) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <Screen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  clearAllListFilters();
  mockSystemRole = 'admin';
  mockUser = { homeBranchId: 'b-bristol', secondaryBranchId: null, isAtSecondaryBranch: false };

  mockFellowshipsList.mockResolvedValue({
    data: {
      data: [
        {
          id: 'f-1',
          fellowshipName: 'Mandeville K-Group',
          fellowshipType: 'K-Groups',
          branchName: 'Bristol',
          description: null,
          meetingDay: null,
          meetingTime: null,
        },
        {
          id: 'f-2',
          fellowshipName: 'Easton Express',
          fellowshipType: 'Kharis Express',
          branchName: 'Bristol',
          description: null,
          meetingDay: null,
          meetingTime: null,
        },
      ],
      meta: { ...META, total: 2 },
    },
  });
  mockDepartmentsList.mockResolvedValue({
    data: {
      data: [
        {
          id: 'bd-1',
          departmentName: 'Ushers',
          branchName: 'Bristol',
          description: null,
          memberCount: 50,
          pendingJoinRequestCount: 0,
          leadFirstName: null,
          leadLastName: null,
        },
      ],
      meta: META,
    },
  });
  // Nine, which is over CHIP_MAX_VALUES and is why this one is a picker.
  mockDepartmentsListGlobal.mockResolvedValue({
    data: [
      { id: 'd-choir', departmentName: 'Choir', description: 'Vocal worship' },
      { id: 'd-ushers', departmentName: 'Ushers', description: 'Welcome and order' },
      { id: 'd-drama', departmentName: 'Drama', description: null },
      { id: 'd-sound', departmentName: 'Sound', description: null },
      { id: 'd-media', departmentName: 'Social Media', description: null },
      { id: 'd-design', departmentName: 'Design', description: null },
      { id: 'd-welfare', departmentName: 'Welfare', description: null },
      { id: 'd-admin', departmentName: 'Admin', description: null },
      { id: 'd-hosts', departmentName: 'Host Team', description: null },
    ],
  });
  // What GET /api/branches returns: your own, plus any a grant reaches. For
  // Esther that is Bristol (home) and Chatham (her grant).
  mockBranchesList.mockResolvedValue({
    data: [
      { id: 'b-bristol', branchName: 'Bristol', city: 'Bristol', regionName: 'South West' },
      { id: 'b-chatham', branchName: 'Chatham', city: 'Chatham', regionName: 'South East' },
    ],
  });
  mockSubmissionsList.mockResolvedValue({
    data: { data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } },
  });
});

const lastCall = (m: jest.Mock) => m.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe('the fellowships directory', () => {
  it('lets a grant-holder read the branch they administer', async () => {
    // Esther is Branch Data Admin for Chatham and lives in Bristol. Looking
    // into Chatham's fellowships IS her job, and the first pass at this
    // ruling took it away from her by pinning every non-admin to their home
    // branch. A grant widens what you can reach; it never relocates you.
    mockSystemRole = 'member';
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    // Bristol by default, because that is where she is.
    expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-bristol' });

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-b-chatham'));

    await waitFor(() =>
      expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-chatham' }),
    );
    // And the collapsed bar names Chatham, so she can never be looking at
    // another branch without the screen saying so.
    expect(screen.getByTestId('filter-bar-summary').props.children).toContain('Chatham');
  });

  it('asks for the branch a visiting member is AT, not the one they belong to', async () => {
    // The regression. A member registered at Bristol who is visiting Chatham
    // holds a token naming Chatham, and the API accepts only the branches
    // that token reaches. Defaulting this filter to the profile's home branch
    // asked for Bristol while standing in Chatham, and the directory 403'd.
    mockSystemRole = 'member';
    mockUser = {
      homeBranchId: 'b-bristol',
      secondaryBranchId: 'b-chatham',
      isAtSecondaryBranch: true,
    };
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-chatham' });
  });

  it('still offers a visiting member their own branch while they are away', async () => {
    // Ruled 13/12/2026. The student whose home branch is Bristol and who is
    // at Chatham through term time keeps Bristol: a visit adds a branch, it
    // never swaps one out. The picker needed no change for this, because it
    // renders GET /api/branches and the server now returns both, which is
    // the property that keeps a picker from offering a branch the read
    // refuses.
    mockSystemRole = 'member';
    mockUser = {
      homeBranchId: 'b-bristol',
      secondaryBranchId: 'b-chatham',
      isAtSecondaryBranch: true,
    };
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-b-bristol'));

    await waitFor(() =>
      expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-bristol' }),
    );
  });

  it('lists the branch a visiting member is at first, because it is the default', async () => {
    // The list should open on the row that is already in effect. Ordering by
    // home branch put Bristol at the top while Chatham was what the filter
    // was actually sending.
    mockSystemRole = 'member';
    mockUser = {
      homeBranchId: 'b-bristol',
      secondaryBranchId: 'b-chatham',
      isAtSecondaryBranch: true,
    };
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));

    const order = screen
      .getAllByTestId(/^branch-picker-option-/)
      .map((node) => node.props.testID as string);
    expect(order[0]).toBe('branch-picker-option-b-chatham');
  });

  it('offers a grant-holder no way to read every branch at once', async () => {
    // One branch at a time, named. Pooling Bristol and Chatham into one
    // unlabelled list is what this picker replaced.
    mockSystemRole = 'member';
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));

    expect(screen.getByTestId('branch-picker-option-b-bristol')).toBeTruthy();
    expect(screen.getByTestId('branch-picker-option-b-chatham')).toBeTruthy();
    expect(screen.queryByTestId('branch-picker-option-all-branches')).toBeNull();
  });

  it('offers a global admin every branch at once', async () => {
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-all-branches'));

    await waitFor(() => expect(lastCall(mockFellowshipsList).branchId).toBeUndefined());
  });

  it('hides the branch row entirely from a member who holds one branch', async () => {
    mockSystemRole = 'member';
    mockBranchesList.mockResolvedValue({
      data: [
        { id: 'b-bristol', branchName: 'Bristol', city: 'Bristol', regionName: 'South West' },
      ],
    });
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));

    // A picker offering one option is noise.
    expect(screen.queryByTestId('branch-filter-row')).toBeNull();
    expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-bristol' });
  });

  it('keeps a non-admin off every branch even if the store already holds it', async () => {
    // Pick "All branches" as an admin, then come back as a member in the same
    // process. Nothing in the app does this, which is why it is worth
    // pinning: the capability check lives in `resolveBranchParam`, so a
    // stored ALL_BRANCHES cannot widen a request for someone who may not
    // make one.
    const admin = renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());
    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-all-branches'));
    await waitFor(() => expect(lastCall(mockFellowshipsList).branchId).toBeUndefined());
    admin.unmount();

    mockSystemRole = 'member';
    const before = mockFellowshipsList.mock.calls.length;
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(mockFellowshipsList.mock.calls.length).toBeGreaterThan(before));

    // Their FIRST request, not their last. Putting the store back in step
    // happens in an effect, so a screen that read the store directly would
    // fire one church-wide request and only then correct itself.
    expect(mockFellowshipsList.mock.calls[before][0]).toMatchObject({
      branchId: 'b-bristol',
    });

    // And the badge does not count a scope that is not in force. One that did
    // would offer them a filter there is no way to clear.
    await waitFor(() => expect(screen.getByLabelText('Filters')).toBeTruthy());
  });

  it('carries the fellowship type into the request', async () => {
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('K-Groups'));

    await waitFor(() =>
      expect(lastCall(mockFellowshipsList)).toMatchObject({ fellowshipType: 'K-Groups' }),
    );
  });

  it('matches a search typed in capitals, because the list is filtered here', async () => {
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    // The rows are mixed case and the term is not. `useListFilters` trims but
    // deliberately does not lower, so the screen has to.
    fireEvent.changeText(screen.getByTestId('filter-bar-search'), 'MANDEVILLE');

    // Sitting out the debounce rather than polling with waitFor, which holds
    // the render inside act and never lets the 250ms timer commit.
    await act(() => new Promise((resolve) => setTimeout(resolve, 400)));

    // The row that must GO is the assertion that proves the search ran at
    // all: the row that must stay is already on screen before the debounce,
    // whether the term was lowered or not.
    expect(screen.queryByText('Easton Express')).toBeNull();
    expect(screen.getByText('Mandeville K-Group')).toBeTruthy();
  });

});

describe('the departments directory', () => {
  it('puts the department list behind a picker rather than a chip row', async () => {
    renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(screen.getByText('Ushers')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));

    // The row states its value, which is what earns it the right to hide
    // nine options behind a tap.
    expect(screen.getByLabelText('Department: Any')).toBeTruthy();
    // And none of the nine is on screen until the row is tapped.
    expect(screen.queryByTestId('department-picker-option-d-choir')).toBeNull();
  });

  it('offers a grant-holder their branches and not the whole church', async () => {
    mockSystemRole = 'member';
    renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(screen.getByText('Ushers')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));

    expect(screen.getByTestId('branch-picker-option-b-chatham')).toBeTruthy();
    expect(screen.queryByTestId('branch-picker-option-all-branches')).toBeNull();
    expect(lastCall(mockDepartmentsList)).toMatchObject({ branchId: 'b-bristol' });
  });

  it('lets a grant-holder read the departments of the branch they administer', async () => {
    mockSystemRole = 'member';
    renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(screen.getByText('Ushers')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-b-chatham'));

    await waitFor(() =>
      expect(lastCall(mockDepartmentsList)).toMatchObject({ branchId: 'b-chatham' }),
    );
  });

  it('keeps a non-admin narrow from the very first request', async () => {
    const admin = renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(screen.getByText('Ushers')).toBeTruthy());
    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-all-branches'));
    await waitFor(() => expect(lastCall(mockDepartmentsList).branchId).toBeUndefined());
    admin.unmount();

    mockSystemRole = 'member';
    const before = mockDepartmentsList.mock.calls.length;
    renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(mockDepartmentsList.mock.calls.length).toBeGreaterThan(before));

    expect(mockDepartmentsList.mock.calls[before][0]).toMatchObject({
      branchId: 'b-bristol',
    });

    // And no badge, for the same reason as on fellowships: a count over a
    // scope that is not in force offers a filter nothing can clear.
    await waitFor(() => expect(screen.getByLabelText('Filters')).toBeTruthy());
  });

  it('carries the picked department into the request', async () => {
    renderScreen(DepartmentsDirectory);
    await waitFor(() => expect(screen.getByText('Ushers')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('filter-department'));
    fireEvent.press(screen.getByTestId('department-picker-option-d-choir'));

    await waitFor(() =>
      expect(lastCall(mockDepartmentsList)).toMatchObject({ departmentId: 'd-choir' }),
    );
    // And the collapsed bar names it, rather than only counting it.
    expect(screen.getByTestId('filter-bar-summary').props.children).toContain('Choir');
  });
});

describe('the branches directory', () => {
  it('offers search and no Filters button, because it has nothing to filter', async () => {
    renderScreen(BranchesDirectory);
    await waitFor(() => expect(screen.getByText('Bristol')).toBeTruthy());

    expect(screen.getByPlaceholderText('Search branches')).toBeTruthy();
    expect(screen.queryByTestId('filter-bar-open')).toBeNull();
  });
});

describe('the form submissions queue', () => {
  it('offers filters and no search, because the endpoint has no search param', async () => {
    renderScreen(FormsSubmissions);
    await waitFor(() => expect(mockSubmissionsList).toHaveBeenCalled());

    expect(screen.getByTestId('filter-bar-open')).toBeTruthy();
    // A box that searched only the fetched page would claim the whole table
    // had been searched.
    expect(screen.queryByTestId('filter-bar-search')).toBeNull();
  });

  it('carries the picked form type and the status chip into the request', async () => {
    renderScreen(FormsSubmissions);
    await waitFor(() => expect(mockSubmissionsList).toHaveBeenCalled());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByTestId('filter-form-type'));
    fireEvent.press(screen.getByTestId('form-type-picker-option-baby_dedication'));

    await waitFor(() =>
      expect(lastCall(mockSubmissionsList)).toMatchObject({ formType: 'baby_dedication' }),
    );

    fireEvent.press(screen.getByLabelText('Reviewed'));

    await waitFor(() =>
      expect(lastCall(mockSubmissionsList)).toMatchObject({
        formType: 'baby_dedication',
        status: 'reviewed',
      }),
    );
  });
});
