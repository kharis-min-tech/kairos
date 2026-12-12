import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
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

const setFilters = vi.fn();
const setPage = vi.fn();
const fetchSouls = vi.fn();

type StoreSoul = {
  id: string;
  firstName: string;
  lastName: string;
  status: string;
  daysSinceLastFollowUp: number | null;
  outreachName: string | null;
};

const storeFilters = {};
let storeSouls: StoreSoul[] = [];
let storePagination = { page: 1, limit: 100, total: 0, totalPages: 0 };

vi.mock('@/stores/souls-store', () => ({
  useSoulsStore: () => ({
    souls: storeSouls,
    filters: storeFilters,
    pagination: storePagination,
    loading: false,
    fetchSouls,
    updateSoulStatus: vi.fn(),
    setFilters,
    setPage,
    updateSoulOptimistic: vi.fn(),
  }),
}));

function soul(n: number): StoreSoul {
  return {
    id: `s-${n}`,
    firstName: 'Soul',
    lastName: String(n),
    status: 'New',
    daysSinceLastFollowUp: 1,
    outreachName: null,
  };
}

/*
 * One stable object, because the real `useApi` returns the module singleton.
 * A fresh literal per call made `api` a changing effect dependency, and the
 * board then refetched on every render whatever else the effect listed, which
 * is exactly the kind of fetch-anyway that hides a missing dependency.
 */
const apiStub = {
  members: { list: vi.fn().mockResolvedValue({ success: true, data: { data: [] } }) },
};
vi.mock('@/hooks/useApi', () => ({ useApi: () => apiStub }));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useBranches: () => ({ data: [{ id: 'b-1', branchName: 'Brixton' }] }),
}));

vi.mock('@/hooks/use-fellowships', () => ({
  useFellowships: () => ({ data: { data: [{ id: 'f-1', fellowshipName: 'K-Group A' }] } }),
}));

vi.mock('@/hooks/use-departments', () => ({
  useDepartments: () => ({ data: { data: [{ id: 'd-1', departmentName: 'Worship', branchName: 'Brixton' }] } }),
}));

import SoulsKanbanPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {
  setFilters.mockClear();
  setPage.mockClear();
  fetchSouls.mockClear();
  storeSouls = [];
  storePagination = { page: 1, limit: 100, total: 0, totalPages: 0 };
  authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
});

describe('SoulsKanbanPage — persona filters', () => {
  it('member sees NO persona filters (their existing program/source filter handles it)', () => {
    authState = { user: { id: 'm-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<SoulsKanbanPage />, { wrapper });
    expect(screen.queryByText(/All Fellowships/i)).toBeNull();
    expect(screen.queryByText(/All Departments/i)).toBeNull();
    expect(screen.queryByText(/My Fellowships/i)).toBeNull();
    expect(screen.queryByText(/All Branches/i)).toBeNull();
  });
});

/**
 * The board loaded 100 souls and had no controls, so soul 101 could not be
 * opened from this screen at all, and the bulk assign beneath a button
 * labelled "Select All" acted on the loaded 100.
 */
describe('SoulsKanbanPage — the board pages', () => {
  it('offers the next page when the pipeline is longer than one page', () => {
    storeSouls = [soul(1), soul(2)];
    storePagination = { page: 1, limit: 100, total: 412, totalPages: 5 };
    render(<SoulsKanbanPage />, { wrapper });

    expect(screen.getByText('Page 1 of 5')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(setPage).toHaveBeenCalledWith(2);
  });

  it('says how many souls there are, not just how many are on screen', () => {
    storeSouls = [soul(1), soul(2)];
    storePagination = { page: 1, limit: 100, total: 412, totalPages: 5 };
    render(<SoulsKanbanPage />, { wrapper });

    expect(screen.getByText(/of 412 souls/)).toBeTruthy();
  });

  /**
   * The whole point of the label change. A bulk assign that reads as
   * church-wide and is page-wide is the one failure here that writes to the
   * database, so the count has to be in the button itself rather than only in
   * the paging line further down the page.
   */
  it('names the number the select button actually selects', () => {
    storeSouls = [soul(1), soul(2), soul(3)];
    storePagination = { page: 1, limit: 100, total: 412, totalPages: 5 };
    render(<SoulsKanbanPage />, { wrapper });

    expect(screen.getByRole('button', { name: 'Select these 3' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Select All' })).toBeNull();
  });

  it('warns that the RAG chips count this page rather than the pipeline', () => {
    storeSouls = [soul(1)];
    storePagination = { page: 1, limit: 100, total: 412, totalPages: 5 };
    render(<SoulsKanbanPage />, { wrapper });

    expect(screen.getByText(/narrow the 1 souls on this page, not all 412/)).toBeTruthy();
  });

  /**
   * Without this the controls could ship and change nothing. The effect that
   * fetches souls was keyed on `[api, filters]`, so moving the store's page
   * left the board showing the page it already had: a Next button that
   * renumbered the label and fetched nothing.
   */
  it('refetches when the page moves, not only when a filter changes', () => {
    storeSouls = [soul(1)];
    storePagination = { page: 1, limit: 100, total: 412, totalPages: 5 };
    const { rerender } = render(<SoulsKanbanPage />, { wrapper });
    expect(fetchSouls).toHaveBeenCalledTimes(1);

    storePagination = { ...storePagination, page: 2 };
    rerender(<SoulsKanbanPage />);
    expect(fetchSouls).toHaveBeenCalledTimes(2);
  });

  it('shows no controls and no page-scope warning when everything fits', () => {
    storeSouls = [soul(1)];
    storePagination = { page: 1, limit: 100, total: 1, totalPages: 1 };
    render(<SoulsKanbanPage />, { wrapper });

    expect(screen.queryByText(/Page 1 of/)).toBeNull();
    expect(screen.queryByText(/not all/)).toBeNull();
  });
});
