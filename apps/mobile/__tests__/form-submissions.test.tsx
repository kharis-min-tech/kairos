import { act, fireEvent, render, waitFor } from '@testing-library/react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import FormSubmissions from '../app/forms/submissions';
import SubmissionDetail from '../app/forms/submissions/[id]';
import MyFormSubmissions from '../app/my-form-submissions';

const mockCapabilities = jest.fn();
const mockList = jest.fn();
const mockGet = jest.fn();
const mockMine = jest.fn();
const mockPush = jest.fn();
const mockReplace = jest.fn();
const mockRouter = { push: mockPush, replace: mockReplace, back: jest.fn() };

jest.mock('expo-router', () => ({
  useRouter: () => mockRouter,
  useLocalSearchParams: () => ({ id: 'sub-1' }),
}));

jest.mock('react-native-safe-area-context', () => {
  const { View } = require('react-native');
  return { SafeAreaView: View };
});

jest.mock('lucide-react-native', () => {
  const { View } = require('react-native');
  return {
    ChevronLeft: View,
    ChevronRight: View,
    Search: View,
    MapPin: View,
    SlidersHorizontal: View,
    X: View,
    Check: View,
  };
});

jest.mock('@/store/auth', () => ({
  useAuthStore: (selector: (state: unknown) => unknown) =>
    selector({ user: { id: 'member-1', homeBranchId: 'branch-1', systemRole: 'member' } }),
}));

jest.mock('@/lib/api-client', () => ({
  api: {
    forms: {
      myCapabilities: () => mockCapabilities(),
      mySubmissions: () => mockMine(),
      submissions: {
        list: (...args: unknown[]) => mockList(...args),
        get: (...args: unknown[]) => mockGet(...args),
      },
    },
  },
}));

const visitor = {
  id: 'sub-1',
  formType: 'first_time_visitor',
  status: 'new',
  branchName: 'London Central',
  createdAt: '2026-11-02T12:00:00.000Z',
  payload: {
    firstName: 'Ada',
    lastName: 'Lovelace',
    broughtChildren: true,
    children: [{ firstName: 'Byron', lastName: 'Lovelace' }],
  },
};

const dedication = {
  ...visitor,
  id: 'sub-2',
  formType: 'baby_dedication',
  status: 'reviewed',
  payload: { babyFullName: 'Grace Hopper' },
};

function renderScreen(screen: React.ReactElement) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: 0 } } });
  return render(<QueryClientProvider client={client}>{screen}</QueryClientProvider>);
}

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  mockCapabilities.mockResolvedValue({
    data: { visibleFormTypes: ['first_time_visitor', 'baby_dedication'] },
  });
  mockList.mockResolvedValue({ data: [visitor, dedication] });
  mockGet.mockResolvedValue({ data: visitor });
  mockMine.mockResolvedValue({ data: [visitor, dedication] });
});

afterEach(() => {
  act(() => jest.runOnlyPendingTimers());
  jest.useRealTimers();
});

it('lets an API-authorised reviewer search and open a submission by the name on it', async () => {
  const screen = renderScreen(<FormSubmissions />);
  expect(await screen.findByText('Grace Hopper')).toBeTruthy();

  fireEvent.changeText(screen.getByLabelText('Search submissions'), '  grace hopper ');
  expect(screen.queryByText('Ada Lovelace')).toBeNull();
  fireEvent.press(screen.getByText('Grace Hopper'));
  expect(mockPush).toHaveBeenCalledWith('/forms/submissions/sub-2');
  expect(mockReplace).not.toHaveBeenCalled();
});

it('only offers reviewable forms and combines form and status filters', async () => {
  const screen = renderScreen(<FormSubmissions />);
  await screen.findByText('Grace Hopper');

  fireEvent.press(screen.getByLabelText('Filters'));
  const dedicationFilter = screen.getByRole('radio', { name: 'Baby Dedication' });
  expect(screen.queryByRole('radio', { name: 'Baptism' })).toBeNull();
  fireEvent.press(dedicationFilter);
  fireEvent.press(screen.getByRole('radio', { name: 'Reviewed' }));
  mockList.mockResolvedValueOnce({ data: [dedication] });
  fireEvent.press(screen.getByText('Apply filters'));

  await screen.findByText('Grace Hopper');
  expect(screen.queryByText('Ada Lovelace')).toBeNull();
  await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({
    formType: 'baby_dedication',
    status: 'reviewed',
  }));
});

it('removes one applied filter without resetting the other', async () => {
  const screen = renderScreen(<FormSubmissions />);
  await screen.findByText('Grace Hopper');
  fireEvent.press(screen.getByLabelText('Filters'));
  fireEvent.press(screen.getByRole('radio', { name: 'Baby Dedication' }));
  fireEvent.press(screen.getByRole('radio', { name: 'Reviewed' }));
  fireEvent.press(screen.getByText('Apply filters'));
  fireEvent.press(screen.getByRole('button', { name: 'Remove Baby Dedication filter' }));
  await waitFor(() => expect(mockList).toHaveBeenLastCalledWith({ formType: undefined, status: 'reviewed' }));
  expect(screen.getByRole('button', { name: 'Remove Reviewed filter' })).toBeTruthy();
});

it('redirects after access is resolved and makes no list request for personal-only access', async () => {
  mockCapabilities.mockResolvedValueOnce({ data: { visibleFormTypes: [] } });
  renderScreen(<FormSubmissions />);

  await waitFor(() => expect(mockReplace).toHaveBeenCalledWith('/my-form-submissions'));
  expect(mockList).not.toHaveBeenCalled();
});

it('shows real answers for children entries in submission details', async () => {
  const screen = renderScreen(<SubmissionDetail />);

  expect(await screen.findByText('Children with you')).toBeTruthy();
  expect(screen.getByText('Child 1')).toBeTruthy();
  expect(screen.getByText('Byron')).toBeTruthy();
  expect(screen.getByText('Yes')).toBeTruthy();
});

it('shows an error and makes the failed review list request retryable', async () => {
  mockList.mockRejectedValueOnce(new Error('Offline'));
  const screen = renderScreen(<FormSubmissions />);

  expect(await screen.findByText('Couldn’t load submissions.')).toBeTruthy();
  fireEvent.press(screen.getByText('Try again'));
  expect(await screen.findByText('Ada Lovelace')).toBeTruthy();
});

it('searches the personal history without mixing reviewer results into it', async () => {
  const screen = renderScreen(<MyFormSubmissions />);
  expect(await screen.findByText('Grace Hopper')).toBeTruthy();

  fireEvent.changeText(screen.getByLabelText('Search your submissions'), 'visitor');
  expect(screen.queryByText('Grace Hopper')).toBeNull();
  fireEvent.press(screen.getByText('Ada Lovelace'));
  expect(mockPush).toHaveBeenCalledWith('/forms/submissions/sub-1');
  expect(mockList).not.toHaveBeenCalled();
});

it('combines search and both filters in personal history without querying the API again', async () => {
  const screen = renderScreen(<MyFormSubmissions />);
  expect(await screen.findByText('Grace Hopper')).toBeTruthy();
  fireEvent.changeText(screen.getByLabelText('Search your submissions'), 'London');
  fireEvent.press(screen.getByLabelText('Filters'));
  expect(screen.queryByRole('radio', { name: 'Baptism' })).toBeNull();
  fireEvent.press(screen.getByRole('radio', { name: 'Baby Dedication' }));
  fireEvent.press(screen.getByRole('radio', { name: 'New' }));
  fireEvent.press(screen.getByText('Apply filters'));

  expect(screen.getByText('No matching submissions')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Remove New filter' }));
  expect(screen.getByText('Grace Hopper')).toBeTruthy();
  expect(screen.queryByText('Ada Lovelace')).toBeNull();
  expect(screen.getByDisplayValue('London')).toBeTruthy();
  expect(mockMine).toHaveBeenCalledTimes(1);
  expect(mockList).not.toHaveBeenCalled();
});

it('keeps the name and contact details out of an anonymous testimony', async () => {
  mockGet.mockResolvedValueOnce({
    data: {
      ...visitor,
      formType: 'testimony',
      payload: {
        firstName: 'Ada',
        lastName: 'Lovelace',
        phone: '07111111111',
        details: 'The testimony can still be read.',
        shareAnonymously: true,
      },
    },
  });
  const screen = renderScreen(<SubmissionDetail />);

  expect(await screen.findByText('The testimony can still be read.')).toBeTruthy();
  expect(screen.queryByText('Ada')).toBeNull();
  expect(screen.queryByText('07111111111')).toBeNull();
});
