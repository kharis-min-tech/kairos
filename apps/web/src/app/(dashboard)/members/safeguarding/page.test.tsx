import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { UnguardedMinor } from '@kairos/types';

let minors: UnguardedMinor[] = [];
let isLoading = false;
let isError = false;
let error: { message: string } | null = null;
/** Overridable so a test can put the queue on a page of several. */
let unguardedMeta = { page: 1, limit: 50, total: 0, totalPages: 1 };

const paged = <T,>(data: T[], meta: typeof unguardedMeta) => ({ data, meta });

vi.mock('@/hooks/use-members', () => ({
  useUnguardedMinors: () => ({
    data: paged(minors, { ...unguardedMeta, total: unguardedMeta.total || minors.length }),
    isLoading,
    isError,
    error,
  }),
  // #4 Phase B additions — kept default-empty so existing tests don't break;
  // dormant-minors tests can be added in a follow-up.
  useDormantMinors: () => ({
    data: paged([], { page: 1, limit: 50, total: 0, totalPages: 1 }),
    isLoading: false,
    isError: false,
    error: null,
  }),
  useReviewMinor: () => ({ mutate: vi.fn(), isPending: false }),
}));

import SafeguardingReviewPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const noGuardian: UnguardedMinor = {
  id: 'minor-1',
  firstName: 'Sam',
  lastName: 'Young',
  dateOfBirth: '2015-04-10',
  branchName: 'Central',
  guardianStatus: 'none',
  guardianNames: null,
};

const inactiveGuardian: UnguardedMinor = {
  id: 'minor-2',
  firstName: 'Ada',
  lastName: 'Stone',
  dateOfBirth: '2017-09-01',
  branchName: 'Riverside',
  guardianStatus: 'inactive',
  guardianNames: 'Mary Stone, Joseph Stone',
};

beforeEach(() => {
  vi.clearAllMocks();
  minors = [];
  isLoading = false;
  isError = false;
  error = null;
  unguardedMeta = { page: 1, limit: 50, total: 0, totalPages: 1 };
});

describe('SafeguardingReviewPage', () => {
  it('renders both guardianStatus chips and links each minor to their detail page', () => {
    minors = [noGuardian, inactiveGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    // "no guardian" chip
    expect(screen.getByText('No guardian')).toBeInTheDocument();

    // "inactive" chip surfaces the guardian name
    expect(screen.getByText(/Guardian inactive/)).toBeInTheDocument();
    expect(screen.getByText(/Mary Stone/)).toBeInTheDocument();

    // names link to /members/[id]
    const samLink = screen.getByRole('link', { name: /Sam Young/ });
    expect(samLink).toHaveAttribute('href', '/members/minor-1');
    const adaLink = screen.getByRole('link', { name: /Ada Stone/ });
    expect(adaLink).toHaveAttribute('href', '/members/minor-2');
  });

  it('shows a reassuring empty state when no minors need attention', () => {
    minors = [];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText('No minors currently need attention')).toBeInTheDocument();
    expect(screen.queryByText('No guardian')).not.toBeInTheDocument();
  });

  it('shows an access (403) state and surfaces the API error message on error', () => {
    isError = true;
    error = { message: 'Forbidden: safeguarding access required' };
    render(<SafeguardingReviewPage />, { wrapper });

    expect(
      screen.getByText("You don't have safeguarding access to this list"),
    ).toBeInTheDocument();
    expect(screen.getByText('Forbidden: safeguarding access required')).toBeInTheDocument();
    // does not render the list or empty state
    expect(screen.queryByText('No minors currently need attention')).not.toBeInTheDocument();
  });

  it('shows a skeleton while loading (no spinner, no list)', () => {
    isLoading = true;
    const { container } = render(<SafeguardingReviewPage />, { wrapper });

    expect(container.querySelectorAll('.animate-pulse').length).toBeGreaterThan(0);
    expect(screen.queryByText('No minors currently need attention')).not.toBeInTheDocument();
  });
});

/**
 * Both queues were rendered whole off an unbounded endpoint. The page is the
 * smaller half of the fix: the total is what tells a Safeguarding Lead
 * whether the children on screen are all of them.
 */
describe('SafeguardingReviewPage — the queues page', () => {
  it('says how many minors are without a guardian in total', () => {
    minors = [noGuardian];
    unguardedMeta = { page: 1, limit: 50, total: 73, totalPages: 2 };
    render(<SafeguardingReviewPage />, { wrapper });

    const navs = screen.getAllByRole('navigation', { name: 'Pagination' });
    expect(navs).toHaveLength(1);
    expect(navs[0]!.textContent).toContain('of 73 minors');
  });

  it('advances the unguarded queue without touching the dormant one', () => {
    minors = [noGuardian];
    unguardedMeta = { page: 1, limit: 50, total: 73, totalPages: 2 };
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText('Page 1 of 2')).toBeInTheDocument();
    // Only the unguarded queue has more than one page, so only it shows
    // controls: the two are paged separately and on purpose.
    expect(screen.getAllByRole('navigation', { name: 'Pagination' })).toHaveLength(1);
  });

  it('shows no controls when both queues fit on one page', () => {
    minors = [noGuardian];
    unguardedMeta = { page: 1, limit: 50, total: 1, totalPages: 1 };
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
  });
});
