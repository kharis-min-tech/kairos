import { useEffect, useMemo, useState } from 'react';
import { useInfiniteQuery, type QueryKey } from '@tanstack/react-query';
import type { MemberProfile, PaginatedResponse } from '@kairos/types';

export function directoryBranch(user: MemberProfile | null) {
  if (user?.isAtSecondaryBranch && user.secondaryBranchId) return user.secondaryBranchId;
  return user?.homeBranchId ?? undefined;
}

export function useDirectorySearch(value: string) {
  const normalized = value.trim().replace(/\s+/g, ' ');
  const [search, setSearch] = useState(normalized);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(normalized), 200);
    return () => clearTimeout(timer);
  }, [normalized]);

  return normalized ? search : '';
}

export function matchesDirectorySearch(search: string, ...fields: (string | null | undefined)[]) {
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return search.toLowerCase().split(' ').every((word) => text.includes(word));
}

export function useDirectoryPages<T extends { id: string }>(
  queryKey: QueryKey,
  load: (page: number) => Promise<PaginatedResponse<T>>,
  searchRemainingPages = false,
) {
  const query = useInfiniteQuery({
    queryKey,
    initialPageParam: 1,
    queryFn: ({ pageParam }) => load(pageParam),
    getNextPageParam: (last) =>
      last.meta && last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
  });
  const { hasNextPage, isFetching, isError, fetchNextPage } = query;
  const pageCount = query.data?.pages.length ?? 0;
  const rows = useMemo(() => {
    const byId = new Map<string, T>();
    for (const page of query.data?.pages ?? []) {
      for (const item of page.data) byId.set(item.id, item);
    }
    return [...byId.values()];
  }, [query.data]);

  useEffect(() => {
    // These list endpoints expose pagination and filters, but no text search.
    // Search the rest of the scoped results even when no visible row can scroll.
    if (searchRemainingPages && pageCount && hasNextPage && !isFetching && !isError) {
      void fetchNextPage();
    }
  }, [searchRemainingPages, pageCount, hasNextPage, isFetching, isError, fetchNextPage]);

  return {
    query,
    rows,
    searching: searchRemainingPages && !!hasNextPage && !isError,
    loadMore: () => {
      if (hasNextPage && !isFetching && !isError) void fetchNextPage();
    },
  };
}
