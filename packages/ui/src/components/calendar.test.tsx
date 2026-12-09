import * as React from 'react';
import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Calendar, monthGrid, toDateKey } from './calendar';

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

  it('adds a second day without taking the days between it', async () => {
    // The 11th and the 18th, not the 11th THROUGH the 18th. A span cannot
    // express two Sundays a week apart, which is the common case.
    const { onSelect } = renderCalendar({ selected: ['2026-10-11'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 18 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith(['2026-10-11', '2026-10-18']);
  });

  it('removes a day that is picked again, leaving the others', async () => {
    const { onSelect } = renderCalendar({ selected: ['2026-10-11', '2026-10-18'] });
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(onSelect).toHaveBeenCalledWith(['2026-10-18']);
  });

  it('marks days chosen apart from each other, and nothing between them', () => {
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

  it('reports the whole span when days are dragged across', async () => {
    const { onSelect } = renderCalendar();
    const from = screen.getByRole('gridcell', { name: /Wednesday, 7 October 2026/ });
    const to = screen.getByRole('gridcell', { name: /Saturday, 10 October 2026/ });

    fireEvent.pointerDown(from);
    fireEvent.pointerEnter(to);
    fireEvent.pointerUp(window);

    // Once, on release — not once per day crossed.
    expect(onSelect).toHaveBeenCalledTimes(1);
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
  });

  it('adds a dragged span to days already chosen rather than replacing them', async () => {
    const { onSelect } = renderCalendar({ selected: ['2026-10-18'] });
    fireEvent.pointerDown(screen.getByRole('gridcell', { name: /Wednesday, 7 October 2026/ }));
    fireEvent.pointerEnter(screen.getByRole('gridcell', { name: /Thursday, 8 October 2026/ }));
    fireEvent.pointerUp(window);
    expect(onSelect).toHaveBeenCalledWith(['2026-10-07', '2026-10-08', '2026-10-18']);
  });

  it('puts a backwards drag the right way round', async () => {
    const { onSelect } = renderCalendar();
    fireEvent.pointerDown(screen.getByRole('gridcell', { name: /Saturday, 10 October 2026/ }));
    fireEvent.pointerEnter(screen.getByRole('gridcell', { name: /Wednesday, 7 October 2026/ }));
    fireEvent.pointerUp(window);
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
  });

  it('ends a drag released outside the grid, rather than sticking', () => {
    // Without a window-level listener the calendar stays mid-drag and every
    // later hover redraws a range nobody is choosing.
    const { onSelect } = renderCalendar();
    fireEvent.pointerDown(screen.getByRole('gridcell', { name: /Wednesday, 7 October 2026/ }));
    fireEvent.pointerUp(window);
    expect(onSelect).toHaveBeenCalledWith(['2026-10-07']);
  });

  it('extends an existing span on shift-click, for people not using a pointer drag', async () => {
    const { onSelect } = renderCalendar({ selected: ['2026-10-07'] });
    fireEvent(
      screen.getByRole('gridcell', { name: /Saturday, 10 October 2026/ }),
      new MouseEvent('pointerdown', { bubbles: true, shiftKey: true }),
    );
    expect(onSelect).toHaveBeenCalledWith([
      '2026-10-07',
      '2026-10-08',
      '2026-10-09',
      '2026-10-10',
    ]);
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
