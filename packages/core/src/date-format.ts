export const UK_DATE_LOCALE = 'en-GB';

export type DateInput = string | number | Date | null | undefined;

/**
 * The one place that decides what a date string means.
 *
 * A bare `YYYY-MM-DD` is read as a LOCAL date, not UTC. `new Date('2024-03-09')`
 * is midnight UTC, which in a UTC-behind timezone prints as the 8th, so a date
 * of birth or a class completion date typed in the UK would silently slip a
 * day. Anything with a time in it is left to the platform.
 *
 * Exported because the API needs it too: the onboarding backfill takes a bare
 * `YYYY-MM-DD` off the wire and must read it the same way the formatters do.
 * Writing a second parser beside this one is how the off-by-a-day comes back.
 */
export function parseDateInput(value: DateInput): Date | null {
  if (value === null || value === undefined || value === '') return null;

  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)) {
    const [year, month, day] = value.split('-').map(Number) as [number, number, number];
    return new Date(year, month - 1, day);
  }

  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/**
 * Any date, in UK order, with the options you pass.
 *
 * **The spelled-out form is deliberate where it is used.** Decided 12/12/2026:
 * dd/mm/yyyy is the default and what `formatShortDate` gives, but "21 May
 * 2026" reads better in some places and stays. Meeting and rollcall screens
 * also carry a weekday, which numeric format would drop. A future sweep should
 * not flatten these: the bug was ever passing `undefined` as the locale, not
 * the choice of style.
 */
export function formatDate(
  value: DateInput,
  options: Intl.DateTimeFormatOptions,
  fallback = '—',
): string {
  const date = parseDateInput(value);
  if (!date) return fallback;
  return new Intl.DateTimeFormat(UK_DATE_LOCALE, options).format(date);
}

export function formatShortDate(value: DateInput, fallback = '—'): string {
  return formatDate(
    value,
    { day: '2-digit', month: '2-digit', year: 'numeric' },
    fallback,
  );
}

export function formatShortDateTime(value: DateInput, fallback = '—'): string {
  return formatDate(
    value,
    {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    },
    fallback,
  );
}

/**
 * 24-hour time, zero-padded: `09:05`, `14:30`.
 *
 * en-GB already gives a 24-hour clock, so `hour12: false` is belt and braces.
 * It is stated because the guarantee is the point of the helper: the callers
 * replaced by this were passing `undefined` as the locale, which meant a
 * device set to a US locale rendered "2:30 PM" from a component whose own
 * documentation promised 24-hour.
 */
export function formatShortTime(value: DateInput, fallback = '\u2014'): string {
  return formatDate(
    value,
    { hour: '2-digit', minute: '2-digit', hour12: false },
    fallback,
  );
}
