import { act, renderHook } from '@testing-library/react-native';
import {
  clearAllListFilters,
  summarise,
  useFilterSheets,
  useListFilters,
} from '../lib/list-filters';

/**
 * Filter state for a list screen.
 *
 * The decisions being pinned here are the ones a reader would otherwise have
 * to take on trust: filters survive leaving the screen, the search box never
 * does, and signing out forgets both. The last one is the reason this is
 * tested at all rather than left to the screens: phones are shared, and a
 * list silently narrowed to one branch for the next person is a leak-shaped
 * bug even though no data crosses a boundary.
 */

interface Filters extends Record<string, unknown> {
  status: 'all' | 'active' | 'dormant';
  groups: string[];
}

const DEFAULTS: Filters = { status: 'all', groups: [] };

beforeEach(() => {
  clearAllListFilters();
});

describe('useListFilters', () => {
  it('starts at the defaults with nothing on', () => {
    const { result } = renderHook(() => useListFilters<Filters>('members', DEFAULTS));

    expect(result.current.filters).toEqual(DEFAULTS);
    expect(result.current.activeCount).toBe(0);
    expect(result.current.dirty).toBe(false);
  });

  it('remembers a filter across leaving the screen and coming back', () => {
    const first = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    act(() => first.result.current.setFilter('status', 'active'));
    expect(first.result.current.filters.status).toBe('active');
    first.unmount();

    const second = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    expect(second.result.current.filters.status).toBe('active');
    expect(second.result.current.activeCount).toBe(1);
  });

  it('never remembers the search box', () => {
    const first = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    act(() => {
      first.result.current.setFilter('status', 'active');
      first.result.current.setSearch('grace');
    });
    expect(first.result.current.search).toBe('grace');
    first.unmount();

    const second = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    expect(second.result.current.search).toBe('');
    // The filter did survive, so this is the search rule and not a store that
    // simply failed to write.
    expect(second.result.current.filters.status).toBe('active');
  });

  it('keeps each screen separate', () => {
    const members = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    act(() => members.result.current.setFilter('status', 'dormant'));

    const souls = renderHook(() => useListFilters<Filters>('souls', DEFAULTS));
    expect(souls.result.current.filters.status).toBe('all');
  });

  it('clear resets the screen and forgets, so the next visit is clean too', () => {
    const first = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    act(() => {
      first.result.current.setFilter('status', 'active');
      first.result.current.setSearch('grace');
    });

    act(() => first.result.current.clear());
    expect(first.result.current.filters).toEqual(DEFAULTS);
    expect(first.result.current.search).toBe('');
    first.unmount();

    const second = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    expect(second.result.current.filters).toEqual(DEFAULTS);
  });

  it('counts a multi-select by value, not by identity', () => {
    const { result } = renderHook(() => useListFilters<Filters>('members', DEFAULTS));

    // A fresh empty array is a different object from the default and must
    // still count as nothing on, or the badge reads 1 before a tap.
    act(() => result.current.setFilter('groups', []));
    expect(result.current.activeCount).toBe(0);

    act(() => result.current.setFilter('groups', ['ushers']));
    expect(result.current.activeCount).toBe(1);

    act(() => result.current.setFilter('status', 'active'));
    expect(result.current.activeCount).toBe(2);
  });

  it('counts the search as dirty without counting it as a filter', () => {
    const { result } = renderHook(() => useListFilters<Filters>('members', DEFAULTS));

    act(() => result.current.setSearch('gra'));

    expect(result.current.activeCount).toBe(0);
    expect(result.current.dirty).toBe(true);
  });

  it('settles the search before handing it to a query', () => {
    jest.useFakeTimers();
    const { result } = renderHook(() =>
      useListFilters<Filters>('members', DEFAULTS, { debounceMs: 300 }),
    );

    act(() => result.current.setSearch('  grace  '));
    expect(result.current.debouncedSearch).toBe('');

    act(() => jest.advanceTimersByTime(300));
    expect(result.current.debouncedSearch).toBe('grace');
    jest.useRealTimers();
  });

  it('forgets everything when the session ends', () => {
    const first = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    act(() => first.result.current.setFilter('status', 'active'));
    first.unmount();

    clearAllListFilters();

    const second = renderHook(() => useListFilters<Filters>('members', DEFAULTS));
    expect(second.result.current.filters).toEqual(DEFAULTS);
  });
});

describe('summarise', () => {
  it('joins what is on and says nothing when nothing is', () => {
    expect(summarise('Active', 'Ushers')).toBe('Active, Ushers');
    expect(summarise('Active', null, undefined, false, '')).toBe('Active');
    expect(summarise(null, false)).toBeNull();
  });
});

describe('useFilterSheets', () => {
  it('holds one sheet open at a time, so no modal lands on a modal', () => {
    const { result } = renderHook(() => useFilterSheets<'group' | 'branch'>());

    expect(result.current.isFilters).toBe(false);

    act(() => result.current.openFilters());
    expect(result.current.isFilters).toBe(true);

    act(() => result.current.drillTo('group'));
    expect(result.current.isFilters).toBe(false);
    expect(result.current.isOpen('group')).toBe(true);
    expect(result.current.isOpen('branch')).toBe(false);
  });

  it('returns to the filter sheet rather than to the list', () => {
    const { result } = renderHook(() => useFilterSheets<'group'>());

    act(() => result.current.openFilters());
    act(() => result.current.drillTo('group'));
    act(() => result.current.back());

    expect(result.current.isOpen('group')).toBe(false);
    expect(result.current.isFilters).toBe(true);
  });

  it('closes everything on close', () => {
    const { result } = renderHook(() => useFilterSheets<'group'>());

    act(() => result.current.drillTo('group'));
    act(() => result.current.close());

    expect(result.current.isOpen('group')).toBe(false);
    expect(result.current.isFilters).toBe(false);
  });
});
