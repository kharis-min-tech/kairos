/**
 * The branch-wide "due" queue on mobile.
 *
 * `GET /api/followups/due` and `api.followups.due` both existed and nothing on
 * mobile called either, so a branch pastor could see who had never been
 * contacted (first-timers, no-group) but not who was owed a SECOND contact
 * that had come due. Web has had the tab since the queues shipped.
 *
 * The trap this file guards is the naming collision: "To do" and "Branch due"
 * are two different endpoints. `todo` is /api/me/followups, the caller's own
 * workload at any altitude. `due` is /api/followups/due, everything owed
 * across the branch, which is a superset and needs branch:write.
 */
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockDue = jest.fn();
const mockMeFollowups = jest.fn();
const mockFirstTimerQueue = jest.fn();
const mockNoGroupQueue = jest.fn();

/** What `?queue=` the screen was opened with. */
let mockQueueParam: string | undefined;
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
  useLocalSearchParams: () => ({ queue: mockQueueParam }),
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

let mockHeldCaps: string[] | null = null; // null = holds everything
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    systemRole: 'admin',
    grants: [],
    grantsOf: () => [],
    has: (cap: string) => (mockHeldCaps === null ? true : mockHeldCaps.includes(cap)),
  }),
  useRequireCapability: () => undefined,
  DIRECTORY_CAPABILITIES: [],
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    me: {
      followups: (...a: unknown[]) => mockMeFollowups(...a),
      activity: jest.fn(async () => ({ data: [] })),
    },
    followups: {
      due: (...a: unknown[]) => mockDue(...a),
      firstTimerQueue: (...a: unknown[]) => mockFirstTimerQueue(...a),
      noGroupQueue: (...a: unknown[]) => mockNoGroupQueue(...a),
    },
  },
}));

import FollowUps from '../app/follow-ups';

/**
 * Two rows for the SAME person, deliberately. A due row is a follow-up, not a
 * person: Grace is owed a pastoral contact and a fellowship one, and both must
 * appear. Keying this list by `memberId` the way the first-timer queue does
 * would collapse them into one and hide half the work.
 */
const dueRows = [
  {
    id: 'fu-1',
    memberId: 'm-1',
    firstName: 'Grace',
    lastName: 'Mensah',
    contextKind: 'branch',
    nextFollowUpDate: '2026-12-01',
    assignedToId: null,
  },
  {
    id: 'fu-2',
    memberId: 'm-1',
    firstName: 'Grace',
    lastName: 'Mensah',
    contextKind: 'fellowship',
    nextFollowUpDate: '2026-12-03',
    assignedToId: null,
  },
];

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={qc}>
      <FollowUps />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockHeldCaps = null;
  mockQueueParam = undefined;
  mockDue.mockResolvedValue({ data: dueRows });
  mockMeFollowups.mockResolvedValue({ data: [] });
  mockFirstTimerQueue.mockResolvedValue({ data: [] });
  mockNoGroupQueue.mockResolvedValue({ data: [] });
});

describe('the branch due queue', () => {
  it('fetches and lists every due follow-up when the tab is opened', async () => {
    const screen = renderScreen();

    // Not fetched until the tab is open: the screen lands on "To do".
    expect(mockDue).not.toHaveBeenCalled();

    fireEvent.press(screen.getByText('Branch due'));

    await waitFor(() => expect(mockDue).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId('due-row-fu-1')).toBeTruthy());
    expect(screen.getByTestId('due-row-fu-2')).toBeTruthy();
  });

  it('names the branch context Pastoral rather than printing the column value', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('Branch due'));
    await waitFor(() => expect(screen.getByTestId('due-row-fu-1')).toBeTruthy());

    // "branch" is the raw contextKind and means nothing to a reader.
    expect(screen.queryByText(/branch · due/)).toBeNull();
    expect(screen.getByText(/Pastoral/)).toBeTruthy();
  });

  it('shows the due date as dd/mm/yyyy, not the ISO string it arrives as', async () => {
    const screen = renderScreen();
    fireEvent.press(screen.getByText('Branch due'));
    await waitFor(() => expect(screen.getByTestId('due-row-fu-1')).toBeTruthy());

    expect(screen.getByText(/01\/12\/2026/)).toBeTruthy();
    expect(screen.queryByText(/2026-12-01/)).toBeNull();
  });

  it('hides the tab entirely from someone with no branch:write', async () => {
    // A fellowship lead: real authority over their own group, none over the
    // branch. The server refuses this queue for them, so offering the tab
    // would be offering a 403.
    mockHeldCaps = ['fellowship:write'];
    const screen = renderScreen();

    expect(screen.queryByText('Branch due')).toBeNull();
    expect(screen.queryByText('First-timers')).toBeNull();
    expect(screen.getByText('To do')).toBeTruthy();
    expect(mockDue).not.toHaveBeenCalled();
  });

  it('sends ?queue=due to the personal To do tab, not to this one', async () => {
    /**
     * The home card that links here counts `listMyFollowups`, the caller's own
     * workload. Landing on the branch-wide tab would show a different and
     * larger number than the row the reader just tapped, so the parameter
     * keeps pointing at "To do" even though a tab literally named due now
     * exists.
     */
    mockQueueParam = 'due';
    renderScreen();

    await waitFor(() => expect(mockMeFollowups).toHaveBeenCalled());
    expect(mockDue).not.toHaveBeenCalled();
  });
});
