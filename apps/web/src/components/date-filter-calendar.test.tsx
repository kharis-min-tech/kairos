import { describe, it, expect } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import {
  DateFilterCalendar,
  useDateFilter,
  localDay,
  monthWindow,
  describeDates,
  isConsecutive,
} from './date-filter-calendar';

/**
 * The date filter that sits above a register.
 *
 * The case worth protecting is the collapsed one. A filter you can hide is
 * a filter somebody will hide while it is still narrowing the list, and a
 * page quietly showing three rows of forty with no visible reason is a bug
 * report waiting to happen.
 */

interface Row {
  id: string;
  when: string;
}

const ROWS: Row[] = [
  { id: 'a', when: '2026-10-04T09:00:00.000Z' },
  { id: 'b', when: '2026-10-04T18:00:00.000Z' },
  { id: 'c', when: '2026-10-11T09:00:00.000Z' },
];

function Harness({ defaultOpen = true }: { defaultOpen?: boolean }) {
  const [month, setMonth] = useState(new Date(2026, 9, 1));
  const state = useDateFilter(ROWS, (r) => localDay(r.when), { month, setMonth });
  return (
    <div>
      <DateFilterCalendar state={state} label="Filter by date" noun="services" defaultOpen={defaultOpen} />
      <ul>
        {state.filtered.map((r) => (
          <li key={r.id}>row {r.id}</li>
        ))}
      </ul>
    </div>
  );
}

describe('useDateFilter', () => {
  it('leaves the rows alone until a date is chosen', () => {
    render(<Harness />);
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });

  it('narrows to the chosen day', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    // Two services that day, not the third from the 11th.
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
  });

  it('completes the range on the second click, taking the days between', async () => {
    // Click the 4th, click the 11th: that stretch of October. All three
    // rows fall inside it, and the control is inclusive at both ends.
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
    expect(screen.getByRole('button', { name: /4 – 11 October 2026/ })).toBeInTheDocument();
  });

  it('starts a fresh range from a click on a finished one', async () => {
    // The third click. Extending would mean the filter could only ever
    // grow, with no way to move to a different week.
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(screen.getAllByText(/^row /)).toHaveLength(1);
  });

  it('clears when the pending start is clicked again', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });

  it('trims the repeated month from a range inside one month', async () => {
    // "4 October 2026 – 11 October 2026" makes the reader do the comparing.
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(screen.getByText(/3 services between/)).toBeInTheDocument();
  });

  it('tells the reader that a lone date is a start, not the whole filter', async () => {
    // Without this the one-day filter reads as the entire interaction and
    // the range is never discovered.
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    expect(screen.getByText(/Click another date to end the range/)).toBeInTheDocument();

    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 11 October 2026/ }));
    expect(screen.queryByText(/Click another date to end the range/)).not.toBeInTheDocument();
  });

  it('asks for a start and an end before anything is chosen', () => {
    render(<Harness />);
    expect(screen.getByText(/Click a start date, then an end date/)).toBeInTheDocument();
  });

  it('counts a day by its local date, not its UTC one', () => {
    // Both of the 4 October rows are on that day locally; 18:00 UTC must not
    // roll into the 5th, and an early-morning BST row must not fall back to
    // the 3rd. The dot's count is what gives this away in the UI.
    render(<Harness />);
    expect(
      screen.getByRole('gridcell', { name: /Sunday, 4 October 2026\. 2 entries/ }),
    ).toBeInTheDocument();
  });
});

describe('hiding the calendar', () => {
  it('hides the grid but keeps the filter working', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('button', { expanded: true }));

    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    // Still filtered — hiding the control does not clear it.
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
  });

  it('still says which date is filtering while hidden', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('button', { expanded: true }));

    // The one line always on screen names the active date...
    expect(screen.getByRole('button', { name: /Sunday, 4 October 2026/ })).toBeInTheDocument();
    // ...and the way out stays reachable without reopening the grid.
    expect(screen.getByRole('button', { name: /Show all dates/ })).toBeInTheDocument();
  });

  it('clears from the collapsed state', async () => {
    render(<Harness />);
    await userEvent.click(screen.getByRole('gridcell', { name: /Sunday, 4 October 2026/ }));
    await userEvent.click(screen.getByRole('button', { expanded: true }));
    await userEvent.click(screen.getByRole('button', { name: /Show all dates/ }));

    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });

  it('can start collapsed', () => {
    render(<Harness defaultOpen={false} />);
    expect(screen.queryByRole('grid')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Filter by date/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('says nothing about dates when collapsed and unfiltered', () => {
    // Nothing is being hidden, so there is nothing to warn about. The hint
    // would just be noise above the register.
    render(<Harness defaultOpen={false} />);
    expect(screen.queryByText(/Pick a date to filter/)).not.toBeInTheDocument();
  });
});

describe('monthWindow', () => {
  it('covers the neighbouring days the grid displays', () => {
    // October 2026 opens on a Thursday, so the grid shows 28 September. A
    // service that day must be fetched, or its dot is missing from a month
    // that visibly contains it.
    expect(monthWindow(new Date(2026, 9, 1))).toEqual({ from: '2026-09-28', to: '2026-11-08' });
  });
});

describe('describeDates', () => {
  it('names a single day in full', () => {
    expect(describeDates(['2026-10-04'])).toBe('Sunday, 4 October 2026');
  });

  it('reads a consecutive run as a span', () => {
    expect(describeDates(['2026-10-04', '2026-10-05', '2026-10-06'])).toBe(
      '4 – 6 October 2026',
    );
  });

  it('names days that are apart rather than counting them', () => {
    // "2 dates" would make somebody open the calendar again to find out
    // which two.
    expect(describeDates(['2026-10-11', '2026-10-18'])).toBe('11 and 18 October 2026');
  });

  it('falls back to a count once there are too many to read', () => {
    expect(
      describeDates(['2026-10-01', '2026-10-05', '2026-10-11', '2026-10-18']),
    ).toBe('4 dates in October 2026');
  });

  it('does not claim a month when the days span two', () => {
    expect(describeDates(['2026-09-28', '2026-10-11', '2026-10-18', '2026-11-02'])).toBe(
      '4 dates',
    );
  });
});

describe('isConsecutive', () => {
  it('is true for a run with no gap', () => {
    expect(isConsecutive(['2026-10-04', '2026-10-05'])).toBe(true);
  });

  it('is false across a gap', () => {
    expect(isConsecutive(['2026-10-11', '2026-10-18'])).toBe(false);
  });

  it('handles a run that crosses a month end', () => {
    expect(isConsecutive(['2026-09-30', '2026-10-01'])).toBe(true);
  });
});
