import { render, screen, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import ServicesScreen from '../app/attendance/index';
import RollcallFellowship from '../app/rollcall/[fellowshipId]';

/**
 * The date filter is actually ON the register screens.
 *
 * Every other test in this change renders the filter directly, which proves
 * the component works and proves nothing about whether any screen uses it.
 * Twice now a screen has been reported as missing the control, and both
 * times the answer had to be dug out of gates and navigation by hand. This
 * renders the real screen with the real API shape and asks the only
 * question that matters: is the control on it.
 */

const mockListServices = jest.fn();
const mockListMeetings = jest.fn();
const mockGetFellowship = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ fellowshipId: 'f1' }),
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
  return new Proxy({}, { get: () => icon });
});

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin', grants: [], has: () => true }),
  useRequireCapability: () => true,
}));

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: unknown) => unknown) =>
    selector({ user: { homeBranchId: 'b1' } }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    attendance: { listServices: (...a: unknown[]) => mockListServices(...a) },
    fellowships: {
      get: (...a: unknown[]) => mockGetFellowship(...a),
      meetings: { list: (...a: unknown[]) => mockListMeetings(...a) },
    },
  },
}));

/** The shape `GET /api/attendance/services` actually returns. */
const SERVICES = [
  {
    id: 's1',
    branchId: 'b1',
    branchName: 'Kharis London Central',
    serviceDate: '2026-10-04T09:00:00.000Z',
    serviceType: 'Sunday',
    serviceTitle: null,
    topic: 'Faith that moves mountains',
    preacherId: null,
    expectedAttendance: 120,
    attendedCount: 31,
    createdBy: 'm1',
    isActive: true,
    createdAt: '',
    updatedAt: '',
  },
];

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <ServicesScreen />
    </QueryClientProvider>,
  );
}

function renderRollcall() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <RollcallFellowship />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockListServices.mockResolvedValue({ data: { data: SERVICES } });
});

describe('the service attendance register', () => {
  it('carries the date filter', async () => {
    renderScreen();
    expect(await screen.findByText('Filter by date')).toBeTruthy();
  });

  it('does not show the filter when there are no services to filter', async () => {
    // The screen's empty state replaces the whole list, and a date filter
    // over nothing is a control that cannot do anything.
    mockListServices.mockResolvedValue({ data: { data: [] } });
    renderScreen();
    await waitFor(() => expect(screen.getByText(/No services yet/)).toBeTruthy());
    expect(screen.queryByText('Filter by date')).toBeNull();
  });
});

/**
 * The fellowship roll-call register, which is the other half of the same
 * question and the one that got it wrong.
 *
 * `GET /api/fellowships/:id/meetings` was paginated, so its response became
 * `{ data: [...], meta }` where it had been a bare array. The screen kept an
 * `as FellowshipMeeting[]` cast over the result, which satisfied the compiler
 * and handed `useDateFilter` an object. `for (const row of rows)` then threw
 * "iterator method is not callable" and the whole screen rendered blank —
 * white, no error state, nothing to retry.
 *
 * The cast is why no existing test and no typecheck caught it, so the test
 * that belongs here is one that feeds in the real paginated shape and asks
 * whether a meeting reaches the screen.
 */
describe('the fellowship roll-call register', () => {
  beforeEach(() => {
    mockGetFellowship.mockResolvedValue({
      data: { id: 'f1', fellowshipName: 'Grace K-Group', branchName: 'Kharis London Central' },
    });
    mockListMeetings.mockResolvedValue({
      data: {
        data: [
          {
            id: 'mtg1',
            fellowshipId: 'f1',
            meetingDate: '2026-12-09T19:00:00.000Z',
            meetingTitle: 'Grace K-Group — 2026-12-09',
            meetingTopic: 'Bible study',
            location: "Sarah's home",
            attendanceRecorded: true,
          },
        ],
        meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
      },
    });
  });

  it('reads the meetings out of the paginated envelope', async () => {
    renderRollcall();
    expect(await screen.findByText('Grace K-Group — 2026-12-09')).toBeTruthy();
  });

  it('asks for a page rather than relying on the endpoint being unbounded', async () => {
    renderRollcall();
    await screen.findByText('Grace K-Group — 2026-12-09');
    // A roll call that silently stopped at the server's default page would
    // hide older meetings with no way to reach them, so the limit is stated.
    expect(mockListMeetings).toHaveBeenCalledWith('f1', { page: 1, limit: 100 });
  });
});
