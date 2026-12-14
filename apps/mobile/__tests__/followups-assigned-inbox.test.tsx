/**
 * The people assigned to the caller, in the mobile inbox.
 *
 * Being assigned a person is what confers the right to follow them up (ruled
 * 09/12/2026). Before it, a member with no grant had nothing on this screen at
 * all: the "To do" tab carried souls, group follow-ups and mentees, every one
 * of which needs a role.
 *
 * The item is unlike the other four in a way the tests here pin: it is
 * produced by the ASSIGNMENT, not by a follow-up row, so somebody nobody has
 * rung yet still appears. That is the point.
 */
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const mockMeFollowups = jest.fn();
const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, replace: jest.fn(), back: jest.fn() }),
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

/** An ordinary member: no grants at all. */
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({
    systemRole: 'member',
    grants: [],
    grantsOf: () => [],
    has: () => false,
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
      due: jest.fn(async () => ({ data: [] })),
      firstTimerQueue: jest.fn(async () => ({ data: [] })),
      noGroupQueue: jest.fn(async () => ({ data: [] })),
    },
  },
}));

import FollowUps from '../app/follow-ups';

const grace = {
  kind: 'assigned_member',
  id: 'assignment-1',
  memberId: 'grace-1',
  subjectName: 'Grace Mensah',
  photoUrl: null,
  phone: '07700 900123',
  email: 'grace@example.org',
  contextKind: 'branch',
  contextName: null,
  assignedAt: '2026-12-01T10:00:00.000Z',
  lastContactedAt: null,
};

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
  mockMeFollowups.mockResolvedValue({ data: [grace] });
});

describe('assigned people in the inbox', () => {
  it('shows an ordinary member the people assigned to them', async () => {
    const screen = renderScreen();

    // No grants, so none of the branch queues render. This tab is the whole
    // screen for them, and before the assignment model it was empty.
    await waitFor(() => expect(screen.getByText('Grace Mensah')).toBeTruthy());
    expect(screen.queryByText('Branch due')).toBeNull();
  });

  it('shows the number they need to ring', async () => {
    const screen = renderScreen();

    // An active assignment widens the directory for that one person. Everybody
    // else in the branch still shows name, photo and branch, so this number is
    // visible here and nowhere else.
    await waitFor(() => expect(screen.getByText('07700 900123')).toBeTruthy());
  });

  it('says never contacted rather than leaving the line blank', async () => {
    const screen = renderScreen();

    // The normal case for an assignment: handed over and not yet rung. A blank
    // line would read as a loading state.
    await waitFor(() => expect(screen.getByText('never contacted')).toBeTruthy());
  });

  it('opens the member page, where the log control lives', async () => {
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByText('Grace Mensah')).toBeTruthy());

    fireEvent.press(screen.getByText('Grace Mensah'));

    // Not a group follow-ups tab: an assignee may hold somebody in no group at
    // all, and the log-follow-up control is on the member's own page.
    expect(mockPush).toHaveBeenCalledWith('/members/grace-1');
  });

  it('can narrow the inbox to assigned people', async () => {
    mockMeFollowups.mockResolvedValue({
      data: [
        grace,
        {
          kind: 'soul',
          id: 'soul-1',
          subjectName: 'Daniel Owusu',
          status: 'Following Up',
          createdAt: '2026-12-02T10:00:00.000Z',
        },
      ],
    });
    const screen = renderScreen();
    await waitFor(() => expect(screen.getByText('Daniel Owusu')).toBeTruthy());

    fireEvent.press(screen.getByText('My people'));

    expect(screen.getByText('Grace Mensah')).toBeTruthy();
    expect(screen.queryByText('Daniel Owusu')).toBeNull();
  });
});
