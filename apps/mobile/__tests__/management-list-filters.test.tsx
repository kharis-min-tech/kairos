import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Approvals from '../app/approvals';
import FollowUps from '../app/follow-ups';
import Attendance from '../app/attendance/[id]';
import MembershipInterest from '../app/membership/interest';
import SwapRequests from '../app/rota-admin/[branchDeptId]/swap-requests';

const mockInterest = jest.fn();
const mockSwaps = jest.fn();
const mockRouter = { back: jest.fn(), push: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: 'service-1', branchDeptId: 'department-1' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin', has: () => true }),
  useRequireCapability: jest.fn(),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    attendance: {
      getService: async () => ({
        data: { serviceType: 'Sunday', serviceDate: '2026-11-01', serviceTitle: 'Sunday service' },
      }),
      listAttendance: async () => ({
        data: [
          { memberId: 'a', memberFirstName: 'Ada', memberLastName: 'Lovelace', attendanceStatus: 'Present' },
          { memberId: 'b', memberFirstName: 'Grace', memberLastName: 'Hopper', attendanceStatus: 'Late' },
        ],
      }),
    },
    me: {
      approvals: async () => ({
        data: [
          { kind: 'member_signup', id: 'a', subjectName: 'Ada Lovelace' },
          { kind: 'fellowship_join', id: 'b', subjectName: 'Grace Hopper' },
        ],
      }),
      followups: async () => ({
        data: [
          { kind: 'soul', id: 'a', subjectName: 'Ada Lovelace' },
          { kind: 'fellowship_followup', id: 'b', subjectName: 'Grace Hopper' },
        ],
      }),
    },
    membership: {
      interest: { list: (...args: unknown[]) => mockInterest(...args) },
      cohorts: { list: async () => ({ data: { cohorts: [] } }) },
    },
    departments: {
      get: async () => ({ data: null }),
      rota: { listSwapRequests: (...args: unknown[]) => mockSwaps(...args) },
    },
  },
}));

function renderScreen(screen: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{screen}</QueryClientProvider>);
}

beforeEach(() => {
  jest.useFakeTimers();
  mockInterest.mockReset().mockResolvedValue({ data: { interest: [] } });
  mockSwaps.mockReset().mockResolvedValue({ data: [] });
});

afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

it.each([
  ['approvals', Approvals, 'Fellowships'] as const,
  ['follow-ups', FollowUps, 'Fellowships'] as const,
  ['attendance', Attendance, 'Late'] as const,
])('applies and removes the %s filter', async (_label, Screen, option) => {
  const screen = renderScreen(<Screen />);
  expect(await screen.findByText('Ada Lovelace')).toBeTruthy();

  fireEvent.press(screen.getByLabelText('Filters'));
  fireEvent.press(screen.getByRole('radio', { name: option }));
  fireEvent.press(screen.getByText('Apply filters'));

  expect(screen.queryByText('Ada Lovelace')).toBeNull();
  expect(screen.getByText('Grace Hopper')).toBeTruthy();

  fireEvent.press(screen.getByLabelText(`Remove ${option} filter`));
  expect(screen.getByText('Ada Lovelace')).toBeTruthy();
});

it.each([
  ['membership', MembershipInterest, 'Admitted', () => mockInterest, [{ status: 'waiting' }], [{ status: 'admitted' }]] as const,
  ['rotas', SwapRequests, 'Approved', () => mockSwaps, ['department-1', { status: 'pending' }], ['department-1', { status: 'approved' }]] as const,
])('requests the default %s status until a draft is applied', async (_label, Screen, option, request, initial, next) => {
  const screen = renderScreen(<Screen />);
  await waitFor(() => expect(request()).toHaveBeenCalledWith(...initial));

  fireEvent.press(screen.getByLabelText('Filters'));
  fireEvent.press(screen.getByRole('radio', { name: option }));
  expect(request()).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByText('Apply filters'));

  await waitFor(() => expect(request()).toHaveBeenLastCalledWith(...next));

  fireEvent.press(screen.getByLabelText('Filters'));
  fireEvent.press(screen.getByLabelText('Reset filters'));
  fireEvent.press(screen.getByLabelText('Close filters'));
  expect(request()).toHaveBeenLastCalledWith(...next);
  expect(request()).toHaveBeenCalledTimes(2);

  fireEvent.press(screen.getByLabelText(`Remove ${option} filter`));
  await waitFor(() => expect(request()).toHaveBeenLastCalledWith(...initial));
});
