import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

const recordMutate = vi.fn();
const fetchNextPage = vi.fn();

type RosterRowData = {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  status: string | null;
};
type RosterPage = {
  data: RosterRowData[];
  meta: { page: number; limit: number; total: number; totalPages: number };
  summary: { roster: number; checkedIn: number };
};

/** The pages the mocked infinite query hands back, newest set per test. */
let rosterPages: RosterPage[] = [];
let hasNextPage = false;

/**
 * TanStack hands back the same `data` object between renders, and the panel
 * derives `rows` from it with `useMemo`. A mock that built a fresh wrapper
 * on every render made `rows` a new array each time, which re-ran the
 * mark-seeding effect for ever and hung the suite. Rebuild the wrapper only
 * when a test has swapped `rosterPages`.
 */
let rosterData: { pages: RosterPage[] } = { pages: rosterPages };

vi.mock('@/hooks/use-attendance', () => ({
  useServiceRosterPages: () => {
    if (rosterData.pages !== rosterPages) rosterData = { pages: rosterPages };
    return {
      data: rosterData,
      isLoading: false,
      isError: false,
      error: null,
      hasNextPage,
      isFetchingNextPage: false,
      fetchNextPage,
    };
  },
  useRecordAttendance: () => ({ mutateAsync: recordMutate, isPending: false }),
}));

function page(rows: RosterRowData[], over: Partial<RosterPage> = {}): RosterPage {
  return {
    data: rows,
    meta: { page: 1, limit: 50, total: rows.length, totalPages: 1 },
    summary: { roster: rows.length, checkedIn: 0 },
    ...over,
  };
}

// Avoid the real debounce timer so search-driven re-render is synchronous in tests.
vi.mock('@/hooks/use-debounced', () => ({ useDebounced: <T,>(v: T) => v }));

import { CheckInPanel } from './check-in-panel';

beforeEach(() => {
  vi.clearAllMocks();
  recordMutate.mockResolvedValue({ recorded: 1 });
  hasNextPage = false;
  rosterPages = [
    page([
      { memberId: 'm1', firstName: 'Ada', lastName: 'Lovelace', photoUrl: null, status: null },
      { memberId: 'm2', firstName: 'Alan', lastName: 'Turing', photoUrl: null, status: null },
    ]),
  ];
});

describe('CheckInPanel', () => {
  it('renders roster rows', () => {
    render(<CheckInPanel serviceId="svc-1" />);
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Alan Turing')).toBeInTheDocument();
  });

  it('marking a member Present and saving sends an existing-member entry', async () => {
    const user = userEvent.setup();
    render(<CheckInPanel serviceId="svc-1" />);

    await user.click(screen.getByRole('button', { name: 'Mark Ada Lovelace Present' }));
    await user.click(screen.getByRole('button', { name: /Save attendance/ }));

    await waitFor(() => expect(recordMutate).toHaveBeenCalledTimes(1));
    expect(recordMutate).toHaveBeenCalledWith({
      entries: [{ memberId: 'm1', status: 'Present' }],
    });
  });

  it('present-only: an unmarked member is not in the submitted entries', async () => {
    const user = userEvent.setup();
    render(<CheckInPanel serviceId="svc-1" />);

    await user.click(screen.getByRole('button', { name: 'Mark Ada Lovelace Present' }));
    await user.click(screen.getByRole('button', { name: /Save attendance/ }));

    await waitFor(() => expect(recordMutate).toHaveBeenCalledTimes(1));
    const entries = recordMutate.mock.calls[0]![0].entries;
    expect(entries).toHaveLength(1);
    expect(entries.some((e: { memberId?: string }) => e.memberId === 'm2')).toBe(false);
  });

  it('adding a first-time visitor sends a visitor entry', async () => {
    const user = userEvent.setup();
    render(<CheckInPanel serviceId="svc-1" />);

    await user.click(screen.getByRole('button', { name: /Add first-time visitor/ }));
    await user.type(screen.getByLabelText('First name'), 'Grace');
    await user.type(screen.getByLabelText('Last name'), 'Hopper');
    await user.type(screen.getByLabelText(/Phone/), '07123');
    await user.click(screen.getByRole('button', { name: /^Add visitor$/ }));

    await user.click(screen.getByRole('button', { name: /Save attendance/ }));

    await waitFor(() => expect(recordMutate).toHaveBeenCalledTimes(1));
    expect(recordMutate).toHaveBeenCalledWith({
      entries: [
        { visitor: { firstName: 'Grace', lastName: 'Hopper', phone: '07123' }, status: 'Present' },
      ],
    });
  });

  it('pre-populates marks from the roster existing status', async () => {
    rosterPages = [
      page([
        {
          memberId: 'm1',
          firstName: 'Ada',
          lastName: 'Lovelace',
          photoUrl: null,
          status: 'Present',
        },
      ]),
    ];
    const user = userEvent.setup();
    render(<CheckInPanel serviceId="svc-1" />);

    // Already counts as marked, so save sends it without any clicks.
    await user.click(screen.getByRole('button', { name: /Save attendance/ }));
    await waitFor(() => expect(recordMutate).toHaveBeenCalledTimes(1));
    expect(recordMutate.mock.calls[0]![0].entries).toEqual([{ memberId: 'm1', status: 'Present' }]);
  });

  it('renders every loaded page, not just the first', () => {
    // The defect this replaced: the panel asked for 50 rows and had no way
    // to reach row 51, so a branch of 250 could not be fully checked in.
    rosterPages = [
      page([
        { memberId: 'm1', firstName: 'Ada', lastName: 'Lovelace', photoUrl: null, status: null },
      ]),
      page([
        { memberId: 'm2', firstName: 'Alan', lastName: 'Turing', photoUrl: null, status: null },
      ]),
    ];
    render(<CheckInPanel serviceId="svc-1" />);
    expect(screen.getByText('Ada Lovelace')).toBeInTheDocument();
    expect(screen.getByText('Alan Turing')).toBeInTheDocument();
  });

  it('offers a way to reach the rest of the roll, and asks for it', async () => {
    hasNextPage = true;
    rosterPages = [
      page(
        [{ memberId: 'm1', firstName: 'Ada', lastName: 'Lovelace', photoUrl: null, status: null }],
        { meta: { page: 1, limit: 50, total: 250, totalPages: 5 }, summary: { roster: 250, checkedIn: 0 } },
      ),
    ];
    const user = userEvent.setup();
    render(<CheckInPanel serviceId="svc-1" />);

    const more = screen.getByRole('button', { name: /Load more/ });
    expect(more).toHaveTextContent('1 of 250');
    await user.click(more);
    expect(fetchNextPage).toHaveBeenCalledTimes(1);
  });

  it('hides the load-more control once the whole roll is in', () => {
    hasNextPage = false;
    render(<CheckInPanel serviceId="svc-1" />);
    expect(screen.queryByRole('button', { name: /Load more/ })).not.toBeInTheDocument();
  });

  it('reports progress over the whole roll, not over the loaded page', () => {
    // 143 of 250, while only one row is loaded. Counting the loaded rows
    // made a roll call look finished once the first page was marked.
    rosterPages = [
      page(
        [{ memberId: 'm1', firstName: 'Ada', lastName: 'Lovelace', photoUrl: null, status: null }],
        { meta: { page: 1, limit: 50, total: 250, totalPages: 5 }, summary: { roster: 250, checkedIn: 143 } },
      ),
    ];
    render(<CheckInPanel serviceId="svc-1" />);
    expect(screen.getByText('143 of 250')).toBeInTheDocument();
    expect(screen.getByText(/already recorded/)).toBeInTheDocument();
  });

  it('keeps the progress line whole while a search narrows the rows', () => {
    // `meta.total` is what matched; it must not be read as the roll size.
    rosterPages = [
      page(
        [{ memberId: 'm1', firstName: 'Ada', lastName: 'Lovelace', photoUrl: null, status: null }],
        { meta: { page: 1, limit: 50, total: 1, totalPages: 1 }, summary: { roster: 250, checkedIn: 143 } },
      ),
    ];
    render(<CheckInPanel serviceId="svc-1" />);
    expect(screen.getByText('143 of 250')).toBeInTheDocument();
  });
});
