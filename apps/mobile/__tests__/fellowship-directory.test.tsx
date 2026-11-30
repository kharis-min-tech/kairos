import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FellowshipsDirectory from '../app/fellowships/index';

const mockList = jest.fn();
let mockSystemRole = 'admin';
let mockBranchRead = true;

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn(), back: jest.fn() }),
}));
jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});
jest.mock('@/lib/capabilities', () => ({
  useCapabilities: () => ({ systemRole: mockSystemRole, has: (capability: string) => mockSystemRole === 'admin' || (capability === 'branch:read' && mockBranchRead) }),
}));
jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: 'member-1', homeBranchId: 'home-1' } }),
}));
jest.mock('@/lib/api-client', () => ({
  api: { fellowships: { list: (...args: unknown[]) => mockList(...args) } },
}));
jest.mock('@/components/motion/use-reduce-motion', () => ({ useReduceMotion: () => true }));

function renderDirectory() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(
    <QueryClientProvider client={client}>
      <FellowshipsDirectory />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockSystemRole = 'admin';
  mockBranchRead = true;
  mockList.mockReset().mockResolvedValue({
    success: true,
    data: { data: [], meta: { page: 1, totalPages: 1, total: 0 } },
  });
});

it('changes branch scope and type together and can reset both', async () => {
  const screen = renderDirectory();
  await waitFor(() => expect(mockList).toHaveBeenCalledWith(expect.objectContaining({ branchId: 'home-1' })));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('radio', { name: 'All available branches' }));
  fireEvent.press(screen.getByRole('radio', { name: 'K-Groups' }));
  expect(mockList).not.toHaveBeenCalledWith(expect.objectContaining({ branchId: undefined }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({
    branchId: undefined,
    fellowshipType: 'K-Groups',
  })));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('button', { name: 'Reset filters' }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockList).toHaveBeenLastCalledWith(expect.objectContaining({
    branchId: 'home-1',
    fellowshipType: undefined,
  })));
});

it('does not offer all branches to a branch-scoped reader', async () => {
  mockSystemRole = 'member';
  const screen = renderDirectory();
  await screen.findByText('No fellowships found');
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  expect(screen.queryByRole('radio', { name: 'All available branches' })).toBeNull();
  expect(screen.getByRole('radio', { name: 'Any type' })).toBeTruthy();
});
