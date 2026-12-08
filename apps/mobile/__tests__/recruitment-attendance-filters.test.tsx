import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import Recruitment from '../app/departments/[id]/recruitment';
import FellowshipAttendance from '../app/fellowships/[id]/attendance';
import MyAttendance from '../app/my-attendance';
import MissingMembers from '../app/reports/missing-members';

const mockRecruitment = jest.fn();
const mockFellowshipAttendance = jest.fn();
const mockMyAttendance = jest.fn();
const mockMissingMembers = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn() }),
  useLocalSearchParams: () => ({ id: 'group-1' }),
}));

jest.mock('react-native-safe-area-context', () => ({
  SafeAreaView: require('react-native').View,
}));

jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin', has: () => true }),
  useRequireCapability: jest.fn(),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    departments: {
      get: async () => ({ data: null }),
      joinRequests: { list: (...args: unknown[]) => mockRecruitment(...args) },
    },
    fellowships: { get: async () => ({ data: null }) },
    attendance: {
      fellowshipReport: (...args: unknown[]) => mockFellowshipAttendance(...args),
      mine: (...args: unknown[]) => mockMyAttendance(...args),
      missingMembers: (...args: unknown[]) => mockMissingMembers(...args),
    },
  },
}));

beforeEach(() => {
  jest.useFakeTimers();
  mockRecruitment.mockReset().mockResolvedValue({ data: [] });
  mockFellowshipAttendance.mockReset().mockResolvedValue({ data: null });
  mockMyAttendance.mockReset().mockResolvedValue({ data: null });
  mockMissingMembers.mockReset().mockResolvedValue({ data: [] });
});

afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

it.each([
  ['recruitment', Recruitment, mockRecruitment, 'All', ['group-1', { stage: 'open' }], ['group-1', { stage: 'all' }]] as const,
  ['fellowship attendance', FellowshipAttendance, mockFellowshipAttendance, '4 weeks', ['group-1', { weeks: 8 }], ['group-1', { weeks: 4 }]] as const,
  ['my attendance', MyAttendance, mockMyAttendance, '4 weeks', [{ weeks: 12 }], [{ weeks: 4 }]] as const,
  ['missing members', MissingMembers, mockMissingMembers, '6 services', [{ services: 3 }], [{ services: 6 }]] as const,
])('applies and removes the %s filter', async (_name, Screen, request, option, initial, applied) => {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  const screen = render(<QueryClientProvider client={client}><Screen /></QueryClientProvider>);
  await waitFor(() => expect(request).toHaveBeenCalledWith(...initial));

  fireEvent.press(screen.getByLabelText('Filters'));
  fireEvent.press(screen.getByRole('radio', { name: option }));
  expect(request).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByLabelText('Close filters'));

  fireEvent.press(screen.getByLabelText('Filters'));
  expect(screen.getByRole('radio', { name: option }).props.accessibilityState.checked).toBe(false);
  fireEvent.press(screen.getByRole('radio', { name: option }));
  fireEvent.press(screen.getByText('Apply filters'));

  await waitFor(() => expect(request).toHaveBeenLastCalledWith(...applied));
  fireEvent.press(screen.getByLabelText(`Remove ${option} filter`));
  await waitFor(() => expect(request).toHaveBeenLastCalledWith(...initial));
});
