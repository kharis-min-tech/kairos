import { useState } from 'react';
import { AccessibilityInfo } from 'react-native';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { BranchPicker } from './branch-picker';
import { api } from '@/lib/api-client';

jest.mock('@/lib/api-client', () => ({
  api: { branches: { listPublic: jest.fn() } },
}));

jest.mock('@/lib/haptics', () => ({ hapticLight: jest.fn() }));

jest.mock('react-native-safe-area-context', () => ({
  useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
}));

jest.mock('lucide-react-native', () => ({
  Check: () => null,
  ChevronDown: () => null,
  MapPin: () => null,
  Search: () => null,
  X: () => null,
}));

const listPublic = jest.mocked(api.branches.listPublic);
const publicBranches = [
  { id: 'central', branchName: 'Central', regionName: 'London' },
  { id: 'grace', branchName: 'Grace Chapel', regionName: 'West Midlands' },
] as Awaited<ReturnType<typeof api.branches.listPublic>>['data'];

function Field() {
  const [value, setValue] = useState('');
  return <BranchPicker value={value} onChange={setValue} />;
}

function openPicker() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } });
  render(
    <QueryClientProvider client={client}>
      <Field />
    </QueryClientProvider>,
  );
  fireEvent.press(screen.getByRole('button', { name: 'Home branch' }));
}

beforeEach(() => {
  listPublic.mockReset();
  jest.spyOn(AccessibilityInfo, 'isReduceMotionEnabled').mockResolvedValue(false);
  listPublic.mockResolvedValue({ success: true, data: publicBranches });
});

test('searches by branch and region, selects a match, and resets the search when reopened', async () => {
  openPicker();
  await screen.findByRole('radio', { name: 'Central, London' });
  const search = screen.getByLabelText('Search branches');
  fireEvent.changeText(search, '  midlands chapel ');
  expect(screen.queryByRole('radio', { name: 'Central, London' })).toBeNull();
  fireEvent.press(screen.getByRole('radio', { name: 'Grace Chapel, West Midlands' }));

  const field = screen.getByRole('button', { name: 'Home branch' });
  expect(field.props.accessibilityValue.text).toBe('Grace Chapel · West Midlands');
  fireEvent.press(field);

  expect(screen.getByLabelText('Search branches').props.value).toBe('');
  expect(await screen.findByRole('radio', { name: 'Grace Chapel, West Midlands', checked: true })).toBeTruthy();
  expect(screen.getAllByRole('radio')[0]?.props.accessibilityLabel).toBe('Grace Chapel, West Midlands');
});

test('shows when the query has no matches and lets the user clear it', async () => {
  openPicker();
  await screen.findByRole('radio', { name: 'Central, London' });
  fireEvent.changeText(screen.getByLabelText('Search branches'), 'Glasgow');
  expect(screen.getByText('No branches match your search.')).toBeTruthy();
  fireEvent.press(screen.getByRole('button', { name: 'Clear branch search' }));
  expect(await screen.findByRole('radio', { name: 'Central, London' })).toBeTruthy();
});

test('shows loading and lets the user retry a failed branch request', async () => {
  let failRequest: (error: Error) => void = () => {};
  listPublic.mockReturnValueOnce(new Promise((_, reject) => { failRequest = reject; }));
  openPicker();

  expect(screen.getByText('Loading branches…')).toBeTruthy();
  await act(async () => { failRequest(new Error('Offline')); });
  fireEvent.press(await screen.findByRole('button', { name: 'Try again' }));

  await waitFor(() => expect(listPublic).toHaveBeenCalledTimes(2));
  expect(await screen.findByRole('radio', { name: 'Central, London' })).toBeTruthy();
});
