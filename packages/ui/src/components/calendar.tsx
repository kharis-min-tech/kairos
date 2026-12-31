import * as React from 'react';
import { cn } from '../lib/utils';

/**
 * A compact month grid used to FILTER the list beneath it.
 *
 * ── What it is, and what it is not ────────────────────────────────────────
 *
 * This is a filter control, the same kind of thing as a dropdown, and it is
 * sized like one. It is not a view: it does not replace the register, it
 * narrows it. Picking 4 October leaves the page showing the list it always
 * showed with only that day's rows in it.
 *
 * Selection is a two-step range: click a start date, click an end date, and
 * the days between fill in. Clicking the start again, before an end is
 * chosen, clears. There was a pointer drag as well, and it was removed: it
 * needed `touch-none` on the whole grid, which stopped a touch screen
 * scrolling the page from any of the 42 cells, and the same gesture on the
 * React Native twin silently painted a multi-week range whenever a finger
 * swiped up to scroll. Two clicks say the same thing and cost neither.
 * Don't reintroduce the drag.
 *
 * It carries no card, no border and no heading of its own. A filter sitting
 * in its own panel above the thing it filters reads as a second section and
 * competes with the content; this sits flush at the top of the page.
 *
 * Days that have something in them are dotted, so the control also answers
 * "which days are worth clicking" before anything is clicked — which is the
 * reason to use a calendar here rather than two date fields.
 *
 * `DateSelect` remains the only way to TYPE a date (DESIGN.md §6). This is
 * for picking one off a month you can see.
 */

export interface CalendarDay {
  /** `YYYY-MM-DD`, in the church's local date, never a UTC instant. */
  date: string;
  /** How many rows fall on the day. Drives the dot and the day's summary. */
  count?: number;
}

/** An inclusive span of local dates. A single day is `from === to`. */
export interface CalendarRange {
  from: string;
  to: string;
}

/** Puts a range the right way round, whichever end was chosen first. */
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
 * The selection after clicking `date`. The whole two-step rule, in one pure
 * function so it can be tested without rendering a grid.
 *
 * The pending start is DERIVED from `selected` rather than held in separate
 * anchor state, because a one-day selection already is a pending start. Held
 * separately it would go stale: the "Show all dates" control clears the
 * filter from outside the grid, and nothing tells the grid that happened, so
 * the next click would complete a range from a day the user can no longer
 * see.
 */
export function nextSelection(selected: string[], date: string): string[] {
  // No start yet, or a finished range: this click begins a fresh one.
  if (selected.length !== 1) return [date];
  // Clicking the pending start again clears. This is the only way back to
  // "all dates" from inside the grid itself.
  if (selected[0] === date) return [];
  return expandRange(normaliseRange(selected[0]!, date));
}

export interface CalendarProps {
  /** Any date inside the month on show. Controlled. */
  month: Date;
  onMonthChange: (next: Date) => void;
  /** Only days that have something. Days absent from this list render plain. */
  days?: CalendarDay[];
  /**
   * The chosen days, already expanded. Empty means "all dates".
   *
   * Always a contiguous span. A list rather than a `CalendarRange` because
   * every consumer asks "is this day in the filter?", and a list answers
   * that without re-expanding on each row. Exactly one day means a range
   * whose end has not been chosen yet, which is also a usable one-day
   * filter, so there is no third state to represent.
   */
  selected?: string[];
  /** Called with the new set of days. Empty means the filter was cleared. */
  onSelect?: (dates: string[]) => void;
  /** Announced as the grid's name, e.g. "Filter services by date". */
  label: string;
  className?: string;
}

/**
 * Monday first. `lang` is en-GB and the week starts on Monday for every
 * church using this; a Sunday-first grid puts the main service of the week
 * in the first column and the one before it in the last.
 */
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
  className,
}: CalendarProps) {
  const byDate = React.useMemo(() => {
    const m = new Map<string, CalendarDay>();
    for (const d of days) m.set(d.date, d);
    return m;
  }, [days]);

  const cells = React.useMemo(() => monthGrid(month), [month]);
  /** Six rows of seven: `role="row"` is required between grid and gridcell. */
  const weeks = React.useMemo(
    () => Array.from({ length: 6 }, (_, i) => cells.slice(i * 7, i * 7 + 7)),
    [cells],
  );

  const shown = React.useMemo(() => new Set(selected), [selected]);

  const todayKey = toDateKey(new Date());
  const monthLabel = month.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' });

  const shift = (by: number) =>
    onMonthChange(new Date(month.getFullYear(), month.getMonth() + by, 1));

  /**
   * ── Keyboard movement across the grid ─────────────────────────────────
   *
   * Every day is a real `<button>`, so the grid was already reachable and
   * operable by keyboard. What it lacked was movement: Tab is the only way
   * through, which means up to 42 stops to cross a month, and the WAI-ARIA
   * grid pattern expects arrows instead.
   *
   * Arrows move by a day and by a week, Home and End reach the ends of the
   * week, and PageUp/PageDown change month. A move that leaves the rendered
   * six-week window turns the month over and takes focus with it, which is
   * what makes the whole year reachable without touching the nav buttons.
   *
   * Focus is moved by querying the cell's `data-date` rather than by holding
   * a ref per day: the grid re-renders on every month change, and a ref map
   * would have to be invalidated in step with it.
   */
  const gridRef = React.useRef<HTMLDivElement | null>(null);
  const [pendingFocus, setPendingFocus] = React.useState<string | null>(null);

  const focusCell = React.useCallback((key: string): boolean => {
    const el = gridRef.current?.querySelector<HTMLButtonElement>(`[data-date="${key}"]`);
    if (!el) return false;
    el.focus();
    return true;
  }, []);

  // After a month change the target day exists only once the new grid has
  // rendered, so the move is finished here rather than in the handler.
  React.useEffect(() => {
    if (!pendingFocus) return;
    focusCell(pendingFocus);
    setPendingFocus(null);
  }, [pendingFocus, focusCell, month]);

  const moveFocus = (from: string, deltaDays: number, monthDelta = 0) => {
    const [y, m, d] = from.split('-').map(Number) as [number, number, number];
    const target = monthDelta
      ? new Date(y, m - 1 + monthDelta, d)
      : new Date(y, m - 1, d + deltaDays);
    const key = toDateKey(target);

    // Already on screen? Move now. Otherwise turn the month over and let the
    // effect above land the focus once the new cells exist.
    if (!focusCell(key)) {
      onMonthChange(new Date(target.getFullYear(), target.getMonth(), 1));
      setPendingFocus(key);
    }
  };

  const onCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, key: string) => {
    const moves: Record<string, () => void> = {
      ArrowLeft: () => moveFocus(key, -1),
      ArrowRight: () => moveFocus(key, 1),
      ArrowUp: () => moveFocus(key, -7),
      ArrowDown: () => moveFocus(key, 7),
      PageUp: () => moveFocus(key, 0, -1),
      PageDown: () => moveFocus(key, 0, 1),
      Home: () => {
        const [y, m, d] = key.split('-').map(Number) as [number, number, number];
        const date = new Date(y, m - 1, d);
        // Monday-first, matching the header row.
        moveFocus(key, -((date.getDay() + 6) % 7));
      },
      End: () => {
        const [y, m, d] = key.split('-').map(Number) as [number, number, number];
        const date = new Date(y, m - 1, d);
        moveFocus(key, 6 - ((date.getDay() + 6) % 7));
      },
    };

    const move = moves[e.key];
    if (!move) return;
    // Only once a move is recognised, so Tab, Enter and Space are untouched.
    e.preventDefault();
    move();
  };

  /**
   * 44px is the smallest thing a finger hits reliably — the floor in both
   * Apple's and Google's guidance, and WCAG 2.5.5. The glyph inside stays
   * small; the hit area around it does not.
   */
  const nav =
    'flex size-11 shrink-0 items-center justify-center rounded text-base text-muted-foreground ' +
    'transition-colors hover:bg-muted hover:text-foreground sm:size-10 ' +
    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f8b537]';

  return (
    <div className={cn('w-full max-w-[22rem] select-none', className)}>
      <div className="mb-1 flex items-center justify-between gap-1">
        <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className={nav}>
          ‹
        </button>
        {/*
          A live region: month navigation changes every cell, and without it
          a screen-reader user hears nothing after pressing the arrow — the
          focused button's own label has not changed.
        */}
        <p
          aria-live="polite"
          className="flex-1 text-center text-sm font-semibold text-foreground"
        >
          {monthLabel}
        </p>
        <button type="button" onClick={() => shift(1)} aria-label="Next month" className={nav}>
          ›
        </button>
      </div>

      {/*
        No `touch-none` here, deliberately. It was needed while a finger
        could drag across days, and it meant a touch screen could not
        scroll the page from any of the 42 cells it covers.
      */}
      <div ref={gridRef} role="grid" aria-label={label}>
        <div role="row" className="grid grid-cols-7">
          {WEEKDAY_INITIALS.map((w, i) => (
            <div
              key={i}
              role="columnheader"
              aria-label={WEEKDAY_NAMES[i]}
              className="pb-1 text-center text-xs font-semibold text-muted-foreground"
            >
              {w}
            </div>
          ))}
        </div>

        {weeks.map((week, w) => (
          <div role="row" key={w} className="grid grid-cols-7">
            {week.map((cell) => {
              const key = toDateKey(cell);
              const inMonth = cell.getMonth() === month.getMonth();
              const data = byDate.get(key);
              const isToday = key === todayKey;
              const isChosen = shown.has(key);

              return (
                <button
                  key={key}
                  type="button"
                  role="gridcell"
                  data-date={key}
                  onKeyDown={(e) => onCellKeyDown(e, key)}
                  // The date is the accessible name; what is on it is the
                  // value. Without this a screen reader reads "8" and nothing
                  // else, and the dot is decoration it cannot see.
                  aria-label={`${cell.toLocaleDateString('en-GB', {
                    weekday: 'long',
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}${
                    data?.count
                      ? `. ${data.count} ${data.count === 1 ? 'entry' : 'entries'}`
                      : '. Nothing recorded'
                  }`}
                  aria-pressed={isChosen}
                  // One handler for every way in. Enter and Space fire click
                  // as well, so the keyboard walks the same two-step range as
                  // the mouse, with no second code path to keep in step.
                  onClick={() => onSelect?.(nextSelection(selected, key))}
                  className={cn(
                    'relative flex h-11 w-full items-center justify-center rounded text-sm transition-colors',
                    'sm:h-10 sm:text-sm',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f8b537]',
                    inMonth ? 'text-foreground' : 'text-muted-foreground/35',
                    // Every day in the span is solid, so the range reads
                    // as one block. A lone chosen day is a start waiting
                    // for its end.
                    isChosen && 'bg-[#5D3FD3] font-semibold text-white',
                    !isChosen && isToday && 'font-bold text-[#5D3FD3] hover:bg-muted',
                    !isChosen && !isToday && 'hover:bg-muted',
                  )}
                >
                  {cell.getDate()}
                  {data?.count ? (
                    <span
                      aria-hidden="true"
                      className={cn(
                        'absolute bottom-1 size-1 rounded-full sm:bottom-0.5',
                        isChosen ? 'bg-white' : 'bg-[#5D3FD3]',
                      )}
                    />
                  ) : null}
                </button>
              );
            })}
          </div>
        ))}
      </div>
    </div>
  );
}
