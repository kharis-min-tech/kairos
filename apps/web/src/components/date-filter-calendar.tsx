'use client';

import { useMemo, useState } from 'react';
import { Calendar, cn, monthGrid, toDateKey } from '@kairos/ui';
import type { CalendarRange } from '@kairos/ui';
import { CalendarDays, ChevronDown } from 'lucide-react';
import type { CalendarDay } from '@kairos/ui';

/**
 * The date filter that sits at the top of a register, and the hook that
 * applies it.
 *
 * Every surface using this already had a list and already had the rows in
 * hand; the calendar narrows what is on screen rather than fetching
 * anything of its own. That is why the filtering is client-side and why
 * there is no loading state here — there is nothing to wait for.
 *
 * It renders flush: no card, no border, no heading. See the note on
 * `Calendar` for why a filter in its own panel is the wrong shape.
 */

export interface DateFilterState<T> {
  month: Date;
  setMonth: (d: Date) => void;
  /** The chosen days. Empty means "all dates". */
  selected: string[];
  setSelected: (dates: string[]) => void;
  /** Days in the loaded rows that have something, with their counts. */
  days: CalendarDay[];
  /** `rows`, narrowed to the chosen day. Unchanged when nothing is chosen. */
  filtered: T[];
}

/**
 * @param rows   everything the page already loaded
 * @param dateOf the row's local `YYYY-MM-DD`, or null when it has no date
 */
export function useDateFilter<T>(
  rows: T[],
  dateOf: (row: T) => string | null,
  /**
   * Hand the month in when the page FETCHES by it, as the service register
   * does. Without that the dots describe only the rows that happened to be
   * loaded, so a day with services on it looks empty until you page to it —
   * the calendar would be lying about the month it is showing.
   */
  controlledMonth?: { month: Date; setMonth: (d: Date) => void },
): DateFilterState<T> {
  const [ownMonth, setOwnMonth] = useState(() => new Date());
  const month = controlledMonth?.month ?? ownMonth;
  const setMonth = controlledMonth?.setMonth ?? setOwnMonth;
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
  /** Announced as the grid's name, e.g. "Filter services by date". */
  label: string;
  /** What the rows are, for the summary line: "services", "meetings". */
  noun: string;
  /** Start collapsed. The grid still costs six rows of height when open. */
  defaultOpen?: boolean;
}

export function DateFilterCalendar<T>({
  state,
  label,
  noun,
  defaultOpen = true,
}: DateFilterCalendarProps<T>) {
  const { month, setMonth, selected, setSelected, days, filtered } = state;
  const [open, setOpen] = useState(defaultOpen);

  /**
   * The summary survives collapsing, on purpose.
   *
   * Hiding the grid must not hide the FACT that a date is filtering the list
   * — somebody who collapses the calendar on a phone, scrolls, and finds
   * three rows where there were forty has been handed a bug to report. So
   * when a day is chosen the line below stays put whether the grid is open
   * or shut, and carries the way out with it.
   */
  const summary = selected.length > 0 ? (
    <>
      {filtered.length} {filtered.length === 1 ? noun.replace(/s$/, '') : noun}{' '}
      {selected.length === 1 ? 'on' : 'between'}{' '}
      <span className="font-medium text-foreground">{describeDates(selected)}</span>
      {/*
        One day is a start waiting for its end, and nothing else on screen
        says so. Without this line the one-day filter reads as the whole
        interaction and the range is never found.
      */}
      {selected.length === 1 && ' · Click another date to end the range.'}
      {' · '}
      <button
        type="button"
        onClick={() => setSelected([])}
        className="rounded font-medium text-[#5D3FD3] underline-offset-2 hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f8b537]"
      >
        Show all dates
      </button>
    </>
  ) : (
    <>Click a start date, then an end date. Dotted days have {noun}.</>
  );

  return (
    <div className="space-y-2">
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        aria-controls="date-filter-grid"
        className="-ml-1 flex h-11 items-center gap-1.5 rounded px-1 text-sm font-medium text-foreground transition-colors hover:text-[#5D3FD3] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f8b537] sm:h-8"
      >
        <CalendarDays className="size-4" strokeWidth={1.5} />
        {/*
          The control says what it filters, not what pressing it does. When a
          date is active it says so here too, because this is the one line
          that is always on screen.
        */}
        {selected.length > 0 ? describeDates(selected) : 'Filter by date'}
        <ChevronDown
          className={cn('size-4 transition-transform', open && 'rotate-180')}
          strokeWidth={1.5}
          aria-hidden="true"
        />
      </button>

      <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:gap-x-6">
        {open && (
          <div id="date-filter-grid">
            <Calendar
              label={label}
              month={month}
              onMonthChange={setMonth}
              days={days}
              selected={selected}
              onSelect={setSelected}
            />
          </div>
        )}

        {(open || selected.length > 0) && (
          <p className="text-sm text-muted-foreground sm:pt-1 sm:text-xs">{summary}</p>
        )}
      </div>
    </div>
  );
}

/**
 * `{from: '2026-10-04', to: '2026-10-11'}` → `4 – 11 October 2026`, and a
 * single day as its full date. Trims the parts the two ends share, because
 * "4 October 2026 – 11 October 2026" makes the reader do the comparing.
 */
export function formatRange(range: CalendarRange): string {
  if (range.from === range.to) return formatDay(range.from);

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

  const right = b.toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return `${left} – ${right}`;
}

function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y!, m! - 1, d!);
}

/** `2026-10-04` → `Sunday, 4 October 2026`. Parsed as a local date. */
function formatDay(key: string): string {
  return parseDay(key).toLocaleDateString('en-GB', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

/**
 * A timestamp's local day. `toISOString().slice(0,10)` would shift it in BST.
 *
 * Accepts a `Date` as well as a string because the api-client hands some
 * date columns back already parsed and others as ISO text, and a caller
 * should not have to know which — getting it wrong files a meeting under
 * the wrong day, which on a register is the whole bug.
 */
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

/**
 * The first and last day the grid will display for a month, as local
 * `YYYY-MM-DD`. Includes the neighbouring days in the first and last rows,
 * so a service on 30 September is dotted when October is on screen.
 */
export function monthWindow(month: Date): { from: string; to: string } {
  const cells = monthGrid(month);
  return { from: toDateKey(cells[0]!), to: toDateKey(cells[cells.length - 1]!) };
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
 * The chosen days as a person reads them.
 *
 *   one day        Sunday, 4 October 2026
 *   a run          4 – 11 October 2026
 *   a few apart    11 and 18 October 2026
 *   many apart     5 dates in October 2026
 *
 * Scattered days are named rather than counted while there are few enough
 * to read, because "2 dates" makes somebody open the calendar again to find
 * out which two.
 */
export function describeDates(dates: string[]): string {
  if (dates.length === 0) return '';
  const sorted = [...dates].sort();
  if (sorted.length === 1) return formatDay(sorted[0]!);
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
    const list =
      dayNumbers.slice(0, -1).join(', ') + ' and ' + dayNumbers[dayNumbers.length - 1];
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
