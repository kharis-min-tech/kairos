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
 * showed with only that day's rows in it, and picking the day again clears.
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
  return dates.includes(date)
    ? dates.filter((d) => d !== date)
    : [...dates, date].sort();
}

/** Adds every date in the span, leaving the ones already chosen alone. */
export function addRange(dates: string[], range: CalendarRange): string[] {
  return [...new Set([...dates, ...expandRange(range)])].sort();
}

export interface CalendarProps {
  /** Any date inside the month on show. Controlled. */
  month: Date;
  onMonthChange: (next: Date) => void;
  /** Only days that have something. Days absent from this list render plain. */
  days?: CalendarDay[];
  /**
   * The chosen days. Empty means "all dates".
   *
   * A list rather than a span, because the two are different questions: a
   * span answers "that fortnight", a list answers "the 11th and the 18th —
   * the two Sundays I was away". Only a list can express the second, and a
   * span is just a list whose days happen to be consecutive.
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

  /**
   * The span being dragged, before it is committed on release.
   *
   * Held here rather than pushed up on every pointer move: a drag across a
   * month fires forty-odd updates and each one would re-filter the list
   * underneath. The parent hears once, on release.
   */
  const [drag, setDrag] = React.useState<{ anchor: string; over: string } | null>(null);

  /**
   * A pointerup anywhere ends the drag, including outside the grid. Without
   * this, releasing over the page leaves the calendar stuck mid-drag and
   * every subsequent hover keeps redrawing a range nobody is choosing.
   */
  React.useEffect(() => {
    if (!drag) return;
    const finish = () => {
      const range = normaliseRange(drag.anchor, drag.over);
      // A press that never moved is a tap, and a tap toggles — which is what
      // keeps "pick the same day again to clear" working, and what lets the
      // 11th and the 18th both be chosen without choosing the days between.
      onSelect?.(
        range.from === range.to
          ? toggleDate(selected, range.from)
          : addRange(selected, range),
      );
      setDrag(null);
    };
    window.addEventListener('pointerup', finish);
    window.addEventListener('pointercancel', finish);
    return () => {
      window.removeEventListener('pointerup', finish);
      window.removeEventListener('pointercancel', finish);
    };
  }, [drag, onSelect, selected]);

  /**
   * What to paint: everything already chosen, plus the span being dragged
   * right now so the drag is visible before it is committed.
   */
  const shown = React.useMemo(() => {
    const set = new Set(selected);
    if (drag) for (const d of expandRange(normaliseRange(drag.anchor, drag.over))) set.add(d);
    return set;
  }, [selected, drag]);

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
        `touch-none` on the grid only: a finger dragging across days must
        choose days rather than scroll the page. The rest of the page
        scrolls normally.
      */}
      <div ref={gridRef} role="grid" aria-label={label} className="touch-none">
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
                  // Starts a drag. A press with no movement is just a single
                  // day — the same handler covers both, because the range
                  // simply never grows.
                  onPointerDown={(e) => {
                    // Shift-click extends from the last day chosen, so a
                    // span can be picked without dragging. A keyboard has no
                    // drag gesture.
                    if (e.shiftKey && selected.length > 0) {
                      e.preventDefault();
                      const anchor = selected[selected.length - 1]!;
                      onSelect?.(addRange(selected, normaliseRange(anchor, key)));
                      return;
                    }
                    e.preventDefault();
                    setDrag({ anchor: key, over: key });
                  }}
                  onPointerEnter={() => {
                    if (drag) setDrag({ ...drag, over: key });
                  }}
                  // Keyboard users get a single day; Enter and Space fire
                  // click, which never carries a drag.
                  onClick={(e) => {
                    if (e.detail !== 0) return; // a real pointer click; the drag handled it
                    onSelect?.(toggleDate(selected, key));
                  }}
                  className={cn(
                    'relative flex h-11 w-full items-center justify-center rounded text-sm transition-colors',
                    'sm:h-10 sm:text-sm',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f8b537]',
                    inMonth ? 'text-foreground' : 'text-muted-foreground/35',
                    // Every chosen day is solid. Consecutive ones read as a
                    // span on their own; days apart read as what they are,
                    // which a tinted "between" fill would have contradicted.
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
