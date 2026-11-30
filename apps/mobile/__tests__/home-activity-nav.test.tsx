import { fireEvent, render } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Home from '../app/(tabs)/index';

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

jest.mock('lucide-react-native', () => {
  const { View } = require('react-native');
  return { ChevronRight: View, TriangleAlert: View, Circle: View };
});

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: 'member-1', firstName: 'Ada' } }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    me: {
      home: async () => ({
        data: {
          altitude: 'branch',
          today: [{
            kind: 'fellowship_meeting',
            id: 'meeting-1',
            title: 'Upcoming meeting',
            at: '2026-11-02T12:00:00.000Z',
            refs: { fellowshipId: 'group-1', meetingId: 'meeting-1' },
          }],
          recentActivity: [
            {
              kind: 'fellowship_met',
              id: 'meeting-2',
              title: 'Fellowship met',
              at: '2026-11-01T12:00:00.000Z',
              refs: { fellowshipId: 'group-1', meetingId: 'meeting-2' },
            },
            {
              kind: 'form_submitted',
              id: 'submission-1',
              title: 'Baptism form submitted',
              at: '2026-11-01T12:00:00.000Z',
              refs: {},
            },
          ],
        },
      }),
    },
  },
}));

it('opens the meeting or submission named by a Home row', async () => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const screen = render(
    <QueryClientProvider client={client}>
      <Home />
    </QueryClientProvider>,
  );

  fireEvent.press(await screen.findByRole('button', { name: 'Upcoming meeting' }));
  fireEvent.press(screen.getByRole('button', { name: 'Fellowship met' }));
  fireEvent.press(screen.getByRole('button', { name: 'Baptism form submitted' }));

  expect(mockPush.mock.calls).toEqual([
    ['/fellowships/group-1/meetings/meeting-1'],
    ['/fellowships/group-1/meetings/meeting-2'],
    ['/forms/submissions/submission-1'],
  ]);
});
