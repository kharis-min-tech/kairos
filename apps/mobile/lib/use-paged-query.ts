import { useMemo } from 'react';
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query';
import type { ApiResponse, PaginatedResponse } from '@kairos/types';

/** The house page size for mobile lists. */
export const MOBILE_PAGE_SIZE = 50;

export interface PagedQueryOptions<T, P extends PaginatedResponse<T> = PaginatedResponse<T>> {
  queryKey: QueryKey;
  /** One page from the api-client. Hand it the page and size it is given. */
  fetchPage: (page: number, limit: number) => Promise<ApiResponse<P>>;
  enabled?: boolean;
  limit?: number;
}

/**
 * A paged list, flattened, with a `hasNextPage` the screen can hang a
 * load-more off.
 *
 * Pages ACCUMULATE here rather than replace, which is why mobile needs no
 * equivalent of web's "select all on this page" relabelling: every row the
 * user has seen is still on screen, so a selection built across pages stays
 * accountable.
 *
 * Six screens needed this plumbing at once and the first one written by hand
 * had already drifted from the reference implementation it was copied from,
 * so it lives here instead: `getNextPageParam` reading the wrong field is
 * invisible until a list grows past one page, which is exactly when nobody
 * is watching.
 */
export function usePagedQuery<T, P extends PaginatedResponse<T> = PaginatedResponse<T>>({
  queryKey,
  fetchPage,
  enabled,
  limit,
}: PagedQueryOptions<T, P>) {
  const pageSize = limit ?? MOBILE_PAGE_SIZE;

  const query = useInfiniteQuery({
    queryKey,
    enabled,
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await fetchPage(pageParam, pageSize);
      return res.data!;
    },
    getNextPageParam: (last) => {
      const page = last?.meta?.page ?? 1;
      const totalPages = last?.meta?.totalPages ?? 1;
      return page < totalPages ? page + 1 : undefined;
    },
  });

  const rows = useMemo<T[]>(
    () => (query.data?.pages ?? []).flatMap((p) => p?.data ?? []),
    [query.data],
  );

  /**
   * How many there are altogether, not how many are loaded. Falls back to the
   * loaded count only before the first page lands, so a screen never shows a
   * total smaller than the rows beneath it.
   */
  const total = query.data?.pages[0]?.meta?.total ?? rows.length;

  /**
   * The first page as the server sent it, for an endpoint that hangs a
   * whole-collection summary off the page (the attendance register's status
   * tally, for one). Reading it off page 0 rather than the latest page keeps
   * it stable as more pages load, since it describes the collection and not
   * the window.
   */
  const firstPage = query.data?.pages[0];

  return { ...query, rows, total, pageSize, firstPage };
}
