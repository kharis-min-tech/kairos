import { describe, it, expect } from 'vitest';
import { act, renderHook } from '@testing-library/react';
import { usePagination, WEB_PAGE_SIZE } from './use-pagination';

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
