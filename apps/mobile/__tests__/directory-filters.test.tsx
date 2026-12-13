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
  useCapabilities: () => ({ systemRole: 'admin', has: () => true }),
  useRequireCapability: () => undefined,
}));

jest.mock('@/store/auth', () => ({
  useAuthStore: (select: (s: unknown) => unknown) =>
    select({ user: { homeBranchId: 'b-bristol', secondaryBranchId: null } }),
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
  mockBranchesList.mockResolvedValue({
    data: [
      { id: 'b-bristol', branchName: 'Bristol', city: 'Bristol', regionName: 'South West' },
    ],
  });
  mockSubmissionsList.mockResolvedValue({
    data: { data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } },
  });
});

const lastCall = (m: jest.Mock) => m.mock.calls.at(-1)?.[0] as Record<string, unknown>;

describe('the fellowships directory', () => {
  it('drops the branch filter when the scope widens to every branch', async () => {
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());
    expect(lastCall(mockFellowshipsList)).toMatchObject({ branchId: 'b-bristol' });

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('All branches'));

    await waitFor(() =>
      expect(lastCall(mockFellowshipsList).branchId).toBeUndefined(),
    );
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

  it('names the scope on the collapsed bar once it is widened', async () => {
    renderScreen(FellowshipsDirectory);
    await waitFor(() => expect(screen.getByText('Mandeville K-Group')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('All branches'));
    fireEvent.press(screen.getByTestId('filter-apply'));

    expect(screen.getByTestId('filter-bar-summary').props.children).toContain(
      'All branches',
    );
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
