import { fireEvent, render, screen } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FellowshipDetail from '../app/fellowships/[id]';
import MyFellowship from '../app/my-fellowship';
import MeetingDetail from '../app/fellowships/[id]/meetings/[meetingId]';

const mockPush = jest.fn();
const mockMeetingList = jest.fn();
const mockHas = jest.fn();
const mockFellowship = {
  id: 'fellowship-1',
  fellowshipName: 'Central Fellowship',
  fellowshipType: 'Regional',
  branchId: 'branch-1',
};
const mockUpcoming = {
  id: 'next',
  meetingDate: '2099-01-02T00:00:00.000Z',
  meetingTitle: 'Next meeting',
  location: 'Main hall',
  meetingTopic: 'Community',
  meetingNotes: 'Leader notes',
};
const mockPast = {
  id: 'past',
  meetingDate: '2000-01-02T00:00:00.000Z',
  meetingTitle: 'Past meeting',
};

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush, back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'fellowship-1', meetingId: 'next' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    SafeAreaView: ({ children }: { children: React.ReactNode }) =>
      React.createElement(View, null, children),
  };
});

jest.mock('lucide-react-native', () => new Proxy({}, { get: () => () => null }));
jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (s: { user: { id: string } }) => unknown) =>
    selector({ user: { id: 'member-1' } }),
}));
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ has: mockHas }),
}));
jest.mock('@/components/member-picker-sheet', () => ({ MemberPickerSheet: () => null }));
jest.mock('@/lib/api-client', () => ({
  api: {
    fellowships: {
      get: async () => ({ data: mockFellowship }),
      list: async () => ({ data: { data: [mockFellowship] } }),
      members: { list: async () => ({ data: [{ id: 'fm-1', memberId: 'member-1' }] }) },
      meetings: { list: (...args: unknown[]) => mockMeetingList(...args) },
      joinRequests: {
        listMine: async () => ({ data: [] }),
        list: async () => ({ data: [] }),
      },
    },
  },
}));

function renderScreen(Component: React.ComponentType) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={client}>
      <Component />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  jest.clearAllMocks();
  mockHas.mockReturnValue(false);
  mockMeetingList.mockResolvedValue({ data: [mockPast, mockUpcoming] });
});

it.each([FellowshipDetail, MyFellowship])(
  'opens upcoming and past meetings from %p',
  async (Component) => {
    renderScreen(Component);

    fireEvent.press(await screen.findByRole('button', { name: /Next meeting/i }));
    expect(mockPush).toHaveBeenLastCalledWith('/fellowships/fellowship-1/meetings/next');

    fireEvent.press(screen.getByRole('button', { name: /Past meeting/i }));
    expect(mockPush).toHaveBeenLastCalledWith('/fellowships/fellowship-1/meetings/past');
  },
);

it('shows the meeting details without the register or leader notes to members', async () => {
  renderScreen(MeetingDetail);

  expect(await screen.findByText('Main hall')).toBeTruthy();
  expect(screen.getByText('Community')).toBeTruthy();
  expect(screen.queryByText('Leader notes')).toBeNull();
  expect(screen.queryByRole('button', { name: 'Open register' })).toBeNull();
});

it('links leaders with meeting write access to the register', async () => {
  mockHas.mockImplementation((cap) => cap === 'fellowship:write');
  renderScreen(MeetingDetail);

  const register = await screen.findByRole('button', { name: 'Open register' });
  expect(screen.getByText('Leader notes')).toBeTruthy();
  fireEvent.press(register);
  expect(mockPush).toHaveBeenCalledWith('/rollcall/fellowship-1/next');
});

it('shows a load failure with a retry instead of claiming the meeting is missing', async () => {
  mockMeetingList.mockRejectedValueOnce(new Error('Offline'));
  renderScreen(MeetingDetail);

  fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));
  expect(await screen.findByText('Main hall')).toBeTruthy();
});

it('lets members open older meetings without crowding the default view', async () => {
  mockMeetingList.mockResolvedValue({
    data: [
      mockPast,
      ...Array.from({ length: 5 }, (_, index) => ({
        ...mockPast,
        id: `recent-${index}`,
        meetingDate: `2001-01-0${index + 1}T00:00:00.000Z`,
        meetingTitle: `Recent meeting ${index + 1}`,
      })),
    ],
  });
  renderScreen(MyFellowship);

  const showOlder = await screen.findByRole('button', { name: 'Show older meetings' });
  expect(screen.queryByRole('button', { name: /Past meeting/i })).toBeNull();
  fireEvent.press(showOlder);
  fireEvent.press(screen.getByRole('button', { name: /Past meeting/i }));
  expect(mockPush).toHaveBeenLastCalledWith('/fellowships/fellowship-1/meetings/past');
});
