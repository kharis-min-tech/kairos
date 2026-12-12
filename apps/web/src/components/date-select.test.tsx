import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { DateSelect } from './date-select';

describe('DateSelect', () => {
  it('shows selected dates in UK day/month/year order', () => {
    render(<DateSelect value="2026-05-21" onChange={() => {}} />);

    expect(screen.getByRole('button', { name: /21\/05\/2026/i })).toBeInTheDocument();
  });

  /**
   * Monday first. This is pinned because nothing pinned it before, and the
   * consequence was that the two date surfaces in this app silently
   * disagreed: the filter calendars build their grid from a `mondayIndex`
   * while this one started on Sunday. Both rendered fine, both looked
   * deliberate, and no test could tell them apart.
   *
   * `weekStartsOn` and the WEEKDAYS array have to move together. If only one
   * changes, every column heading is off by a day and the grid still renders,
   * which is the failure this case exists to catch.
   */
  it('starts the week on Monday, with headings that match the columns', async () => {
    render(<DateSelect value="2026-05-21" onChange={() => {}} />);
    await userEvent.click(screen.getByRole('button', { name: /21\/05\/2026/i }));

    const headings = screen.getAllByText(/^(Mo|Tu|We|Th|Fr|Sa|Su)$/);
    expect(headings.map((h) => h.textContent)).toEqual([
      'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su',
    ]);

    // 1 May 2026 is a Friday, so a Monday-first grid opens 27, 28, 29, 30 with
    // April's tail before reaching the 1st. Sunday-first would open on 26.
    //
    // Asserted on the grid's first ROW rather than on the presence of a '27',
    // because 27 April and 27 May both render as "27" and a presence check
    // passes either way. The order of the opening row is the only thing that
    // distinguishes the two layouts.
    const dayCells = screen
      .getAllByRole('button')
      .map((b) => b.textContent?.trim() ?? '')
      .filter((t) => /^\d{1,2}$/.test(t));

    expect(dayCells.slice(0, 7)).toEqual(['27', '28', '29', '30', '1', '2', '3']);
  });
});
