import { render, screen, waitFor, fireEvent, act } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import AdminCheckin from '../app/admin/checkin';

/**
 * The check-in desk can reach the whole roll.
 *
 * It used to fetch the roster once with no params, so it got the endpoint's
 * default first 100 and had no way to ask for more: a branch with more than
 * 100 active members could not be fully checked in from this screen at all.
 * The search made it worse by filtering only the rows already in memory, so
 * typing a name that sat at position 150 found nothing and read as "that
 * person is not a member".
 *
 * These tests use a roll of 250 deliberately, because every count on the
 * screen was previously derived from the loaded page and so was wrong at
 * exactly the size where it starts to matter.
 */

const mockListServices = jest.fn();
const mockRoster = jest.fn();
const mockRecordAttendance = jest.fn();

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

jest.mock('expo-linear-gradient', () => {
  const React = require('react');
  const { View } = require('react-native');
  return { LinearGradient: (p: Record<string, unknown>) => React.createElement(View, p) };
});

jest.mock('lucide-react-native', () => {
  const React = require('react');
  const { View } = require('react-native');
  const icon = () => React.createElement(View);
  return new Proxy({}, { get: () => icon });
});

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin', grants: [], has: () => true }),
  useRequireCapability: () => undefined,
}));

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { homeBranchId: 'b1' } }),
}));

jest.mock('@/lib/alert', () => ({ alert: { info: jest.fn() } }));

jest.mock('@/components/qr-scanner-modal', () => ({ QrScannerModal: () => null }));

jest.mock('@/lib/api-client', () => ({
  api: {
    attendance: {
      listServices: (...a: unknown[]) => mockListServices(...a),
      roster: (...a: unknown[]) => mockRoster(...a),
      recordAttendance: (...a: unknown[]) => mockRecordAttendance(...a),
    },
  },
}));

/** A service in the future, so the screen picks it as the live one. */
const SERVICES = [
  {
    id: 's1',
    branchId: 'b1',
    branchName: 'Kharis London Central',
    serviceDate: '2027-01-10T09:00:00.000Z',
    serviceType: 'Sunday',
    serviceTitle: 'Morning service',
    topic: null,
    preacherId: null,
    expectedAttendance: 250,
    attendedCount: 143,
    createdBy: 'm1',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
];

const ROLL = 250;
const PAGE = 50;

/** One page of `GET /services/:id/roster`, in the shape it really returns. */
function rosterPage(page: number, names: [string, string][], over: Record<string, unknown> = {}) {
  return {
    data: {
      data: names.map(([firstName, lastName], i) => ({
        memberId: `p${page}-m${i}`,
        firstName,
        lastName,
        photoUrl: null,
        status: null,
      })),
      meta: {
        page,
        limit: PAGE,
        total: ROLL,
        totalPages: Math.ceil(ROLL / PAGE),
      },
      summary: { roster: ROLL, checkedIn: 143 },
      ...over,
    },
  };
}

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <AdminCheckin />
    </QueryClientProvider>,
  );
}

/** Fire the FlatList's own end-of-list callback, as scrolling would. */
function scrollToEnd() {
  fireEvent(screen.UNSAFE_getByType(require('react-native').FlatList), 'endReached');
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListServices.mockResolvedValue({ data: { data: SERVICES } });
  mockRoster.mockResolvedValue(rosterPage(1, [['Ada', 'Obi']]));
  mockRecordAttendance.mockResolvedValue({ data: { recorded: 1 } });
});

describe('the check-in desk', () => {
  it('asks for the roll a page at a time instead of whatever the default is', async () => {
    renderScreen();
    await waitFor(() => expect(mockRoster).toHaveBeenCalled());
    expect(mockRoster).toHaveBeenCalledWith('s1', { page: 1, limit: PAGE });
  });

  it('counts the whole roll in its tiles, not the page it has loaded', async () => {
    // One row is loaded and 250 are on the roll. Counting the loaded rows
    // made the desk say "Roster 1", and a roll call looks finished when
    // the number it is counting up to is the number already on screen.
    renderScreen();
    expect(await screen.findByText('Ada Obi')).toBeTruthy();
    expect(screen.getByText(String(ROLL))).toBeTruthy();
    expect(screen.getByText('143')).toBeTruthy();
    // 250 on the roll, 143 recorded.
    expect(screen.getByText('107')).toBeTruthy();
  });

  it('names the roll size in the list header rather than the loaded count', async () => {
    renderScreen();
    expect(await screen.findByText(`At the desk · ${ROLL} members`)).toBeTruthy();
  });

  it('fetches the next page when the usher reaches the end of the list', async () => {
    renderScreen();
    // Waits for the first page to be ON SCREEN, not merely requested.
    // `scrollToEnd` fires `endReached` on the list itself, and a list that
    // has not rendered its first page has nothing to reach the end of, so
    // waiting on the call count alone made this flake under load.
    expect(await screen.findByText('Ada Obi')).toBeTruthy();
    expect(mockRoster).toHaveBeenCalledTimes(1);

    mockRoster.mockResolvedValue(rosterPage(2, [['Ben', 'Eze']]));
    scrollToEnd();

    await waitFor(() => expect(mockRoster).toHaveBeenCalledTimes(2));
    expect(mockRoster).toHaveBeenLastCalledWith('s1', { page: 2, limit: PAGE });
    expect(await screen.findByText('Ben Eze')).toBeTruthy();
    // The first page stays on screen; an usher sweeping the roll must not
    // have the names they have already passed swapped out.
    expect(screen.getByText('Ada Obi')).toBeTruthy();
  });

  it('does not ask for a page past the end of the roll', async () => {
    mockRoster.mockResolvedValue(
      rosterPage(5, [['Zoe', 'Zulu']], {
        meta: { page: 5, limit: PAGE, total: ROLL, totalPages: 5 },
      }),
    );
    renderScreen();
    expect(await screen.findByText('Zoe Zulu')).toBeTruthy();
    expect(mockRoster).toHaveBeenCalledTimes(1);

    scrollToEnd();
    scrollToEnd();

    // Flushed before asserting, so a stray request has had its chance to
    // land. Asserting the count straight after the scroll would pass whether
    // or not a fourth page was on its way.
    await act(async () => {
      await Promise.resolve();
    });
    expect(mockRoster).toHaveBeenCalledTimes(1);
  });

  it('sends the search to the server, since the roll is not all in memory', async () => {
    // Filtering the loaded page could not find the 150th name on the roll,
    // which is indistinguishable from the person not being a member.
    renderScreen();
    await waitFor(() => expect(mockRoster).toHaveBeenCalledTimes(1));

    mockRoster.mockResolvedValue(
      rosterPage(1, [['Grace', 'Hopper']], {
        meta: { page: 1, limit: PAGE, total: 1, totalPages: 1 },
      }),
    );
    fireEvent.changeText(screen.getByPlaceholderText('Search'), 'hopper');

    await waitFor(() =>
      expect(mockRoster).toHaveBeenLastCalledWith('s1', {
        page: 1,
        limit: PAGE,
        search: 'hopper',
      }),
    );
    expect(await screen.findByText('Grace Hopper')).toBeTruthy();
  });

  it('keeps the tiles whole while a search narrows the list', async () => {
    // `meta.total` is what matched; only `summary` describes the roll. A
    // desk whose totals collapsed to 1 as someone typed would read as the
    // roll call having been wiped.
    renderScreen();
    await waitFor(() => expect(mockRoster).toHaveBeenCalledTimes(1));

    mockRoster.mockResolvedValue(
      rosterPage(1, [['Grace', 'Hopper']], {
        meta: { page: 1, limit: PAGE, total: 1, totalPages: 1 },
      }),
    );
    fireEvent.changeText(screen.getByPlaceholderText('Search'), 'hopper');

    expect(await screen.findByText('1 match for “hopper”')).toBeTruthy();
    expect(screen.getByText(String(ROLL))).toBeTruthy();
    expect(screen.getByText('143')).toBeTruthy();
  });
});
