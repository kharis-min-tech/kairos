import React, { useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  Pressable,
  StyleSheet,
  PanResponder,
  type LayoutChangeEvent,
} from 'react-native';
import { spacing, typography, type ThemeColors } from './tokens';
import { useColors } from './theme';

/**
 * A compact month grid used to FILTER the register beneath it.
 *
 * The web app has the same control, and the two are deliberately the same
 * thing: tap a day to narrow the list to it, or drag across days for a
 * span. Tapping the chosen day again clears.
 *
 * ── Why a PanResponder and not a Pressable per day ───────────────────────
 *
 * A drag has to keep selecting as the finger moves OVER days it did not
 * start on, and a child Pressable cannot see a touch that began in its
 * sibling. So one responder owns the whole grid and works out which cell
 * the finger is over from its position. The Pressables remain for taps and,
 * more importantly, for screen readers — a grid of 42 cells with no
 * focusable children is unreachable with VoiceOver or TalkBack.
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
   * The chosen days. Empty means "all dates".
   *
   * A list rather than a span: a span answers "that fortnight", a list
   * answers "the 11th and the 18th", and only a list can express the second.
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

/** Puts a range the right way round, however it was dragged. */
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

/** Adds the date, or removes it when it is already chosen. Kept sorted. */
export function toggleDate(dates: string[], date: string): string[] {
  return dates.includes(date) ? dates.filter((d) => d !== date) : [...dates, date].sort();
}

/** Adds every date in the span, leaving the ones already chosen alone. */
export function addRange(dates: string[], range: CalendarRange): string[] {
  return [...new Set([...dates, ...expandRange(range)])].sort();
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

  const [drag, setDrag] = useState<{ anchor: string; over: string } | null>(null);
  /** Grid width, measured once, so a touch can be mapped to a column. */
  const [gridWidth, setGridWidth] = useState(0);

  /**
   * PanResponder closes over its callbacks once, so reading `drag` or
   * `selected` from state inside it would see the values from first render
   * forever. These refs are what the gesture actually reads.
   */
  const dragRef = useRef(drag);
  dragRef.current = drag;
  const widthRef = useRef(gridWidth);
  widthRef.current = gridWidth;
  const keysRef = useRef(keys);
  keysRef.current = keys;
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const cellAt = (x: number, y: number): string | null => {
    const w = widthRef.current;
    if (!w) return null;
    const col = Math.floor((x / w) * 7);
    const row = Math.floor(y / CELL_HEIGHT);
    if (col < 0 || col > 6 || row < 0 || row > 5) return null;
    return keysRef.current[row * 7 + col] ?? null;
  };

  const pan = useRef(
    PanResponder.create({
      // Claim the gesture only once the finger has actually travelled, so a
      // plain tap still goes to the Pressable underneath and keeps its
      // press feedback and its accessibility behaviour.
      onMoveShouldSetPanResponder: (_e, g) => Math.abs(g.dx) > 4 || Math.abs(g.dy) > 4,
      onPanResponderGrant: (e) => {
        const key = cellAt(e.nativeEvent.locationX, e.nativeEvent.locationY);
        if (key) setDrag({ anchor: key, over: key });
      },
      onPanResponderMove: (e) => {
        const key = cellAt(e.nativeEvent.locationX, e.nativeEvent.locationY);
        const d = dragRef.current;
        if (key && d && key !== d.over) setDrag({ anchor: d.anchor, over: key });
      },
      onPanResponderRelease: () => {
        const d = dragRef.current;
        if (!d) return;
        const range = normaliseRange(d.anchor, d.over);
        const sel = selectedRef.current ?? [];
        // A press that never moved is a tap, and a tap toggles — which keeps
        // "tap the same day again to clear" working and lets the 11th and
        // the 18th both be chosen without the days between.
        onSelectRef.current?.(
          range.from === range.to ? toggleDate(sel, range.from) : addRange(sel, range),
        );
        setDrag(null);
      },
      // A gesture taken over by a parent scroll view must not leave the
      // grid mid-drag with a range half-painted.
      onPanResponderTerminate: () => setDrag(null),
    }),
  ).current;

  /**
   * Everything already chosen, plus the span being dragged right now so the
   * drag is visible before it is committed.
   */
  const shown = useMemo(() => {
    const set = new Set(selected);
    if (drag) for (const d of expandRange(normaliseRange(drag.anchor, drag.over))) set.add(d);
    return set;
  }, [selected, drag]);
  const todayKey = toDateKey(new Date());
  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const shift = (by: number) =>
    onMonthChange(new Date(month.getFullYear(), month.getMonth() + by, 1));

  const onGridLayout = (e: LayoutChangeEvent) => setGridWidth(e.nativeEvent.layout.width);

  const tap = (key: string) => onSelect?.(toggleDate(selected, key));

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

      <View
        style={styles.grid}
        onLayout={onGridLayout}
        accessibilityLabel={label}
        {...pan.panHandlers}
      >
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
                // Every chosen day is solid. Consecutive ones read as a span
                // on their own; days apart read as what they are.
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

/**
 * 44pt, the floor in Apple's and Google's guidance and in WCAG 2.5.5. It is
 * also the constant the touch-to-cell maths depends on, so it lives outside
 * the stylesheet where both can see it.
 */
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
