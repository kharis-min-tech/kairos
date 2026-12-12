import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { DormantAttendee, PaginatedResponse } from '@kairos/types';

let role: string = 'leader';
vi.mock('@/lib/auth-store', () => ({
  useAuthStore: (selector?: (s: { activeRole: string }) => unknown) =>
    selector ? selector({ activeRole: role }) : { activeRole: role },
}));

let attendees: PaginatedResponse<DormantAttendee> | undefined;
/** Every page the attendee hook was asked for, in order. */
const attendeePages: Array<number | undefined> = [];
let capabilities: { visibleFormTypes: string[]; canSeeAttendees: boolean } = {
  visibleFormTypes: ['altar_call'],
  canSeeAttendees: true,
};
const archiveMutate = vi.fn();

vi.mock('@/hooks/use-forms', () => ({
  useMyFormCapabilities: () => ({ data: capabilities, isLoading: false }),
  useDormantAttendees: (params?: { page?: number }) => {
    attendeePages.push(params?.page);
    return { data: attendees, isLoading: false, isError: false, error: null };
  },
  useArchiveAttendees: () => ({
    mutateAsync: archiveMutate,
    isPending: false,
    isError: false,
    error: null,
  }),
}));

import AttendeesPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const rows: DormantAttendee[] = [
  { id: 'p-1', firstName: 'Old', lastName: 'Lead', phone: '0700', createdAt: new Date('2026-01-01').toISOString(), hasEnrollment: false },
  { id: 'p-2', firstName: 'Stale', lastName: 'Shell', phone: null, createdAt: new Date('2026-01-02').toISOString(), hasEnrollment: true },
];

/** One page of `rows`, with however many pages behind it. */
function page(data: DormantAttendee[], over: Partial<PaginatedResponse<DormantAttendee>['meta']> = {}) {
  const meta = { page: 1, limit: 50, total: data.length, totalPages: 1, ...over };
  return { data, meta };
}

beforeEach(() => {
  vi.clearAllMocks();
  attendeePages.length = 0;
  role = 'leader';
  attendees = page(rows);
  capabilities = { visibleFormTypes: ['altar_call'], canSeeAttendees: true };
  archiveMutate.mockResolvedValue({ archived: 1 });
});

describe('AttendeesPage', () => {
  it('blocks a caller without canSeeAttendees', () => {
    capabilities = { visibleFormTypes: [], canSeeAttendees: false };
    render(<AttendeesPage />, { wrapper });
    expect(screen.getByText(/Not authorised/)).toBeInTheDocument();
  });

  it('renders dormant rows for a leader', () => {
    render(<AttendeesPage />, { wrapper });
    expect(screen.getByText('Old Lead')).toBeInTheDocument();
    expect(screen.getByText('Stale Shell')).toBeInTheDocument();
    expect(screen.getByText('Has enrollment')).toBeInTheDocument();
  });

  /**
   * The bulk action is an archive, so the label has to be honest about what
   * "all" reaches. It reaches the fifty rows that were fetched, not the four
   * hundred in the branch, and an admin who reads it the other way thinks
   * they archived the whole dormant list.
   */
  it('says the select-all box covers this page only', () => {
    attendees = page(rows, { total: 412, totalPages: 9 });
    render(<AttendeesPage />, { wrapper });
    expect(screen.getByRole('checkbox', { name: 'Select all on this page' })).toBeInTheDocument();
  });

  it('says how many of the total are on screen', () => {
    attendees = page(rows, { total: 412, totalPages: 9 });
    render(<AttendeesPage />, { wrapper });
    expect(screen.getByText(/Showing 1–2 of 412 attendees/)).toBeInTheDocument();
  });

  /** Nothing to page through, so prev/next would only ever be disabled. */
  it('shows no pagination controls when one page holds everything', () => {
    render(<AttendeesPage />, { wrapper });
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
  });

  it('asks the server for the next page rather than filtering what it has', async () => {
    attendees = page(rows, { total: 412, totalPages: 9 });
    const user = userEvent.setup();
    render(<AttendeesPage />, { wrapper });

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(attendeePages).toContain(2);
  });

  /**
   * A selection the user can no longer see, feeding a bulk archive, is the
   * worst version of this screen: they tick two rows, page on, tick two
   * more, and archive four people of whom they can only account for two.
   */
  it('drops the selection when the page changes', async () => {
    attendees = page(rows, { total: 412, totalPages: 9 });
    const user = userEvent.setup();
    render(<AttendeesPage />, { wrapper });

    await user.click(screen.getByRole('checkbox', { name: /Select Old Lead/ }));
    expect(screen.getByText(/1 selected/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.queryByText(/1 selected/)).not.toBeInTheDocument();
  });

  it('archives the selected ids after confirming', async () => {
    const user = userEvent.setup();
    render(<AttendeesPage />, { wrapper });

    await user.click(screen.getByRole('checkbox', { name: /Select Old Lead/ }));
    await user.click(screen.getByRole('button', { name: /Archive selected/ }));

    const dialog = await screen.findByRole('dialog');
    await user.click(within(dialog).getByRole('button', { name: /^Archive$/ }));

    await waitFor(() => expect(archiveMutate).toHaveBeenCalledTimes(1));
    expect(archiveMutate).toHaveBeenCalledWith({ memberIds: ['p-1'] });
  });
});
