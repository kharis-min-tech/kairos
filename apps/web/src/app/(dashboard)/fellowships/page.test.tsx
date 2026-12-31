import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));

// next/dynamic for FellowshipMap — return a no-op component
vi.mock('next/dynamic', () => ({
  default: () => () => null,
}));

let authState: {
  user: { id: string; systemRole: string; homeBranchId?: string } | null;
  activeRole: string | null;
} = {
  user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' },
  activeRole: 'admin',
};

vi.mock('@/lib/auth-store', () => ({
  useAuthStore: <T,>(selector?: (s: typeof authState) => T) => (selector ? selector(authState) : (authState as unknown as T)),
}));

/** Overridable so a test can put rows on a page of several. */
let fellowshipsRows: unknown[] = [];

/** Overridable so a test can put the list on a page of several. */
let fellowshipsMeta: { total: number; page: number; totalPages: number; limit: number } = {
  total: 0,
  page: 1,
  totalPages: 1,
  limit: 20,
};

vi.mock('@/hooks/use-fellowships', () => ({
  useFellowships: () => ({
    data: { data: fellowshipsRows, meta: fellowshipsMeta },
    isLoading: false,
    error: null,
  }),
  useDeleteFellowship: () => ({ mutate: vi.fn(), isPending: false }),
}));

vi.mock('@/hooks/use-members', () => ({
  useMyProfile: () => ({ data: null }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useBranches: () => ({ data: [] }),
}));

import FellowshipsPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {});

describe('FellowshipsPage — persona CTAs', () => {
  it('admin sees + New Fellowship and the branch filter', () => {
    authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
    render(<FellowshipsPage />, { wrapper });
    expect(screen.getByText(/\+ New Fellowship/i)).toBeDefined();
    expect(screen.getByText(/All Branches/i)).toBeDefined();
  });
  it('member does NOT see + New Fellowship', () => {
    authState = { user: { id: 'm-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<FellowshipsPage />, { wrapper });
    expect(screen.queryByText(/\+ New Fellowship/i)).toBeNull();
  });
  it('member with empty list sees the generic empty-state copy', () => {
    authState = { user: { id: 'm-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<FellowshipsPage />, { wrapper });
    expect(screen.getByText(/No fellowships found/i)).toBeDefined();
    expect(screen.queryByText(/You don’t lead a fellowship/i)).toBeNull();
  });
});

/**
 * The hand-rolled prev/next said which page you were on and never how many
 * rows there were. A screen showing a page looked the same whether that page
 * was everything or a twentieth of it.
 */
describe('FellowshipsPage — paging', () => {
  it('says how many fellowships there are in total, not just on this page', () => {
    fellowshipsRows = [{ id: 'f-1', fellowshipName: 'K-Group A', fellowshipType: 'Zone', branchName: 'Brixton' }];
    fellowshipsMeta = { total: 412, page: 2, totalPages: 21, limit: 20 };
    render(<FellowshipsPage />, { wrapper });

    // textContent rather than a text matcher: the count line holds an en dash
    // between the row numbers, which splits it across nodes.
    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    expect(nav.textContent).toContain('of 412 fellowships');
    expect(screen.getByText('Page 2 of 21')).toBeInTheDocument();
    fellowshipsMeta = { total: 0, page: 1, totalPages: 1, limit: 20 };
    fellowshipsRows = [];
  });

  it('shows no controls when everything fits on one page', () => {
    fellowshipsRows = [{ id: 'f-1', fellowshipName: 'K-Group A', fellowshipType: 'Zone', branchName: 'Brixton' }];
    fellowshipsMeta = { total: 3, page: 1, totalPages: 1, limit: 20 };
    render(<FellowshipsPage />, { wrapper });

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
    fellowshipsMeta = { total: 0, page: 1, totalPages: 1, limit: 20 };
    fellowshipsRows = [];
  });
});
