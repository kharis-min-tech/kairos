import { useEffect, useState } from 'react';

/**
 * The value, held back until it has stopped changing for `delay` ms.
 *
 * Use it on anything that turns keystrokes into requests. Every screen that
 * searches the server needs this, and seven mobile screens each grew their
 * own byte-identical copy before it had a home; the web app extracted the
 * same hook long ago. New search boxes import this one.
 *
 * Returns the value immediately on first render, so a screen with a seeded
 * search term fetches at once rather than idling for `delay`.
 */
export function useDebounced<T>(value: T, delay: number): T {
  const [settled, setSettled] = useState(value);

  useEffect(() => {
    const t = setTimeout(() => setSettled(value), delay);
    return () => clearTimeout(t);
  }, [value, delay]);

  return settled;
}
