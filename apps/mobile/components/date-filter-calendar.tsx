import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { ChevronDown, CalendarDays } from 'lucide-react-native';
import {
  Calendar,
  toDateKey,
  spacing,
  typography,
  useColors,
  useThemedStyles,
  type CalendarDay,
  type CalendarRange,
  type ThemeColors,
} from '@kairos/ui-native';

/**
 * The date filter that sits at the top of a register, and the hook that
 * applies it. The web app has the same pair, and they behave the same way
 * on purpose: tap a start date, tap an end date, and the days between are
 * the filter. Tapping the start again, before an end is chosen, clears.
 *
 * Filtering is over the rows the screen already loaded. There is no fetch
 * here and so no loading state.
 */

export interface DateFilterState<T> {
  month: Date;
  setMonth: (d: Date) => void;
  /** The chosen days. Empty means "all dates". */
  selected: string[];
  setSelected: (dates: string[]) => void;
  days: CalendarDay[];
  /** `rows`, narrowed to the chosen span. Unchanged when nothing is chosen. */
  filtered: T[];
}

export function useDateFilter<T>(
  rows: T[],
  dateOf: (row: T) => string | null,
): DateFilterState<T> {
  const [month, setMonth] = useState(() => new Date());
  const [selected, setSelected] = useState<string[]>([]);

  const days = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows) {
      const key = dateOf(row);
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return [...counts.entries()].map(([date, count]) => ({ date, count }));
  }, [rows, dateOf]);

  const filtered = useMemo(() => {
    if (selected.length === 0) return rows;
    const chosen = new Set(selected);
    return rows.filter((r) => {
      const key = dateOf(r);
      return !!key && chosen.has(key);
    });
  }, [rows, selected, dateOf]);

  return { month, setMonth, selected, setSelected, days, filtered };
}

export interface DateFilterCalendarProps<T> {
  state: DateFilterState<T>;
  label: string;
  /** What the rows are, for the summary line: "services", "meetings". */
  noun: string;
  /** Start collapsed. The grid costs six rows of height when open. */
  defaultOpen?: boolean;
}

export function DateFilterCalendar<T>({
  state,
  label,
  noun,
  defaultOpen = false,
}: DateFilterCalendarProps<T>) {
  const { month, setMonth, selected, setSelected, days, filtered } = state;
  const [open, setOpen] = useState(defaultOpen);
  const c = useColors();
  const styles = useThemedStyles(makeStyles);

  /**
   * The summary survives collapsing, on purpose. Hiding the grid must not
   * hide the FACT that a date is filtering the list — somebody who collapses
   * it, scrolls, and finds three rows where there were forty has been handed
   * a bug to report.
   */
  const one = filtered.length === 1;

  return (
    <View style={styles.wrap}>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={
          selected.length > 0 ? `Date filter, ${describeDates(selected)}` : 'Filter by date'
        }
        style={styles.toggle}
        hitSlop={6}
      >
        <CalendarDays color={c.primary} size={16} strokeWidth={1.6} />
        <Text style={styles.toggleText}>
          {selected.length > 0 ? describeDates(selected) : 'Filter by date'}
        </Text>
        <ChevronDown
          color={c.inkMuted}
          size={16}
          strokeWidth={1.6}
          style={open ? styles.chevronOpen : undefined}
        />
      </Pressable>

      {open ? (
        <Calendar
          label={label}
          month={month}
          onMonthChange={setMonth}
          days={days}
          selected={selected}
          onSelect={setSelected}
        />
      ) : null}

      {open || selected.length > 0 ? (
        <View style={styles.summaryRow}>
          {selected.length > 0 ? (
            <>
              <Text style={styles.summary}>
                {filtered.length} {one ? noun.replace(/s$/, '') : noun}{' '}
                {selected.length === 1 ? 'on' : 'between'} {describeDates(selected)}
              </Text>
              {/* One day is a start waiting for its end, and nothing else on
                  screen says so. Without this line the one-day filter looks
                  like the whole interaction and the range is never found. */}
              {selected.length === 1 ? (
                <Text style={styles.summary}>Tap another date to end the range.</Text>
              ) : null}
              <Pressable
                onPress={() => setSelected([])}
                accessibilityRole="button"
                hitSlop={8}
              >
                <Text style={styles.clear}>Show all dates</Text>
              </Pressable>
            </>
          ) : (
            <Text style={styles.summary}>
              Tap a start date, then an end date. Dotted days have {noun}.
            </Text>
          )}
        </View>
      ) : null}
    </View>
  );
}

/** A timestamp's local day. `toISOString().slice(0,10)` would shift it in BST. */
export function localDay(value: string | Date | null | undefined): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : toDateKey(value);
  }
  // A plain `YYYY-MM-DD` is already a local day; parsing it as a Date would
  // read it as UTC midnight and, west of Greenwich, hand back the day before.
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : toDateKey(d);
}

function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/**
 * A span as a person reads it. Trims the parts the two ends share, because
 * "4 October 2026 – 11 October 2026" makes the reader do the comparing.
 */
export function formatRange(range: CalendarRange): string {
  if (range.from === range.to) {
    return parseDay(range.from).toLocaleDateString('en-GB', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    });
  }
  const a = parseDay(range.from);
  const b = parseDay(range.to);
  const sameYear = a.getFullYear() === b.getFullYear();
  const sameMonth = sameYear && a.getMonth() === b.getMonth();
  const left = sameMonth
    ? `${a.getDate()}`
    : a.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        ...(sameYear ? {} : { year: 'numeric' }),
      });
  const right = b.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
  return `${left} – ${right}`;
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: { gap: spacing.xs },
    toggle: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      height: 44,
    },
    toggleText: { ...typography.body, color: c.ink, fontWeight: '600', flexShrink: 1 },
    chevronOpen: { transform: [{ rotate: '180deg' }] },
    summaryRow: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 },
    summary: { ...typography.meta, color: c.inkMuted },
    clear: { ...typography.meta, color: c.primary, fontWeight: '600' },
  });
}

/** True when the days run back to back with no gap. */
export function isConsecutive(dates: string[]): boolean {
  if (dates.length < 2) return true;
  const sorted = [...dates].sort();
  for (let i = 1; i < sorted.length; i++) {
    const prev = parseDay(sorted[i - 1]!);
    prev.setDate(prev.getDate() + 1);
    if (toDateKey(prev) !== sorted[i]) return false;
  }
  return true;
}

/**
 * The chosen days as a person reads them. Mirrors the web wording exactly.
 *
 *   one day        Sunday, 4 October 2026
 *   a run          4 – 11 October 2026
 *   a few apart    11 and 18 October 2026
 *   many apart     5 dates in October 2026
 *
 * Scattered days are named rather than counted while there are few enough
 * to read: "2 dates" makes somebody open the calendar again to find out
 * which two.
 */
export function describeDates(dates: string[]): string {
  if (dates.length === 0) return '';
  const sorted = [...dates].sort();
  if (sorted.length === 1) return formatRange({ from: sorted[0]!, to: sorted[0]! });
  if (isConsecutive(sorted)) {
    return formatRange({ from: sorted[0]!, to: sorted[sorted.length - 1]! });
  }

  const sameMonth = sorted.every((d) => d.slice(0, 7) === sorted[0]!.slice(0, 7));
  if (sorted.length <= 3 && sameMonth) {
    const dayNumbers = sorted.map((d) => parseDay(d).getDate());
    const tail = parseDay(sorted[sorted.length - 1]!).toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
    const list = dayNumbers.slice(0, -1).join(', ') + ' and ' + dayNumbers[dayNumbers.length - 1];
    return `${list} ${tail}`;
  }

  if (sameMonth) {
    const month = parseDay(sorted[0]!).toLocaleDateString('en-GB', {
      month: 'long',
      year: 'numeric',
    });
    return `${sorted.length} dates in ${month}`;
  }
  return `${sorted.length} dates`;
}
