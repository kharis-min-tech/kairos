import { z } from 'zod';

/**
 * A boolean query parameter that honours the word "false".
 *
 * `z.coerce.boolean()` does not. It applies JavaScript truthiness to the raw
 * string, and `Boolean('false')` is `true`, so every one of these parameters
 * accepted `?flag=false` and read it as `flag=true`. Nine query schemas were
 * written that way and the bug is invisible from the call site: the request
 * is well-formed, the response is a 200, and the rows are simply the wrong
 * ones. `GET /api/outreach/programs?isCompleted=false` returned the completed
 * programmes, which is how the outreach list came to filter its two tabs on
 * the client instead.
 *
 * Takes a real boolean too, so a service calling a schema-typed function
 * directly in a test does not have to spell the flag as a string.
 *
 * Anything that is not one of the four accepted spellings is rejected rather
 * than coerced. A typo in a flag should be a 400, not a silent `true`.
 */
export const booleanFlag = z.union([
  z.boolean(),
  z.enum(['true', 'false', '1', '0']).transform((v) => v === 'true' || v === '1'),
]);
