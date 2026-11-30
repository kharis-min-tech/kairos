import { fireEvent, render } from '@testing-library/react-native';
// A real QueryClient: the screen's own query drives what the row renders.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import CommunityScreen from '../app/(tabs)/community';

jest.mock('@/components/motion/use-reduce-motion', () => ({ useReduceMotion: () => true }));

const mockMembersList = jest.fn();
const mockFellowshipsList = jest.fn();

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

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const icon = () => React.createElement(View);
  return { Search: icon, ChevronRight: icon, X: icon };
});

jest.mock('@/lib/api-client', () => ({
  api: {
    members: { list: (...a: unknown[]) => mockMembersList(...a) },
    fellowships: { list: (...a: unknown[]) => mockFellowshipsList(...a) },
    departments: { listGlobal: jest.fn(), list: jest.fn() },
  },
}));

function renderScreen() {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={qc}>
      <CommunityScreen />
    </QueryClientProvider>,
  );
}

/**
 * Exactly the shape `GET /api/members` now returns to a caller holding none of
 * the directory capabilities — an ordinary member, which is who this tab is
 * for. No email, phone, address or emergency contacts: the withheld fields are
 * absent, not null.
 */
const coreRow = {
  id: 'm-1',
  firstName: 'Ada',
  lastName: 'Lovelace',
  photoUrl: null,
  homeBranchId: 'b-1',
  branchName: 'Kharis London Central',
  memberType: 'member',
  isMinor: false,
  redacted: false,
};

beforeEach(() => {
  jest.clearAllMocks();
});

describe('Community tab — People segment on the projected row', () => {
  it('renders a row from the core projection alone', async () => {
    mockMembersList.mockResolvedValue({ success: true, data: { data: [coreRow] } });
    const { findByText } = renderScreen();

    expect(await findByText('Ada Lovelace')).toBeTruthy();
    expect(await findByText('Kharis London Central')).toBeTruthy();
  });

  it('still shows a second line when the row has no branchName', async () => {
    // The meta line used to be `branchName ?? email`. With email withheld, a
    // row without a resolved branch would have rendered a blank second line —
    // and a browse list should not be displaying an email address anyway.
    const { branchName: _branchName, ...noBranch } = coreRow;
    mockMembersList.mockResolvedValue({ success: true, data: { data: [noBranch] } });
    const { findByText } = renderScreen();

    expect(await findByText('Ada Lovelace')).toBeTruthy();
    expect(await findByText('Member')).toBeTruthy();
  });

  it('never renders an email, even if one somehow comes back', async () => {
    mockMembersList.mockResolvedValue({
      success: true,
      data: { data: [{ ...coreRow, branchName: undefined, email: 'ada@example.com' }] },
    });
    const { findByText, queryByText } = renderScreen();

    expect(await findByText('Ada Lovelace')).toBeTruthy();
    expect(queryByText('ada@example.com')).toBeNull();
  });
});

describe('Community directory search', () => {
  beforeEach(() => {
    mockMembersList.mockResolvedValue({ success: true, data: { data: [] } });
    mockFellowshipsList.mockImplementation(({ page }: { page: number }) =>
      Promise.resolve({
        success: true,
        data: {
          data: page === 3
            ? [{ id: 'f-3', fellowshipName: 'Evening Group', branchName: 'West London' }]
            : [{ id: `f-${page}`, fellowshipName: 'Morning Group', branchName: 'East London' }],
          meta: { page, totalPages: 3 },
        },
      }),
    );
  });

  it('finds a fellowship on a later page by its branch and name', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByRole('tab', { name: 'Fellowships' }));
    await screen.findByText('Morning Group');
    fireEvent.changeText(screen.getByLabelText('Search fellowships'), '  west evening  ');
    expect(await screen.findByText('Evening Group')).toBeTruthy();
    expect(screen.queryByText('Morning Group')).toBeNull();
  });

  it('finds a person by their full display name', async () => {
    mockMembersList.mockImplementation(({ search }: { search?: string }) => Promise.resolve({
      success: true,
      data: { data: search === 'Ada' ? [coreRow, { ...coreRow, id: 'm-2', lastName: 'Byron' }] : [] },
    }));
    const screen = renderScreen();
    fireEvent.changeText(screen.getByLabelText('Search people'), 'Ada Lovelace');
    expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
    expect(screen.queryByText('Ada Byron')).toBeNull();
  });

  it('keeps the query for each tab and offers a clear action', async () => {
    const screen = renderScreen();
    fireEvent.changeText(screen.getByLabelText('Search people'), 'Ada');
    fireEvent.press(screen.getByRole('tab', { name: 'Fellowships' }));
    expect(screen.getByLabelText('Search fellowships').props.value).toBe('');
    fireEvent.press(screen.getByRole('tab', { name: 'People' }));
    expect(screen.getByLabelText('Search people').props.value).toBe('Ada');
    fireEvent.press(screen.getByRole('button', { name: 'Clear search' }));
    expect(screen.getByLabelText('Search people').props.value).toBe('');
  });
});
