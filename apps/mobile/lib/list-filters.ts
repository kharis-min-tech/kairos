import { useCallback, useMemo, useRef, useState } from 'react';
import { useDebounced } from '@kairos/ui-native';

type FilterValues = Record<string, unknown>;

/**
 * Filters, for as long as the app is running.
 *
 * Every list filter in the app was `useState` inside the screen and was
 * discarded the moment you opened a member and came back, which made working
 * through a list the slowest thing in the app. They now survive navigation
 * and die with the process, which is the middle option on purpose: a filter
 * that survives a restart is one the user has forgotten, and a list missing
 * half a branch for a reason nobody can see is a support call rather than a
 * feature.
 *
 * A plain module Map rather than a store, because nothing renders from it:
 * it is read once when a screen mounts and written when a filter changes.
 */
const sessionFilters = new Map<string, FilterValues>();

/**
 * Drops every remembered filter. Called on sign-out.
 *
 * Not optional. Phones get handed round at church, and the second person to
 * sign in must not inherit the first person's view of a list, which could be
 * narrowed to one fellowship or one branch without saying so.
 */
export function clearAllListFilters(): void {
  sessionFilters.clear();
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => Object.is(v, b[i]));
  }
  return Object.is(a, b);
}

export interface ListFilters<F extends FilterValues> {
  /** Live search text, as typed. */
  search: string;
  setSearch: (value: string) => void;
  /** Settled search text, for a query key. */
  debouncedSearch: string;
  filters: F;
  setFilter: <K extends keyof F>(key: K, value: F[K]) => void;
  /** Filters back to their defaults, and the search box emptied. */
  clear: () => void;
  /** Filters differing from their default. Drives the badge on `FilterBar`. */
  activeCount: number;
  /** Anything on at all, search included. */
  dirty: boolean;
}

/**
 * The filter state for one list screen.
 *
 * `key` names the screen and is the session store's key, so two screens
 * filtering the same entity keep their own view. Pass the same literal every
 * time: a key built from a route param would remember one department's filter
 * under another's.
 *
 * Search is deliberately never restored. A stale search term is the one
 * filter people forget they typed, and unlike a chip it leaves no mark on the
 * collapsed bar.
 */
export function useListFilters<F extends FilterValues>(
  key: string,
  defaults: F,
  options: { debounceMs?: number } = {},
): ListFilters<F> {
  const { debounceMs = 300 } = options;

  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search.trim(), debounceMs);

  // Held in a ref because callers pass an object literal, which would
  // otherwise be a new identity on every render.
  const defaultsRef = useRef(defaults);

  const [filters, setFilters] = useState<F>(() => ({
    ...defaults,
    ...((sessionFilters.get(key) ?? {}) as Partial<F>),
  }));

  const setFilter = useCallback(
    <K extends keyof F>(k: K, value: F[K]) => {
      setFilters((prev) => {
        const next = { ...prev, [k]: value };
        sessionFilters.set(key, next);
        return next;
      });
    },
    [key],
  );

  const clear = useCallback(() => {
    setFilters(defaultsRef.current);
    sessionFilters.delete(key);
    setSearch('');
  }, [key]);

  const activeCount = useMemo(
    () =>
      Object.keys(defaultsRef.current).filter(
        (k) => !sameValue(filters[k], defaultsRef.current[k]),
      ).length,
    [filters],
  );

  return {
    search,
    setSearch,
    debouncedSearch,
    filters,
    setFilter,
    clear,
    activeCount,
    dirty: activeCount > 0 || search.length > 0,
  };
}

/**
 * The one line under the search box, naming what is on.
 *
 * Pass the human label for each filter that is not at its default, or a
 * falsy value for one that is. Returns `null` when nothing is on, which is
 * what `FilterBar` wants.
 */
export function summarise(...parts: (string | null | undefined | false)[]): string | null {
  const kept = parts.filter((p): p is string => typeof p === 'string' && p.length > 0);
  return kept.length > 0 ? kept.join(', ') : null;
}

/**
 * Which sheet is open, where only one may be.
 *
 * The filter sheet drills into a picker, and both are `Modal`s. Nesting one
 * inside the other leaves iOS showing a sheet over a sheet it cannot dismiss,
 * so this holds a single value instead: opening the picker closes the filter
 * sheet, and closing the picker returns to it. One modal at a time, by
 * construction rather than by remembering to.
 */
export function useFilterSheets<K extends string>() {
  const [open, setOpen] = useState<'filters' | K | null>(null);

  return useMemo(
    () => ({
      /** True while the filter sheet itself is up. */
      isFilters: open === 'filters',
      openFilters: () => setOpen('filters'),
      /** True while that named picker is up. */
      isOpen: (k: K) => open === k,
      /** Open a picker, closing the filter sheet. */
      drillTo: (k: K) => setOpen(k),
      /** Close a picker and return to the filter sheet. */
      back: () => setOpen('filters'),
      /** Close everything. */
      close: () => setOpen(null),
    }),
    [open],
  );
}
