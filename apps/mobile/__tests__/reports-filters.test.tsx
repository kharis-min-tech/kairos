import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import Reports from '../app/reports';

const mockSummary = jest.fn();
const mockFrequency = jest.fn();

jest.mock('expo-router', () => ({
  useRouter: () => ({ back: jest.fn(), replace: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/components/motion/use-reduce-motion', () => ({ useReduceMotion: () => true }));
jest.mock('@/store/auth', () => ({
  useAuthStore: (select: (store: unknown) => unknown) => select({ user: { homeBranchId: 'home-1' } }),
}));
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: 'admin' }),
}));
jest.mock('@/lib/api-client', () => ({
  api: {
    departments: { list: async () => ({ data: { data: [{ id: 'choir-1', departmentName: 'Choir' }] } }) },
    fellowships: { list: async () => ({ data: { data: [] } }) },
    attendance: {
      summary: (filters: unknown) => mockSummary(filters),
      frequencyBuckets: (filters: unknown) => mockFrequency(filters),
      heatmap: async () => ({}),
      trends: async () => ({}),
      firstTimeReturning: async () => ({}),
      missingMembers: async () => ({}),
    },
  },
}));

test('applies report scope and windows together and removes scope without clearing the windows', async () => {
  mockSummary.mockResolvedValue({});
  mockFrequency.mockResolvedValue({});
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });

  render(<QueryClientProvider client={client}><Reports /></QueryClientProvider>);
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(await screen.findByRole('radio', { name: 'Choir' }));
  fireEvent.press(screen.getByRole('radio', { name: '12 weeks' }));
  fireEvent.press(screen.getByRole('radio', { name: '6 months' }));
  expect(mockSummary).toHaveBeenLastCalledWith({ weeks: 8 });

  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ weeks: 12, departmentId: 'choir-1' }));
  expect(mockFrequency).toHaveBeenLastCalledWith({ engagedWindowMonths: 6, departmentId: 'choir-1' });

  fireEvent.press(screen.getByRole('button', { name: 'Remove Choir filter' }));
  await waitFor(() => expect(mockSummary).toHaveBeenLastCalledWith({ weeks: 12 }));
  expect(mockFrequency).toHaveBeenLastCalledWith({ engagedWindowMonths: 6 });
});
