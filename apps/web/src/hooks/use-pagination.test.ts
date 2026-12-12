import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePagination, totalPagesFor, WEB_PAGE_SIZE } from './use-pagination';

describe('usePagination', () => {
  it('starts on page 1 at the house size', () => {
    const { result } = renderHook(() => usePagination());
    expect(result.current.page).toBe(1);
    expect(result.current.limit).toBe(WEB_PAGE_SIZE);
  });

  it('takes a size when a screen needs a different one', () => {
    const { result } = renderHook(() => usePagination(20));
    expect(result.current.limit).toBe(20);
  });

  /**
   * The reset is the point of the hook. Four pages hand-rolled page state and
   * none of them went back to page 1 on a filter change, so narrowing a
   * filter while on page 6 asked for page 6 of a shorter result and rendered
   * empty. The user reads an empty list as "no matches", not "wrong page".
   */
  it('goes back to page 1 on reset, so a filter change cannot land past the end', () => {
    const { result } = renderHook(() => usePagination());
    act(() => result.current.setPage(6));
    expect(result.current.page).toBe(6);
    act(() => result.current.reset());
    expect(result.current.page).toBe(1);
  });

  it('keeps a stable reset between renders, so it can be an effect dependency', () => {
    const { result, rerender } = renderHook(() => usePagination());
    const first = result.current.reset;
    rerender();
    expect(result.current.reset).toBe(first);
  });
});

describe('totalPagesFor', () => {
  it('rounds a part-full last page up, so its rows stay reachable', () => {
    expect(totalPagesFor(101, 50)).toBe(3);
    expect(totalPagesFor(100, 50)).toBe(2);
  });

  /**
   * The gift-aid register had exactly this shape and no controls, so the
   * fifty-first declaration could not be opened from the UI at all. One row
   * past the page size has to produce a second page or the fix does nothing.
   */
  it('gives a second page to a single row past the size', () => {
    expect(totalPagesFor(51, 50)).toBe(2);
  });

  it('reports one page for an empty list rather than zero', () => {
    expect(totalPagesFor(0, 50)).toBe(1);
  });

  /**
   * A limit of 0 would divide by zero and render "Page 1 of Infinity" with a
   * Next button that never disables. No caller passes one today; the guard is
   * here because the alternative failure is silent and permanent.
   */
  it('survives a zero page size', () => {
    expect(totalPagesFor(10, 0)).toBe(10);
  });
});
