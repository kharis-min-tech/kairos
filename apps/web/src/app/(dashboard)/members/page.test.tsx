import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import type { MemberWithBranch } from '@kairos/types';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
}));

let authState: { user: { id: string; systemRole: string; homeBranchId: string } | null; activeRole: string | null } = {
  user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' },
  activeRole: 'admin',
};

vi.mock('@/lib/auth-store', () => ({
  useAuthStore: <T,>(selector?: (s: typeof authState) => T) => (selector ? selector(authState) : (authState as unknown as T)),
}));

let members: MemberWithBranch[] = [];
/** Overridable so a test can put the list on a page of several. */
let membersMeta: { total: number; page: number; totalPages: number; limit: number } | null = null;

vi.mock('@/hooks/use-members', () => ({
  useMembers: () => ({ data: { data: members, meta: membersMeta ?? { total: members.length, page: 1, totalPages: 1, limit: 20 } }, isLoading: false, error: null }),
  useDeactivateMember: () => ({ mutate: vi.fn() }),
}));

vi.mock('@/hooks/use-fellowships', () => ({
  useFellowships: () => ({ data: { data: [] } }),
}));

vi.mock('@/hooks/use-branches', () => ({
  useBranches: () => ({ data: [] }),
}));

vi.mock('@/lib/api', () => ({
  api: { members: { exportCsv: vi.fn() } },
}));

import MembersPage from './page';

function wrapper({ children }: { children: ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

const baseMember = {
  branchName: 'Central',
  photoUrl: null,
  email: 'a@b.com',
  phone: null,
  isActive: true,
  approvalStatus: 'approved' as const,
};

beforeEach(() => {
  replace.mockClear();
  members = [
    {
      ...baseMember,
      id: 'self-1',
      firstName: 'You',
      lastName: 'Self',
      systemRole: 'member' as const,
    } as MemberWithBranch,
    {
      ...baseMember,
      id: 'other-1',
      firstName: 'Other',
      lastName: 'Person',
      systemRole: 'member' as const,
      email: 'other@b.com',
      phone: '555-0102',
    } as MemberWithBranch,
  ];
});

describe('MembersPage — persona CTAs', () => {
  it('member is redirected away (Members not in their nav)', async () => {
    authState = { user: { id: 'self-1', systemRole: 'member', homeBranchId: 'b-1' }, activeRole: 'member' };
    render(<MembersPage />, { wrapper });
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/dashboard'));
  });
});

/**
 * The hand-rolled prev/next said which page you were on and never how many
 * rows there were, so fifty members looked the same whether fifty was all of
 * them or the first fifty of four hundred.
 */
describe('MembersPage — paging', () => {
  it('says how many members there are in total, not just on this page', () => {
    authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
    membersMeta = { total: 412, page: 2, totalPages: 21, limit: 20 };
    render(<MembersPage />, { wrapper });

    // textContent rather than a text matcher: the count line holds an en dash
    // between the row numbers, which splits it across nodes.
    const nav = screen.getByRole('navigation', { name: 'Pagination' });
    expect(nav.textContent).toContain('of 412 members');
    // Page 2 at a size of 20 starts at row 21, and two rows came back.
    expect(nav.textContent).toContain('Showing 21');
    expect(nav.textContent).toContain('22');
    expect(screen.getByText('Page 2 of 21')).toBeInTheDocument();
    membersMeta = null;
  });

  it('shows no controls when every member fits on one page', () => {
    authState = { user: { id: 'admin-1', systemRole: 'admin', homeBranchId: 'b-1' }, activeRole: 'admin' };
    membersMeta = { total: 3, page: 1, totalPages: 1, limit: 20 };
    render(<MembersPage />, { wrapper });

    expect(screen.queryByRole('navigation', { name: 'Pagination' })).not.toBeInTheDocument();
    membersMeta = null;
  });
});
