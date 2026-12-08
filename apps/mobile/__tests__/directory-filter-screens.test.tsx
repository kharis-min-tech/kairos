import { fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import MembersDirectory from '../app/members/index';
import DepartmentsDirectory from '../app/departments/index';
import OutreachDirectory from '../app/outreach/index';
import SoulsDirectory from '../app/souls/index';

const mockMembers = jest.fn();
const mockDepartments = jest.fn();
const mockOutreach = jest.fn();
const mockSouls = jest.fn();
let mockAdmin = true;

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return {
    SafeAreaView: View,
    useSafeAreaInsets: () => ({ top: 0, right: 0, bottom: 0, left: 0 }),
  };
});
jest.mock('@/components/motion/use-reduce-motion', () => ({ useReduceMotion: () => true }));
jest.mock('@/lib/capabilities', () => ({
  DIRECTORY_CAPABILITIES: ['members:read'],
  useCapabilities: () => ({
    systemRole: mockAdmin ? 'admin' : 'member',
    has: (capability: string) => mockAdmin || capability === 'members:read',
  }),
  useRequireCapability: jest.fn(),
}));
jest.mock('@/store/auth', () => ({
  useAuthStore: (select: (state: unknown) => unknown) =>
    select({ user: { id: 'member-1', homeBranchId: 'branch-1' } }),
}));
jest.mock('@/lib/api-client', () => ({
  api: {
    members: { list: (...args: unknown[]) => mockMembers(...args) },
    departments: {
      list: (...args: unknown[]) => mockDepartments(...args),
      listGlobal: async () => ({ data: [{ id: 'choir', departmentName: 'Choir' }] }),
    },
    outreach: { programs: { list: (...args: unknown[]) => mockOutreach(...args) } },
    souls: { list: (...args: unknown[]) => mockSouls(...args) },
  },
}));

const emptyPage = { data: { data: [], meta: { page: 1, totalPages: 1, total: 0 } } };

function renderDirectory(Directory: React.ComponentType) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}><Directory /></QueryClientProvider>);
}

beforeEach(() => {
  mockAdmin = true;
  for (const list of [mockMembers, mockDepartments, mockOutreach, mockSouls]) {
    list.mockReset().mockResolvedValue(emptyPage);
  }
});

it('keeps approval filters limited to authorized users and discards un-applied filters', async () => {
  mockAdmin = false;
  const screen = renderDirectory(MembersDirectory);
  await waitFor(() => expect(mockMembers).toHaveBeenCalledTimes(1));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  expect(screen.queryByRole('radio', { name: 'Pending' })).toBeNull();
  fireEvent.press(screen.getByRole('radio', { name: 'Attendees' }));
  fireEvent.press(screen.getByRole('button', { name: 'Close filters' }));
  expect(mockMembers).toHaveBeenCalledTimes(1);

  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Attendees' }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockMembers).toHaveBeenLastCalledWith(expect.objectContaining({
    memberType: 'attendee', approvalStatus: undefined,
  })));
  fireEvent.press(screen.getByRole('button', { name: 'Remove Attendees filter' }));
  await waitFor(() => expect(mockMembers).toHaveBeenLastCalledWith(expect.objectContaining({
    memberType: undefined,
  })));
});

it('applies branch scope and catalogue type together for departments', async () => {
  const screen = renderDirectory(DepartmentsDirectory);
  await waitFor(() => expect(mockDepartments).toHaveBeenCalledWith(expect.objectContaining({ branchId: 'branch-1' })));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('radio', { name: 'All available branches' }));
  fireEvent.press(await screen.findByRole('radio', { name: 'Choir' }));
  expect(mockDepartments).toHaveBeenCalledTimes(1);
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockDepartments).toHaveBeenLastCalledWith(expect.objectContaining({
    branchId: undefined, departmentId: 'choir',
  })));
});

it('keeps the Outreach default active and can remove or reset a status filter', async () => {
  const screen = renderDirectory(OutreachDirectory);
  await waitFor(() => expect(mockOutreach).toHaveBeenLastCalledWith(expect.objectContaining({ isCompleted: false })));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Completed' }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockOutreach).toHaveBeenLastCalledWith(expect.objectContaining({ isCompleted: true })));
  fireEvent.press(screen.getByRole('button', { name: 'Remove Completed filter' }));
  await waitFor(() => expect(mockOutreach).toHaveBeenLastCalledWith(expect.objectContaining({ isCompleted: undefined })));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('button', { name: 'Reset filters' }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockOutreach).toHaveBeenLastCalledWith(expect.objectContaining({ isCompleted: false })));
});

it('combines a pipeline status with overdue follow-ups for Souls', async () => {
  const screen = renderDirectory(SoulsDirectory);
  await waitFor(() => expect(mockSouls).toHaveBeenCalledTimes(1));
  fireEvent.press(screen.getByRole('button', { name: 'Filters' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Following Up' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Overdue follow-ups' }));
  fireEvent.press(screen.getByRole('button', { name: 'Apply filters' }));
  await waitFor(() => expect(mockSouls).toHaveBeenLastCalledWith(expect.objectContaining({
    status: 'Following Up', overdueOnly: true,
  })));
});
