import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { UnifiedDashboard } from './unified-dashboard';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), back: vi.fn() }),
}));

import type { DashboardOverview, DashboardSoul, DashboardFollowUp, PaginatedDashboardData } from './types';

/**
 * The souls dashboard's drill-downs.
 *
 * Every card and chart segment here is a filtered view of `souls` or
 * `follow_ups`. They used to be filtered in the browser out of a single
 * `limit: 1000` download, which meant the dialog silently stopped at the
 * thousandth row and the page paid for a thousand rows on every filter
 * change. Each drill-down now asks the server for its own page, so what
 * these tests protect is that the right filter reaches the request and that
 * the header counts the server's total rather than what happens to be
 * loaded.
 */

const overview: DashboardOverview = {
  totalSouls: 4213,
  ragCounts: { RED: 900, AMBER: 800, GREEN: 2513 },
  statusCounts: { New: 1200, 'Following Up': 900, Interested: 600, Converted: 1000, 'Not Interested': 513 },
} as DashboardOverview;

function soul(id: string): DashboardSoul {
  return {
    id,
    firstName: 'Grace',
    lastName: id,
    phone: null,
    email: null,
    status: 'New',
    assignedMemberId: null,
    assignedMemberName: null,
    assignedMemberBranchName: null,
    outreachName: null,
    lastFollowUpDate: null,
    daysSinceLastFollowUp: null,
    ragStatus: 'RED',
    ragReason: 'No follow-up logged yet',
    createdAt: new Date('2026-01-05T00:00:00.000Z').toISOString(),
  } as unknown as DashboardSoul;
}

function page(rows: DashboardSoul[], total: number, pageNumber: number): PaginatedDashboardData<DashboardSoul> {
  return { data: rows, meta: { page: pageNumber, limit: 50, total, totalPages: Math.ceil(total / 50) } };
}

function setup(overrides?: {
  loadSouls?: ReturnType<typeof vi.fn>;
  loadFollowUps?: ReturnType<typeof vi.fn>;
  recentFollowUps?: DashboardFollowUp[];
}) {
  const loadSouls = overrides?.loadSouls ?? vi.fn().mockResolvedValue(page([soul('a')], 1, 1));
  const loadFollowUps = overrides?.loadFollowUps ?? vi.fn().mockResolvedValue({ data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 0 } });

  render(
    <UnifiedDashboard
      overview={overview}
      analytics={null}
      followUpOverview={{ totalFollowUps: 12, ragCounts: { RED: 4, AMBER: 3, GREEN: 5 } } as never}
      recentFollowUps={overrides?.recentFollowUps ?? []}
      loadSouls={loadSouls}
      loadFollowUps={loadFollowUps}
      onRefresh={vi.fn()}
      dateFrom="2026-11-09T00:00:00.000Z"
      dateTo="2026-12-09T00:00:00.000Z"
      onDateRangeChange={vi.fn()}
    />,
  );

  return { loadSouls, loadFollowUps };
}

/**
 * Click one of the four stat cards. The RAG words also appear in the pie
 * chart legend below, so match the card's own label element rather than the
 * first node carrying the text.
 */
function clickTile(label: string) {
  const tile = screen.getAllByText(label).find((el) => el.tagName === 'P');
  expect(tile, `no stat card labelled ${label}`).toBeDefined();
  fireEvent.click(tile!);
}

describe('UnifiedDashboard drill-downs', () => {
  it('asks the server for the critical souls instead of filtering a local list', async () => {
    const { loadSouls } = setup();

    clickTile('Critical');

    await waitFor(() => expect(loadSouls).toHaveBeenCalledTimes(1));
    expect(loadSouls).toHaveBeenCalledWith({ ragStatus: 'RED' }, 1, 50);
  });

  it.each([
    ['Monitor', 'AMBER'],
    ['On Track', 'GREEN'],
  ])('sends %s as a %s filter', async (label, ragStatus) => {
    const { loadSouls } = setup();

    clickTile(label);

    await waitFor(() => expect(loadSouls).toHaveBeenCalledWith({ ragStatus }, 1, 50));
  });

  it('asks for every soul when the total card is clicked', async () => {
    const { loadSouls } = setup();

    clickTile('Total Souls');

    await waitFor(() => expect(loadSouls).toHaveBeenCalledWith({}, 1, 50));
  });

  it("counts the server's total, not the rows it happens to have loaded", async () => {
    const loadSouls = vi.fn().mockResolvedValue(page([soul('a'), soul('b')], 900, 1));
    setup({ loadSouls });

    clickTile('Critical');

    // Two rows on screen out of nine hundred. The old dialog said "Total: 2".
    await waitFor(() => expect(screen.getByText('Showing 2 of 900 souls')).toBeInTheDocument());
  });

  it('fetches the next page on Load more and appends it', async () => {
    const loadSouls = vi
      .fn()
      .mockResolvedValueOnce(page([soul('a')], 3, 1))
      .mockResolvedValueOnce(page([soul('b')], 3, 2));
    setup({ loadSouls });

    clickTile('Critical');
    await waitFor(() => expect(screen.getByText(/Load more \(1 of 3\)/)).toBeInTheDocument());

    fireEvent.click(screen.getByText(/Load more \(1 of 3\)/));

    await waitFor(() => expect(loadSouls).toHaveBeenCalledWith({ ragStatus: 'RED' }, 2, 50));
    await waitFor(() => expect(screen.getByText(/Load more \(2 of 3\)/)).toBeInTheDocument());
  });

  it('offers no Load more once the page holds everything', async () => {
    const loadSouls = vi.fn().mockResolvedValue(page([soul('a')], 1, 1));
    setup({ loadSouls });

    clickTile('Critical');

    await waitFor(() => expect(screen.getByText('Total: 1 souls')).toBeInTheDocument());
    expect(screen.queryByText(/Load more/)).not.toBeInTheDocument();
  });

  it('starts a fresh drill-down rather than appending to the last one', async () => {
    const loadSouls = vi
      .fn()
      .mockResolvedValueOnce(page([soul('a'), soul('b')], 2, 1))
      .mockResolvedValueOnce(page([soul('c')], 1, 1));
    setup({ loadSouls });

    clickTile('Critical');
    await waitFor(() => expect(screen.getByText('Grace a')).toBeInTheDocument());

    clickTile('Monitor');

    // The rows have to be cleared, not added to: the second dialog is a
    // different filter, and a stale row would read as a match for it.
    await waitFor(() => expect(screen.getByText('Grace c')).toBeInTheDocument());
    expect(screen.queryByText('Grace a')).not.toBeInTheDocument();
    expect(screen.queryByText('Grace b')).not.toBeInTheDocument();
  });
});
