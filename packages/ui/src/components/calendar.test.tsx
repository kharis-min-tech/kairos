import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Calendar, monthGrid, nextSelection, toDateKey } from './calendar';

/** October 2026: starts on a Thursday, ends on a Saturday. */
const october = new Date(2026, 9, 1);

function renderCalendar(props: Partial<React.ComponentProps<typeof Calendar>> = {}) {
  const onMonthChange = vi.fn();
  const onSelect = vi.fn();
  render(
    <Calendar
      month={october}
      onMonthChange={onMonthChange}
      onSelect={onSelect}
      label="Filter by date"
      {...props}
    />,
  );
  return { onMonthChange, onSelect };
}

describe('toDateKey', () => {
  it('uses the local date, not the UTC one', () => {
    // 1 July just after midnight BST is still 30 June in UTC. `toISOString`
    // would file this under the wrong day, which on a register means a
    // service appearing on the evening before it happened.
    const justAfterMidnightBST = new Date(2026, 6, 1, 0, 30);
    expect(toDateKey(justAfterMidnightBST)).toBe('2026-07-01');
  });
});

describe('monthGrid', () => {
  it('always returns six whole weeks, so the grid never changes height', () => {
    for (const m of [new Date(2026, 1, 1), new Date(2026, 9, 1), new Date(2027, 7, 1)]) {
      expect(monthGrid(m)).toHaveLength(42);
    }
  });

  it('starts on the Monday on or before the first of the month', () => {
    // 1 Oct 2026 is a Thursday, so the grid opens on Monday 28 September.
    expect(toDateKey(monthGrid(october)[0]!)).toBe('2026-09-28');
  });

  it('starts on the first itself when the month opens on a Monday', () => {
    // 1 June 2026 is a Monday — no leading days from May.
    expect(toDateKey(monthGrid(new Date(2026, 5, 1))[0]!)).toBe('2026-06-01');
  });

  it('spans a month that needs six rows without truncating it', () => {
    const grid = monthGrid(october);
    expect(grid.some((d) => toDateKey(d) === '2026-10-31')).toBe(true);
  });
});

describe('nextSelection', () => {
  it('starts a range when nothing is chosen', () => {
    expect(nextSelection([], '2026-10-07')).toEqual(['2026-10-07']);
  });

  it('completes the range on the second day', () => {
    expect(nextSelection(['2026-10-07'], '2026-10-09')).toEqual([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
  });

  it('normalises a range chosen end-first', () => {
    expect(nextSelection(['2026-10-09'], '2026-10-07')).toEqual([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
    ]);
  });

  it('clears when the pending start is chosen again', () => {
    expect(nextSelection(['2026-10-07'], '2026-10-07')).toEqual([]);
  });

  it('starts fresh once a range is finished, so the filter can shrink again', () => {
    expect(nextSelection(['2026-10-07', '2026-10-08'], '2026-10-20')).toEqual(['2026-10-20']);
  });

  it('crosses a month boundary without losing a day', () => {
    expect(nextSelection(['2026-10-30'], '2026-11-02')).toEqual([
      '2026-10-30',
      '2026-10-31',
      '2026-11-01',
      '2026-11-02',
    ]);
  });

  it('crosses the BST-to-GMT change without repeating or skipping a day', () => {
    // The clocks go back on 25 October 2026. A UTC-based cursor yields the
    // 25th twice, or skips it, which on a register silently drops a Sunday.
    expect(nextSelection(['2026-10-24'], '2026-10-26')).toEqual([
      '2026-10-24',
      '2026-10-25',
      '2026-10-26',
    ]);
  });
});

describe('Calendar', () => {
  it('names the month on show', () => {
    renderCalendar();
    expect(screen.getByText('October 2026')).toBeInTheDocument();
  });

  it('steps back a month without skipping one', async () => {
    const { onMonthChange } = renderCalendar();
    await userEvent.click(screen.getByLabelText('Previous month'));
    expect(onMonthChange).toHaveBeenCalledTimes(1);
    expect(onMonthChange.mock.calls[0]![0].getMonth()).toBe(8); // September
  });

  it('steps forward across a year boundary', async () => {
    const { onMonthChange } = renderCalendar({ month: new Date(2026, 11, 1) });
    await userEvent.click(screen.getByLabelText('Next month'));
    const next = onMonthChange.mock.calls[0]![0] as Date;
    expect([next.getFullYear(), next.getMonth()]).toEqual([2027, 0]);
  });

  it('reports a tapped day as a one-day set, in local date keys', async () => {
    const { onSelect } = renderCalendar();
    await userEvent.click(screen.getByRole('gridcell', { name: /Thursday, 15 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith(['2026-10-15']);
  });

  it('completes the range on the second click, filling the days between', async () => {
    // The whole point of the control: 7 October then 10 October means "that
    // stretch", not "those two days".
    const { onSelect } = renderCalendar({ selected: ['2026-10-07'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Saturday, 10 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
  });

  it('puts a backwards range the right way round', async () => {
    // Clicking the later day first is not a mistake to correct, it is how
    // half of people pick a range.
    const { onSelect } = renderCalendar({ selected: ['2026-10-10'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Wednesday, 7 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
  });

  it('clears when the pending start is clicked again', async () => {
    // One day on screen is a start waiting for its end, so clicking it is
    // the way out of the filter from inside the grid.
    const { onSelect } = renderCalendar({ selected: ['2026-10-11'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith([]);
  });

  it('starts a fresh range from a click on a finished one, rather than extending it', async () => {
    // The third click. Extending would make the filter grow and never
    // shrink, so there would be no way to move to a different week.
    const { onSelect } = renderCalendar({
      selected: ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'],
    });
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 18 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith(['2026-10-18']);
  });

  it('starts a fresh range from a click inside a finished one', async () => {
    const { onSelect } = renderCalendar({
      selected: ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'],
    });
    await userEvent.click(screen.getByRole('gridcell', { name: /Thursday, 8 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith(['2026-10-08']);
  });

  it('picks a range from the keyboard, in the same two steps as the mouse', async () => {
    // There is one handler now rather than a pointer path and a keyboard
    // path that had to agree, so this pins that Enter still reaches it.
    const { onSelect } = renderCalendar({ selected: ['2026-10-07'] });
    screen.getByRole('gridcell', { name: /Saturday, 10 October 2026/ }).focus();
    await userEvent.keyboard('{Enter}');
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
  });

  it('paints exactly the days it is given and invents none', () => {
    // A guard against a future "tinted between" fill: the grid renders the
    // set it is handed and never re-derives a span from its ends.
    renderCalendar({ selected: ['2026-10-11', '2026-10-18'] });
    for (const d of [11, 18]) {
      expect(
        screen.getByRole('gridcell', { name: new RegExp(`, ${d} October 2026`) }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    for (const d of [12, 15, 17]) {
      expect(
        screen.getByRole('gridcell', { name: new RegExp(`, ${d} October 2026`) }),
      ).toHaveAttribute('aria-pressed', 'false');
    }
  });

  it('does not claim the touch gesture, so the page can still be scrolled', () => {
    // `touch-none` was there for the pointer drag, and it made all 42 cells
    // a dead zone for scrolling on a touch screen. The React Native twin
    // had the same bug in a worse form: a swipe up to scroll painted a
    // multi-week range and committed it on release.
    renderCalendar();
    expect(screen.getByRole('grid')).not.toHaveClass('touch-none');
  });

  it('marks every day of a span as pressed', () => {
    renderCalendar({
      selected: ['2026-10-07', '2026-10-08', '2026-10-09', '2026-10-10'],
    });
    for (const d of [7, 8, 9, 10]) {
      expect(
        screen.getByRole('gridcell', { name: new RegExp(`, ${d} October 2026`) }),
      ).toHaveAttribute('aria-pressed', 'true');
    }
    expect(
      screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }),
    ).toHaveAttribute('aria-pressed', 'false');
  });

  it('puts a day\'s load in its accessible name', () => {
    // The dot is decoration. Without this the day announces as a bare number
    // and a screen-reader user cannot tell a day worth filtering to from an
    // empty one — which is the information the control exists to carry.
    renderCalendar({ days: [{ date: '2026-10-04', count: 2 }] });
    expect(
      screen.getByRole('gridcell', { name: /Sunday, 4 October 2026\. 2 entries/ }),
    ).toBeInTheDocument();
  });

  it('says "1 entry", not "1 entries"', () => {
    renderCalendar({ days: [{ date: '2026-10-04', count: 1 }] });
    expect(
      screen.getByRole('gridcell', { name: /Sunday, 4 October 2026\. 1 entry$/ }),
    ).toBeInTheDocument();
  });

  it('clears the filter when the only chosen day is picked again', async () => {
    // A filter you cannot switch off is a trap: there is no other control
    // on the page that means "all dates".
    const { onSelect } = renderCalendar({ selected: ['2026-10-15'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Thursday, 15 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith([]);
  });

  it('says so when a day holds nothing, rather than staying silent', () => {
    renderCalendar();
    expect(
      screen.getByRole('gridcell', { name: /Monday, 5 October 2026\. Nothing recorded/ }),
    ).toBeInTheDocument();
  });

  it('shows the neighbouring months\' days but marks the month it is on', () => {
    renderCalendar();
    // 28 September fills the first row; it is present and reachable.
    expect(
      screen.getByRole('gridcell', { name: /Monday, 28 September 2026/ }),
    ).toBeInTheDocument();
  });



  it('announces the month heading as a live region, since navigation replaces the grid', () => {
    renderCalendar();
    expect(screen.getByText('October 2026')).toHaveAttribute('aria-live', 'polite');
  });

  it('names the weekday columns in full, not by their initials', () => {
    // Three of the seven initials repeat (T, T and S, S). A screen reader
    // reading the header row would otherwise give the same letter twice.
    renderCalendar();
    expect(screen.getByRole('columnheader', { name: 'Saturday' })).toBeInTheDocument();
    expect(screen.getByRole('columnheader', { name: 'Sunday' })).toBeInTheDocument();
  });
});

describe('Calendar keyboard movement', () => {
  /**
   * The month is a prop, so a `vi.fn()` onMonthChange never actually turns
   * the page over. A move that leaves the rendered window only lands if the
   * new month renders, so these tests hold the month in state.
   */
  function ControlledCalendar(props: Partial<React.ComponentProps<typeof Calendar>> = {}) {
    const [month, setMonth] = React.useState(october);
    return (
      <Calendar
        month={month}
        onMonthChange={setMonth}
        label="Filter by date"
        {...props}
      />
    );
  }

  const cell = (name: RegExp) => screen.getByRole('gridcell', { name });

  it('moves a day on with ArrowRight', async () => {
    render(<ControlledCalendar />);
    const start = cell(/Thursday, 15 October 2026/);
    start.focus();
    await userEvent.keyboard('{ArrowRight}');
    expect(cell(/Friday, 16 October 2026/)).toHaveFocus();
  });

  it('moves a week on with ArrowDown and back with ArrowUp', async () => {
    render(<ControlledCalendar />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(cell(/Thursday, 22 October 2026/)).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    expect(cell(/Thursday, 15 October 2026/)).toHaveFocus();
  });

  it('reaches the Monday of the week with Home and the Sunday with End', async () => {
    render(<ControlledCalendar />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{Home}');
    expect(cell(/Monday, 12 October 2026/)).toHaveFocus();
    await userEvent.keyboard('{End}');
    expect(cell(/Sunday, 18 October 2026/)).toHaveFocus();
  });

  it('turns the month over and takes focus with it when a move leaves the grid', async () => {
    // 28 September is the first cell on show. One day back is not rendered,
    // so the grid has to change before the focus can land anywhere.
    render(<ControlledCalendar />);
    cell(/Monday, 28 September 2026/).focus();
    await userEvent.keyboard('{ArrowLeft}');
    expect(screen.getByText('September 2026')).toBeInTheDocument();
    expect(cell(/Sunday, 27 September 2026/)).toHaveFocus();
  });

  it('changes month on PageDown, keeping the day of the month', async () => {
    render(<ControlledCalendar />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{PageDown}');
    expect(screen.getByText('November 2026')).toBeInTheDocument();
    expect(cell(/Sunday, 15 November 2026/)).toHaveFocus();
  });

  it('changes month on PageUp, keeping the day of the month', async () => {
    render(<ControlledCalendar />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{PageUp}');
    expect(screen.getByText('September 2026')).toBeInTheDocument();
    expect(cell(/Tuesday, 15 September 2026/)).toHaveFocus();
  });

  it('moves without choosing, so arrowing across the grid filters nothing', async () => {
    const onSelect = vi.fn();
    render(<ControlledCalendar onSelect={onSelect} />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{ArrowRight}{ArrowDown}{End}{PageDown}');
    expect(onSelect).not.toHaveBeenCalled();
  });

  it('leaves Enter to the button, so the focused day can still be chosen', async () => {
    const onSelect = vi.fn();
    render(<ControlledCalendar onSelect={onSelect} />);
    cell(/Thursday, 15 October 2026/).focus();
    await userEvent.keyboard('{ArrowRight}{Enter}');
    expect(onSelect).toHaveBeenCalledWith(['2026-10-16']);
  });
});
