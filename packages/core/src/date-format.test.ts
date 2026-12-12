import { describe, expect, it } from 'vitest';
import {
  formatDate,
  formatShortDate,
  formatShortDateTime,
  formatShortTime,
} from './date-format';

describe('date-format', () => {
  it('formats short dates in UK day/month/year order', () => {
    expect(formatShortDate('2026-05-21')).toBe('21/05/2026');
  });

  it('formats short datetimes in UK day/month/year order', () => {
    expect(formatShortDateTime('2026-05-21T14:30:00.000Z')).toMatch(/^21\/05\/2026, 1[45]:30$/);
  });

  it('formats month-name dates with UK ordering', () => {
    expect(formatDate('2026-05-21', { month: 'short', day: 'numeric' })).toBe('21 May');
  });

  /**
   * The reason this helper exists rather than callers passing their own
   * options. `TimePicker`'s own documentation says it shows 24-hour time, and
   * it did not: it called `toLocaleTimeString(undefined, ...)`, so a device
   * set to a US locale rendered "2:30 PM" under a component that promised
   * otherwise. en-GB gives 24-hour on its own, and `hour12: false` is stated
   * anyway so the guarantee survives someone changing the locale constant.
   */
  it('formats times in 24-hour clock', () => {
    expect(formatShortTime('2026-05-21T14:30:00.000Z')).toMatch(/^1[45]:30$/);
  });

  it('never renders an am/pm marker, whatever the hour', () => {
    for (const hour of ['00', '09', '13', '23']) {
      expect(formatShortTime(`2026-05-21T${hour}:05:00`)).not.toMatch(/[ap]\.?m/i);
    }
  });

  it('pads a single-digit hour, so times line up in a column', () => {
    expect(formatShortTime('2026-05-21T09:05:00')).toBe('09:05');
  });

  it('falls back rather than printing Invalid Date', () => {
    expect(formatShortTime(null)).toBe('\u2014');
    expect(formatShortTime('not a date', 'TBC')).toBe('TBC');
  });
});
