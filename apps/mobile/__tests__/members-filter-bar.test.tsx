import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MembersDirectory from '../app/members/index';
import { clearAllListFilters } from '../lib/list-filters';

/**
 * The members directory, as the first screen on the shared filter bar.
 *
 * Worth a screen test rather than only unit tests on the primitives, because
 * the two things most likely to be got wrong are the wiring: that a chip in
 * the sheet actually reaches the query, and that the branch picker is absent
 * for the roughly 95% of members who hold one branch. A picker offering one
 * option is noise; a picker offering a branch the server will refuse is a
 * dead end.
 */

const mockListMembers = jest.fn();
const mockListBranches = jest.fn();
let mockUser: { homeBranchId: string | null; secondaryBranchId: string | null } = {
  homeBranchId: 'b-bristol',
  secondaryBranchId: null,
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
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

// Any icon, rather than a named list: the filter primitives pull in five of
// them and a missing name renders as undefined, which fails as a crash rather
// than as the assertion that was meant to run.
jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  return new Proxy(
    {},
    { get: () => () => React.createElement(View) },
  );
});

jest.mock('@/lib/capabilities', () => ({
  DIRECTORY_CAPABILITIES: ['branch:read'],
  useCapabilities: () => ({ systemRole: 'admin', has: () => true }),
  useRequireCapability: () => undefined,
}));

jest.mock('@/store/auth', () => ({
  useAuthStore: (select: (s: unknown) => unknown) => select({ user: mockUser }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    members: { list: (...args: unknown[]) => mockListMembers(...args) },
    branches: { list: (...args: unknown[]) => mockListBranches(...args) },
  },
}));

const BRISTOL = {
  id: 'b-bristol',
  branchName: 'Bristol',
  regionName: 'South West',
  city: 'Bristol',
};
const CHATHAM = {
  id: 'b-chatham',
  branchName: 'Chatham',
  regionName: 'South East',
  city: 'Chatham',
};

const GRACE = {
  id: 'm-1',
  firstName: 'Grace',
  lastName: 'Thompson',
  email: 'grace@example.com',
  photoUrl: null,
  honorific: null,
  memberType: 'member',
  branchName: 'Bristol',
  redacted: false,
};

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <MembersDirectory />
    </QueryClientProvider>,
  );
}

const lastListCall = () => mockListMembers.mock.calls.at(-1)?.[0] as Record<string, unknown>;

beforeEach(() => {
  jest.clearAllMocks();
  clearAllListFilters();
  mockUser = { homeBranchId: 'b-bristol', secondaryBranchId: null };
  mockListMembers.mockResolvedValue({
    data: { data: [GRACE], meta: { page: 1, limit: 25, total: 1, totalPages: 1 } },
  });
  mockListBranches.mockResolvedValue({ data: [BRISTOL] });
});

describe('the filter bar', () => {
  it('shows search on screen and folds the rest behind one button', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    expect(screen.getByPlaceholderText('Search by name or email')).toBeTruthy();
    expect(screen.getByTestId('filter-bar-open')).toBeTruthy();
    // Nothing is on, so there is nothing to clear and no badge to read.
    expect(screen.queryByTestId('filter-bar-clear')).toBeNull();
  });

  it('carries a chip from the sheet into the request', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('Attendees'));

    await waitFor(() => expect(lastListCall()).toMatchObject({ memberType: 'attendee' }));
  });

  it('names the filter that is on, so a folded bar never hides one silently', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('Pending'));
    fireEvent.press(screen.getByTestId('filter-apply'));

    expect(screen.getByTestId('filter-bar-summary').props.children).toBe('Pending');
    expect(screen.getByLabelText('Filters, 1 on')).toBeTruthy();
  });

  it('clears the filters and the search together', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    fireEvent.press(screen.getByLabelText('Attendees'));
    fireEvent.press(screen.getByTestId('filter-apply'));
    fireEvent.changeText(screen.getByPlaceholderText('Search by name or email'), 'gra');

    fireEvent.press(screen.getByTestId('filter-bar-clear'));

    expect(screen.getByPlaceholderText('Search by name or email').props.value).toBe('');
    await waitFor(() => expect(lastListCall()).toMatchObject({ memberType: undefined }));
  });
});

describe('the branch picker', () => {
  it('is absent for a member who holds one branch', async () => {
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));

    expect(screen.queryByTestId('branch-filter-row')).toBeNull();
  });

  it('appears for a grant-holder, naming their own branch as the default', async () => {
    mockListBranches.mockResolvedValue({ data: [BRISTOL, CHATHAM] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));

    await waitFor(() => expect(screen.getByTestId('branch-filter-row')).toBeTruthy());
    expect(screen.getByLabelText('Branch: Bristol')).toBeTruthy();
    // The default view is one named branch, not every branch the grants reach.
    expect(lastListCall()).toMatchObject({ branchId: 'b-bristol' });
  });

  it('offers only the branches a grant reaches, and no "All"', async () => {
    mockListBranches.mockResolvedValue({ data: [BRISTOL, CHATHAM] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    await waitFor(() => expect(screen.getByTestId('branch-filter-row')).toBeTruthy());
    fireEvent.press(screen.getByTestId('branch-filter-row'));

    expect(screen.getByTestId('branch-picker-option-b-bristol')).toBeTruthy();
    expect(screen.getByTestId('branch-picker-option-b-chatham')).toBeTruthy();
    expect(screen.queryByText('All branches')).toBeNull();
  });

  it('narrows the request to the branch picked', async () => {
    mockListBranches.mockResolvedValue({ data: [BRISTOL, CHATHAM] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    await waitFor(() => expect(screen.getByTestId('branch-filter-row')).toBeTruthy());
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-b-chatham'));

    await waitFor(() => expect(lastListCall()).toMatchObject({ branchId: 'b-chatham' }));
    expect(screen.getByLabelText('Filters, 1 on')).toBeTruthy();
    // The collapsed bar names it, which is the whole condition for being
    // allowed to fold the branch control away.
    expect(screen.getByTestId('filter-bar-summary').props.children).toBe('Chatham');
  });

  it('counts picking your own branch as no filter at all', async () => {
    mockListBranches.mockResolvedValue({ data: [BRISTOL, CHATHAM] });
    renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Thompson')).toBeTruthy());

    fireEvent.press(screen.getByTestId('filter-bar-open'));
    await waitFor(() => expect(screen.getByTestId('branch-filter-row')).toBeTruthy());
    fireEvent.press(screen.getByTestId('branch-filter-row'));
    fireEvent.press(screen.getByTestId('branch-picker-option-b-bristol'));

    await waitFor(() => expect(lastListCall()).toMatchObject({ branchId: 'b-bristol' }));
    expect(screen.queryByLabelText('Filters, 1 on')).toBeNull();
  });
});
