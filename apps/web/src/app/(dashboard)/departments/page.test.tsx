import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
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

/** Overridable so a test can put rows on a page of several. */
let departmentsRows: unknown[] = [];

/** Overridable so a test can put the list on a page of several. */
let departmentsMeta: { total: number; page: number; totalPages: number; limit: number } = {
  total: 0,
  page: 1,
  totalPages: 1,
  limit: 20,
};

vi.mock('@/hooks/use-departments', () => ({
  useDepartments: () => ({
    data: { data: departmentsRows, meta: departmentsMeta },
    isLoading: false,
    error: null,
  }),
  useDeactivateDepartment: () => ({ mutate: vi.fn(), isPending: false }),
  useGlobalDepartments: () => ({ data: [] }),
  useMyDepartments: () => ({ data: [] }),
  useMyDepartmentJoinRequests: () => ({ data: [] }),
}));

vi.mock('@/hooks/use-members', () => ({
  useMyProfile: () => ({ data: null }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useBranches: () => ({ data: [] }),
}));

// MyDepartmentsView, MyOffersBanner, MyApplicationsList — keep them as no-ops
// so the test doesn't depend on their internals.
vi.mock('./_components/my-departments-view', () => ({
  MyDepartmentsView: () => null,
}));
vi.mock('./_components/my-offers-banner', () => ({
  MyOffersBanner: () => null,
}));
vi.mock('./_components/my-applications-list', () => ({
  MyApplicationsList: () => null,
}));

import DepartmentsPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {});

describe('DepartmentsPage — persona CTAs', () => {
  it('admin sees + New Department', () => {
    authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
    render(<DepartmentsPage />, { wrapper });
    expect(screen.getByText(/\+ New Department/i)).toBeDefined();
  });
  it('member does NOT see + New Department', () => {
    authState = { user: { id: 'm-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<DepartmentsPage />, { wrapper });
    expect(screen.queryByText(/\+ New Department/i)).toBeNull();
  });
});

/**
 * The hand-rolled prev/next said which page you were on and never how many
 * rows there were. A screen showing a page looked the same whether that page
 * was everything or a twentieth of it.
 */
describe('DepartmentsPage — paging', () => {
  it('says how many departments there are in total, not just on this page', () => {
    departmentsRows = [{ id: 'd-1', departmentName: 'Worship', branchName: 'Brixton' }];
    departmentsMeta = { total: 412, page: 2, totalPages: 21, limit: 20 };
    render(<DepartmentsPage />, { wrapper });

    // textContent rather than a text matcher: the count line holds an en dash
    // between the row numbers, which splits it across nodes.
    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    expect(nav.textContent).toContain('of 412 departments');
    expect(screen.getByText('Page 2 of 21')).toBeInTheDocument();
    departmentsMeta = { total: 0, page: 1, totalPages: 1, limit: 20 };
    departmentsRows = [];
  });

  it('shows no controls when everything fits on one page', () => {
    departmentsRows = [{ id: 'd-1', departmentName: 'Worship', branchName: 'Brixton' }];
    departmentsMeta = { total: 3, page: 1, totalPages: 1, limit: 20 };
    render(<DepartmentsPage />, { wrapper });

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
    departmentsMeta = { total: 0, page: 1, totalPages: 1, limit: 20 };
    departmentsRows = [];
  });
});
