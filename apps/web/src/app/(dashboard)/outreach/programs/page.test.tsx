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
const fetchPrograms = vi.fn();

/*
 * One stable object. The real store hands back stable references, and a fresh
 * literal per call makes `filters` a changing effect dependency, which would
 * refetch on every render and hide a missing one.
 */
let storeState = {
  programs: [] as unknown[],
  filters: {} as { isCompleted?: boolean; search?: string },
  pagination: { page: 1, limit: 20, total: 0, totalPages: 1 },
  summary: { active: 0, completed: 0 },
  loading: false,
  error: null as string | null,
  fetchPrograms,
  setFilters,
  setPage,
};

vi.mock('@/stores/outreach-store', () => ({
  useOutreachStore: () => storeState,
}));

vi.mock('@/hooks/useApi', () => ({
  useApi: () => ({}),
}));

vi.mock('@/hooks/use-toast', () => ({
  useToast: () => ({ toast: vi.fn() }),
}));

import OutreachProgramsPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

beforeEach(() => {});

describe('OutreachProgramsPage — persona CTAs', () => {
  it('admin sees + Create Program', () => {
    authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
    render(<OutreachProgramsPage />, { wrapper });
    expect(screen.getByText(/Create Program/i)).toBeDefined();
  });
  it('member does NOT see + Create Program', () => {
    authState = { user: { id: 'm-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<OutreachProgramsPage />, { wrapper });
    expect(screen.queryByText(/Create Program/i)).toBeNull();
  });
});

/**
 * The two tabs filtered one page of twenty on the client and counted that
 * page for their badges, so the Past tab showed whichever completed
 * programmes landed in the first twenty by date and said that was all of
 * them.
 */
describe('OutreachProgramsPage — the tabs are server filters', () => {
  beforeEach(() => {
    setFilters.mockClear();
    setPage.mockClear();
    fetchPrograms.mockClear();
    storeState = { ...storeState, filters: { isCompleted: false }, summary: { active: 0, completed: 0 } };
  });

  it('asks the server for the completed programmes when the Past tab is pressed', () => {
    render(<OutreachProgramsPage />, { wrapper });
    fireEvent.click(screen.getByRole('button', { name: /Past Programs/ }));
    expect(setFilters).toHaveBeenCalledWith({ isCompleted: true });
  });

  it('shows the server tally on the tab badges, not a count of the page', () => {
    storeState = { ...storeState, summary: { active: 12, completed: 34 } };
    render(<OutreachProgramsPage />, { wrapper });

    expect(screen.getByRole('button', { name: /Active Programs\s*12/ })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Past Programs\s*34/ })).toBeInTheDocument();
  });

  /**
   * The seed matters: the default tab is Active, and without its filter on
   * the first request the list a user lands on holds both tabs' programmes
   * under the Active heading.
   */
  it('seeds the active filter before fetching anything', () => {
    storeState = { ...storeState, filters: {} };
    render(<OutreachProgramsPage />, { wrapper });
    expect(setFilters).toHaveBeenCalledWith({ isCompleted: false });
    expect(fetchPrograms).not.toHaveBeenCalled();
  });
});
