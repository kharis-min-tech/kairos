import React, { useMemo } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { spacing, typography, type ThemeColors } from './tokens';
import { useColors } from './theme';

/**
 * A compact month grid used to FILTER the register beneath it.
 *
 * The web app has the same control, and the two are deliberately the same
 * thing: tap a start date, tap an end date, and the days between fill in.
 * Tapping the start again, before an end is chosen, clears.
 *
 * ── Why no drag gesture ───────────────────────────────────────────────────
 *
 * There was one, and it was removed. A PanResponder owned the whole grid so
 * a finger could paint across days, which cost two things:
 *
 *   - It claimed the gesture on VERTICAL movement too, and the grid sits
 *     inside a vertical ScrollView on every screen that uses it. A finger
 *     starting on the grid and swiping up to scroll the page painted a
 *     multi-week range and committed it on release. 42 cells of the page
 *     could not be scrolled from, and trying silently selected dates.
 *   - It mapped touches with `locationX`/`locationY`, which React Native
 *     gives relative to the view that RECEIVED the touch — one of the 42
 *     child cells — then divided by the GRID's width. The arithmetic was
 *     against the wrong origin.
 *
 * Two taps express a range without either problem, and it is the gesture
 * every other date picker uses. Don't reintroduce the drag.
 */

/** An inclusive span of local dates. A single day is `from === to`. */
export interface CalendarRange {
  from: string;
  to: string;
}

export interface CalendarDay {
  /** `YYYY-MM-DD`, in the church's local date, never a UTC instant. */
  date: string;
  /** How many rows fall on the day. Drives the dot and the day's label. */
  count?: number;
}

export interface CalendarProps {
  month: Date;
  onMonthChange: (next: Date) => void;
  days?: CalendarDay[];
  /**
   * The chosen days, already expanded. Empty means "all dates".
   *
   * Always a contiguous span. A list rather than a `CalendarRange` because
   * every consumer asks "is this day in the filter?", and a list answers
   * that without re-expanding on each row. Exactly one day means a range
   * whose end has not been tapped yet, which is also a usable one-day
   * filter, so there is no third state to represent.
   */
  selected?: string[];
  /** Called with the new set of days. Empty means the filter was cleared. */
  onSelect?: (dates: string[]) => void;
  /** Announced as the grid's name, e.g. "Filter services by date". */
  label: string;
}

const WEEKDAY_INITIALS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
const WEEKDAY_NAMES = [
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
  'Sunday',
];

/** `YYYY-MM-DD` in LOCAL time. `toISOString` would shift the day in BST. */
export function toDateKey(d: Date): string {
  const m = `${d.getMonth() + 1}`.padStart(2, '0');
  const day = `${d.getDate()}`.padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Puts a range the right way round, whichever end was tapped first. */
export function normaliseRange(a: string, b: string): CalendarRange {
  return a <= b ? { from: a, to: b } : { from: b, to: a };
}

/** Every local date in an inclusive span. */
export function expandRange(range: CalendarRange): string[] {
  const out: string[] = [];
  const [y, m, d] = range.from.split('-').map(Number);
  const cursor = new Date(y!, m! - 1, d!);
  for (let key = toDateKey(cursor); key <= range.to; key = toDateKey(cursor)) {
    out.push(key);
    cursor.setDate(cursor.getDate() + 1);
  }
  return out;
}

/**
 * The selection after tapping `date`. The whole two-tap rule, in one pure
 * function so it can be tested without rendering a grid.
 *
 * The pending start is DERIVED from `selected` rather than held in separate
 * anchor state, because a one-day selection already is a pending start. Held
 * separately it would go stale: the "Show all dates" control clears the
 * filter from outside the grid, and nothing tells the grid that happened, so
 * the next tap would complete a range from a day the user can no longer see.
 */
export function nextSelection(selected: string[], date: string): string[] {
  // No start yet, or a finished range: this tap begins a fresh one.
  if (selected.length !== 1) return [date];
  // Tapping the pending start again clears. This is the only way back to
  // "all dates" from inside the grid itself.
  if (selected[0] === date) return [];
  return expandRange(normaliseRange(selected[0]!, date));
}

/** Monday-first offset: JS gives Sunday 0, which would misalign the grid. */
function mondayIndex(d: Date): number {
  return (d.getDay() + 6) % 7;
}

/**
 * The 6×7 cells a month grid needs, including the neighbouring days that
 * fill the first and last rows. Always six rows, so the control does not
 * change height between months and shove the list below it up and down.
 */
export function monthGrid(month: Date): Date[] {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const start = new Date(first);
  start.setDate(first.getDate() - mondayIndex(first));
  return Array.from({ length: 42 }, (_, i) => {
    const d = new Date(start);
    d.setDate(start.getDate() + i);
    return d;
  });
}

export function Calendar({
  month,
  onMonthChange,
  days = [],
  selected = [],
  onSelect,
  label,
}: CalendarProps) {
  const c = useColors();
  const styles = useMemo(() => makeStyles(c), [c]);

  const cells = useMemo(() => monthGrid(month), [month]);
  const keys = useMemo(() => cells.map(toDateKey), [cells]);

  const byDate = useMemo(() => {
    const m = new Map<string, CalendarDay>();
    for (const d of days) m.set(d.date, d);
    return m;
  }, [days]);

  const shown = useMemo(() => new Set(selected), [selected]);
  const todayKey = toDateKey(new Date());
  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const shift = (by: number) =>
    onMonthChange(new Date(month.getFullYear(), month.getMonth() + by, 1));

  const tap = (key: string) => onSelect?.(nextSelection(selected, key));

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Pressable
          onPress={() => shift(-1)}
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          style={styles.nav}
          hitSlop={8}
        >
          <Text style={styles.navGlyph}>‹</Text>
        </Pressable>
        <Text
          style={styles.monthLabel}
          accessibilityLiveRegion="polite"
          accessibilityRole="header"
        >
          {monthLabel}
        </Text>
        <Pressable
          onPress={() => shift(1)}
          accessibilityRole="button"
          accessibilityLabel="Next month"
          style={styles.nav}
          hitSlop={8}
        >
          <Text style={styles.navGlyph}>›</Text>
        </Pressable>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAY_INITIALS.map((w, i) => (
          <View key={i} style={styles.weekCell} accessibilityLabel={WEEKDAY_NAMES[i]}>
            <Text style={styles.weekText}>{w}</Text>
          </View>
        ))}
      </View>

      <View style={styles.grid} accessibilityLabel={label}>
        {cells.map((cell, i) => {
          const key = keys[i]!;
          const inMonth = cell.getMonth() === month.getMonth();
          const data = byDate.get(key);
          const isToday = key === todayKey;
          const isChosen = shown.has(key);

          return (
            <Pressable
              key={key}
              onPress={() => tap(key)}
              accessibilityRole="button"
              accessibilityState={{ selected: isChosen }}
              // The date is the name; what is on it is the value. Without
              // this the day announces as a bare number and the dot is
              // decoration a screen reader cannot see.
              accessibilityLabel={`${cell.toLocaleDateString('en-GB', {
                weekday: 'long',
                day: 'numeric',
                month: 'long',
                year: 'numeric',
              })}${
                data?.count
                  ? `. ${data.count} ${data.count === 1 ? 'entry' : 'entries'}`
                  : '. Nothing recorded'
              }`}
              style={[
                styles.cell,
                // Every day in the span is solid, so the range reads as one
                // block. A lone chosen day is a start waiting for its end.
                isChosen && { backgroundColor: c.primary },
              ]}
            >
              <Text
                style={[
                  styles.cellText,
                  !inMonth && styles.cellTextOutside,
                  isToday && !isChosen && styles.cellTextToday,
                  isChosen && styles.cellTextOnBrand,
                ]}
              >
                {cell.getDate()}
              </Text>
              {data?.count ? (
                <View
                  style={[
                    styles.dot,
                    // `onPrimary`, not a literal white: this dot sits on the
                    // brand fill when the day is chosen, and the token is what
                    // a palette change reaches.
                    { backgroundColor: isChosen ? c.onPrimary : c.primary },
                  ]}
                />
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

/** 44pt, the floor in Apple's and Google's guidance and in WCAG 2.5.5. */
const CELL_HEIGHT = 44;

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: { width: '100%', maxWidth: 360 },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      marginBottom: spacing.xs,
    },
    nav: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    navGlyph: { ...typography.body, color: c.inkMuted, fontSize: 20 },
    monthLabel: { ...typography.body, color: c.ink, fontWeight: '600', textAlign: 'center' },
    weekRow: { flexDirection: 'row' },
    weekCell: { width: `${100 / 7}%`, alignItems: 'center', paddingBottom: 4 },
    weekText: { ...typography.meta, color: c.inkMuted, fontWeight: '600', fontSize: 11 },
    grid: { flexDirection: 'row', flexWrap: 'wrap' },
    cell: {
      width: `${100 / 7}%`,
      height: CELL_HEIGHT,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 4,
    },
    cellText: { ...typography.body, color: c.ink },
    cellTextOutside: { color: c.inkFaded, opacity: 0.45 },
    cellTextToday: { color: c.primary, fontWeight: '700' },
    cellTextOnBrand: { color: c.onPrimary, fontWeight: '600' },
    dot: { position: 'absolute', bottom: 5, width: 4, height: 4, borderRadius: 2 },
  });
}
