import { renderHook, waitFor, act } from '@testing-library/react-native';
import React from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { usePagedQuery, MOBILE_PAGE_SIZE } from '../lib/use-paged-query';
import type { ApiResponse, PaginatedResponse } from '@kairos/types';

type Row = { id: string };

function page(
  rows: Row[],
  meta: { page: number; totalPages: number; total: number; limit?: number },
): ApiResponse<PaginatedResponse<Row>> {
  return {
    success: true,
    data: { data: rows, meta: { limit: meta.limit ?? MOBILE_PAGE_SIZE, ...meta } },
  };
}

function wrapper({ children }: { children: React.ReactNode }) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return <QueryClientProvider client={qc}>{children}</QueryClientProvider>;
}

describe('usePagedQuery', () => {
  it('asks for the house page size', async () => {
    const fetchPage = jest.fn(async () => page([{ id: 'a' }], { page: 1, totalPages: 1, total: 1 }));
    renderHook(() => usePagedQuery<Row>({ queryKey: ['k1'], fetchPage }), { wrapper });
    await waitFor(() => expect(fetchPage).toHaveBeenCalled());
    expect(fetchPage).toHaveBeenCalledWith(1, MOBILE_PAGE_SIZE);
  });

  /**
   * Pages accumulate rather than replace. That is what lets a mobile screen
   * keep a selection across a load-more and still have "Archive N" mean what
   * it says, where web's replace model needs the label to say "this page".
   */
  it('appends the next page to the rows already shown', async () => {
    const fetchPage = jest.fn(async (p: number) =>
      p === 1
        ? page([{ id: 'a' }, { id: 'b' }], { page: 1, totalPages: 2, total: 3, limit: 2 })
        : page([{ id: 'c' }], { page: 2, totalPages: 2, total: 3, limit: 2 }),
    );
    const { result } = renderHook(
      () => usePagedQuery<Row>({ queryKey: ['k2'], fetchPage, limit: 2 }),
      { wrapper },
    );

    await waitFor(() => expect(result.current.rows).toHaveLength(2));
    expect(result.current.hasNextPage).toBe(true);

    await act(async () => {
      await result.current.fetchNextPage();
    });

    await waitFor(() => expect(result.current.rows).toHaveLength(3));
    expect(result.current.rows.map((r) => r.id)).toEqual(['a', 'b', 'c']);
    expect(result.current.hasNextPage).toBe(false);
  });

  it('stops offering more once the last page is in', async () => {
    const fetchPage = jest.fn(async () =>
      page([{ id: 'a' }], { page: 1, totalPages: 1, total: 1 }),
    );
    const { result } = renderHook(() => usePagedQuery<Row>({ queryKey: ['k3'], fetchPage }), {
      wrapper,
    });
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.hasNextPage).toBe(false);
  });

  /**
   * The total is how many there ARE, not how many are loaded, which is the
   * whole reason a screen can say "showing 50 of 412" rather than "50".
   */
  it('reports the server total, not the loaded count', async () => {
    const fetchPage = jest.fn(async () =>
      page([{ id: 'a' }], { page: 1, totalPages: 9, total: 412, limit: 1 }),
    );
    const { result } = renderHook(
      () => usePagedQuery<Row>({ queryKey: ['k4'], fetchPage, limit: 1 }),
      { wrapper },
    );
    await waitFor(() => expect(result.current.rows).toHaveLength(1));
    expect(result.current.total).toBe(412);
  });

  it('does not fetch while disabled', () => {
    const fetchPage = jest.fn(async () => page([], { page: 1, totalPages: 0, total: 0 }));
    renderHook(() => usePagedQuery<Row>({ queryKey: ['k5'], fetchPage, enabled: false }), {
      wrapper,
    });
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
