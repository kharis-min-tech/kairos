'use client';

import { useCallback, useState } from 'react';

/** The house page size for web lists. */
export const WEB_PAGE_SIZE = 50;

export interface UsePaginationResult {
  page: number;
  limit: number;
  /** Go to a page. Resets nothing else: see `onPageChange` below. */
  setPage: (page: number) => void;
  /** Back to page 1. Call this when a filter changes. */
  reset: () => void;
}

/**
 * Page state for a list, plus the one thing four hand-rolled copies kept
 * getting wrong: going back to page 1 when a filter changes.
 *
 * Without the reset, narrowing a filter while on page 6 asks the server for
 * page 6 of a shorter result and the screen renders empty. The user reads
 * that as "no matches" rather than "wrong page", which is the worst available
 * outcome because it looks like an answer.
 */
export function usePagination(limit: number = WEB_PAGE_SIZE): UsePaginationResult {
  const [page, setPage] = useState(1);
  const reset = useCallback(() => setPage(1), []);
  return { page, limit, setPage, reset };
}

/**
 * Page count from a total and a page size.
 *
 * Most list endpoints return `meta.totalPages` and need none of this. A few
 * older ones return `{ items, total, page, limit }` instead, so the screens
 * reading those had no page count to render controls from, which is part of
 * why several of them shipped with no controls at all.
 *
 * Returns 1 for an empty list rather than 0, because "Page 1 of 0" is not a
 * thing and the controls hide themselves at a single page anyway.
 */
export function totalPagesFor(total: number, limit: number): number {
  return Math.max(1, Math.ceil(total / Math.max(limit, 1)));
}
