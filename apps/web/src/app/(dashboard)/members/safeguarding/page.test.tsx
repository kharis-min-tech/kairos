import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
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

const mockAttach = { mutate: vi.fn(), isPending: false, isError: false, error: null, reset: vi.fn() };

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
  // The attach dialog's own dependencies. It is rendered only once the button
  // is pressed, so the search hook stays unmounted for the fifty rows nobody
  // has acted on.
  useMembers: () => ({ data: { data: [] }, isLoading: false, isError: false, error: null }),
  useAttachGuardian: () => mockAttach,
  useMemberGuardians: () => ({ data: [], isLoading: false, isError: false, error: null }),
  useDetachGuardian: () => ({ mutate: vi.fn(), isPending: false }),
}));

/**
 * Safeguarding WRITE over the child's branch, which is what the attach control
 * is gated on. Overridable so a test can stand in a reader who holds only the
 * read half: no role carries one without the other today, but the screen must
 * not be the thing relying on that.
 */
let canWrite = true;
vi.mock('@/hooks/use-capabilities', () => ({
  useCapabilities: () => ({ has: () => canWrite }),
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
  homeBranchId: 'branch-1',
  branchName: 'Central',
  guardianStatus: 'none',
  guardianNames: null,
  emergencyContactName: null,
};

const inactiveGuardian: UnguardedMinor = {
  id: 'minor-2',
  firstName: 'Ada',
  lastName: 'Stone',
  dateOfBirth: '2017-09-01',
  homeBranchId: 'branch-1',
  branchName: 'Riverside',
  guardianStatus: 'inactive',
  guardianNames: 'Mary Stone, Joseph Stone',
  emergencyContactName: null,
};

beforeEach(() => {
  vi.clearAllMocks();
  minors = [];
  isLoading = false;
  isError = false;
  error = null;
  unguardedMeta = { page: 1, limit: 50, total: 0, totalPages: 1 };
  canWrite = true;
});

/**
 * A half-recorded contact: the branch knows who to ask for and has no way to
 * ring them. Only reachable now that a NUMBER clears the queue, so a name
 * arriving on one of these rows always means the contact is incomplete.
 */
const nameButNoNumber: UnguardedMinor = {
  id: 'minor-3',
  firstName: 'Noah',
  lastName: 'Clarke',
  dateOfBirth: '2018-02-20',
  homeBranchId: 'branch-1',
  branchName: 'Central',
  guardianStatus: 'none',
  guardianNames: null,
  emergencyContactName: 'Grace Clarke',
};

describe('SafeguardingReviewPage', () => {
  it('renders both guardianStatus chips and links each minor to their detail page', () => {
    minors = [noGuardian, inactiveGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    // Nobody named and nobody to ring. Both halves, because the queue measures
    // both now and a chip saying only "No guardian" would read as the whole
    // story on a child whose mother is on file without a number.
    expect(screen.getByText('No guardian, no contact')).toBeInTheDocument();

    // "inactive" chip surfaces the guardian name
    expect(screen.getByText(/Guardian inactive/)).toBeInTheDocument();
    expect(screen.getByText(/Mary Stone/)).toBeInTheDocument();

    // names link to /members/[id]
    const samLink = screen.getByRole('link', { name: /Sam Young/ });
    expect(samLink).toHaveAttribute('href', '/members/minor-1');
    const adaLink = screen.getByRole('link', { name: /Ada Stone/ });
    expect(adaLink).toHaveAttribute('href', '/members/minor-2');
  });

  /**
   * The queue's whole purpose is "these children have nobody", and reading it
   * was all anyone could do: the row was one big `<Link>`, so there was
   * nowhere to put a button. The dormant list directly below it has had two
   * buttons the entire time.
   */
  it('offers an attach control on every unguarded row', () => {
    minors = [noGuardian, inactiveGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getAllByRole('button', { name: 'Attach guardian' })).toHaveLength(2);
  });

  it('keeps the name a link now that the row is not one', () => {
    minors = [noGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByRole('link', { name: /Sam Young/ })).toHaveAttribute(
      'href',
      '/members/minor-1',
    );
  });

  /**
   * Gated on safeguarding WRITE over the child's branch, not on being able to
   * see the list. Every role holding the read half holds the write half today,
   * so this is unreachable in practice; it is written properly anyway, because
   * that is a coincidence of the current catalogue rather than a rule, and an
   * offered action the API refuses is worse than no action.
   */
  it('hides the attach control from a reader who cannot write', () => {
    canWrite = false;
    minors = [noGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.queryByRole('button', { name: 'Attach guardian' })).not.toBeInTheDocument();
    // Still readable. Losing the row along with the button would be worse.
    expect(screen.getByText('No guardian, no contact')).toBeInTheDocument();
  });

  /**
   * The dialog names the child and says what attaching does. A control reading
   * "record who mum is" invites attaching somebody the reader would not have
   * granted an account to, and the link IS an account: full record plus read
   * and write on the health details.
   */
  it('names the child and the consequence once the dialog opens', async () => {
    minors = [noGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    await userEvent.click(screen.getByRole('button', { name: 'Attach guardian' }));

    expect(screen.getByRole('dialog')).toHaveTextContent('Attach a guardian to Sam Young');
    expect(screen.getByRole('dialog')).toHaveTextContent(/full record and their health details/);
  });

  it('shows a reassuring empty state when no minors need attention', () => {
    minors = [];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText('No minors currently need attention')).toBeInTheDocument();
    expect(screen.queryByText('No guardian, no contact')).not.toBeInTheDocument();
  });

  /**
   * The row where the outstanding job is "get the number", not "find a
   * guardian". Rendering the generic red chip here would send a Safeguarding
   * Lead looking for somebody the branch has already identified.
   */
  it('names the half-recorded contact instead of saying there is none', () => {
    minors = [nameButNoNumber];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText('No number for Grace Clarke')).toBeInTheDocument();
    expect(screen.queryByText('No guardian, no contact')).not.toBeInTheDocument();
  });

  it('still says nobody is on file when the record names nobody at all', () => {
    minors = [noGuardian];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText('No guardian, no contact')).toBeInTheDocument();
    expect(screen.queryByText(/No number for/)).not.toBeInTheDocument();
  });

  /**
   * A deactivated guardian outranks a half-recorded contact in the chip,
   * because "somebody held this child and has left" is the more urgent read
   * and names the people to chase.
   */
  it('reports a deactivated guardian even when a contact name is also on file', () => {
    minors = [{ ...inactiveGuardian, emergencyContactName: 'Grace Clarke' }];
    render(<SafeguardingReviewPage />, { wrapper });

    expect(screen.getByText(/Guardian inactive/)).toBeInTheDocument();
    expect(screen.queryByText(/No number for/)).not.toBeInTheDocument();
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
