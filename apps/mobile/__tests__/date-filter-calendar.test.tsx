import { fireEvent, render, screen } from '@testing-library/react-native';
import { useState } from 'react';
import { Text, View } from 'react-native';
import { monthGrid, normaliseRange, toDateKey } from '@kairos/ui-native';
import {
  DateFilterCalendar,
  useDateFilter,
  localDay,
  formatRange,
  describeDates,
  isConsecutive,
} from '../components/date-filter-calendar';

/**
 * The date filter above a register, on mobile.
 *
 * The web app has the same control and the same tests; the two are meant to
 * behave identically, and the cheapest way to keep them that way is to ask
 * them the same questions.
 *
 * NOT covered here: the drag gesture itself. It is a PanResponder reading
 * touch coordinates off a laid-out grid, and jest renders with no layout —
 * `onLayout` never fires, so the grid has no width and the touch-to-cell
 * maths has nothing to divide by. That path needs a simulator or a device.
 * What IS covered is everything the gesture ends up calling: the range
 * maths, the highlight, the filtering and the clear.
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
  const state = useDateFilter(ROWS, (r) => localDay(r.when));
  // The month is uncontrolled here, so park it on the one the rows are in.
  const [, force] = useState(0);
  if (state.month.getMonth() !== 9 || state.month.getFullYear() !== 2026) {
    state.setMonth(new Date(2026, 9, 1));
    queueMicrotask(() => force((n) => n + 1));
  }

  return (
    <View>
      <DateFilterCalendar
        state={state}
        label="Filter services by date"
        noun="services"
        defaultOpen={defaultOpen}
      />
      {state.filtered.map((r) => (
        <Text key={r.id}>row {r.id}</Text>
      ))}
    </View>
  );
}

describe('the range maths the gesture relies on', () => {
  it('puts a backwards drag the right way round', () => {
    expect(normaliseRange('2026-10-10', '2026-10-07')).toEqual({
      from: '2026-10-07',
      to: '2026-10-10',
    });
  });

  it('leaves a forwards drag alone', () => {
    expect(normaliseRange('2026-10-07', '2026-10-10')).toEqual({
      from: '2026-10-07',
      to: '2026-10-10',
    });
  });

  it('always lays out six whole weeks, so the grid never changes height', () => {
    for (const m of [new Date(2026, 1, 1), new Date(2026, 9, 1), new Date(2027, 7, 1)]) {
      expect(monthGrid(m)).toHaveLength(42);
    }
  });

  it('opens the grid on the Monday on or before the first', () => {
    // 1 Oct 2026 is a Thursday, so the grid opens on Monday 28 September.
    expect(toDateKey(monthGrid(new Date(2026, 9, 1))[0]!)).toBe('2026-09-28');
  });
});

describe('localDay', () => {
  it('reads an instant as its local day, not its UTC one', () => {
    // 1 July just after midnight BST is still 30 June in UTC. Filing it
    // under the wrong day puts a service on the evening before it happened.
    expect(localDay(new Date(2026, 6, 1, 0, 30))).toBe('2026-07-01');
  });

  it('leaves a plain date string alone rather than re-parsing it', () => {
    // `new Date('2026-10-04')` is UTC midnight; west of Greenwich that is
    // the 3rd. A `YYYY-MM-DD` is already a local day.
    expect(localDay('2026-10-04')).toBe('2026-10-04');
  });
});

describe('formatRange', () => {
  it('gives a single day in full', () => {
    expect(formatRange({ from: '2026-10-04', to: '2026-10-04' })).toBe('Sunday, 4 October 2026');
  });

  it('trims the month when both ends share it', () => {
    // "4 October 2026 – 11 October 2026" makes the reader do the comparing.
    expect(formatRange({ from: '2026-10-04', to: '2026-10-11' })).toBe('4 – 11 October 2026');
  });

  it('keeps both months when the span crosses one', () => {
    expect(formatRange({ from: '2026-09-28', to: '2026-10-04' })).toBe(
      '28 September – 4 October 2026',
    );
  });

  it('keeps both years when the span crosses one', () => {
    expect(formatRange({ from: '2026-12-28', to: '2027-01-03' })).toBe(
      '28 December 2026 – 3 January 2027',
    );
  });
});

describe('the control on screen', () => {
  it('leaves the rows alone until a date is chosen', () => {
    render(<Harness />);
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });

  it('narrows to a tapped day, and says how many are on it', () => {
    render(<Harness />);
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
    expect(screen.getByText(/2 services on Sunday, 4 October 2026/)).toBeTruthy();
  });

  it('narrows to two days chosen apart, and nothing between them', () => {
    // The 11th and the 18th, not the 11th through the 18th.
    render(<Harness />);
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    fireEvent.press(screen.getByLabelText(/^Sunday, 11 October 2026/));
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
    expect(screen.getByText(/across 4 and 11 October 2026/)).toBeTruthy();

    // Drop the 4th; only the 11th's row survives.
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    expect(screen.getAllByText(/^row /)).toHaveLength(1);
  });

  it('clears when the chosen day is tapped again', () => {
    render(<Harness />);
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });

  it('counts a day by its local date in the day label', () => {
    // Both 4 October rows belong to that day locally; 18:00 UTC must not
    // roll into the 5th.
    render(<Harness />);
    expect(screen.getByLabelText(/^Sunday, 4 October 2026\. 2 entries/)).toBeTruthy();
  });

  it('says a day holds nothing rather than staying silent', () => {
    render(<Harness />);
    expect(screen.getByLabelText(/^Monday, 5 October 2026\. Nothing recorded/)).toBeTruthy();
  });

  it('starts collapsed by default, since the grid costs six rows of height', () => {
    render(<Harness defaultOpen={false} />);
    expect(screen.queryByLabelText(/^Sunday, 4 October 2026/)).toBeNull();
  });

  it('still names the filtering date once collapsed', () => {
    // Hiding the grid must not hide the fact that the list is narrowed.
    render(<Harness />);
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    fireEvent.press(screen.getByLabelText(/^Date filter,|^Filter by date$/));

    expect(screen.queryByLabelText(/^Monday, 5 October 2026/)).toBeNull();
    expect(screen.getAllByText(/^row /)).toHaveLength(2);
    expect(screen.getByText(/Show all dates/)).toBeTruthy();
  });

  it('clears from the collapsed state', () => {
    render(<Harness />);
    fireEvent.press(screen.getByLabelText(/^Sunday, 4 October 2026/));
    fireEvent.press(screen.getByLabelText(/^Date filter,|^Filter by date$/));
    fireEvent.press(screen.getByText(/Show all dates/));
    expect(screen.getAllByText(/^row /)).toHaveLength(3);
  });
});

describe('describeDates', () => {
  it('names a single day in full', () => {
    expect(describeDates(['2026-10-04'])).toBe('Sunday, 4 October 2026');
  });

  it('reads a consecutive run as a span', () => {
    expect(describeDates(['2026-10-04', '2026-10-05', '2026-10-06'])).toBe('4 – 6 October 2026');
  });

  it('names days that are apart rather than counting them', () => {
    expect(describeDates(['2026-10-11', '2026-10-18'])).toBe('11 and 18 October 2026');
  });

  it('falls back to a count once there are too many to read', () => {
    expect(describeDates(['2026-10-01', '2026-10-05', '2026-10-11', '2026-10-18'])).toBe(
      '4 dates in October 2026',
    );
  });

  it('matches the web wording exactly, because the two are the same control', () => {
    // If these ever diverge, one platform is telling a different story
    // about the same filter.
    expect(describeDates(['2026-09-28', '2026-10-11', '2026-10-18', '2026-11-02'])).toBe('4 dates');
  });
});

describe('isConsecutive', () => {
  it('is false across a gap', () => {
    expect(isConsecutive(['2026-10-11', '2026-10-18'])).toBe(false);
  });

  it('handles a run that crosses a month end', () => {
    expect(isConsecutive(['2026-09-30', '2026-10-01'])).toBe(true);
  });
});
