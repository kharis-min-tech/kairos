import { describe, it, expect } from 'vitest';
import { booleanFlag } from './query-flags';

describe('booleanFlag', () => {
  /**
   * The whole reason this exists. `z.coerce.boolean()` parsed 'false' as
   * `true`, so a caller asking a list endpoint to exclude something got it
   * included, with a 200 and no way to tell from the response.
   */
  it('reads the word false as false', () => {
    expect(booleanFlag.parse('false')).toBe(false);
    expect(booleanFlag.parse('0')).toBe(false);
  });

  it('reads the word true as true', () => {
    expect(booleanFlag.parse('true')).toBe(true);
    expect(booleanFlag.parse('1')).toBe(true);
  });

  it('takes a real boolean, for a service called directly', () => {
    expect(booleanFlag.parse(true)).toBe(true);
    expect(booleanFlag.parse(false)).toBe(false);
  });

  /**
   * Rejected rather than coerced. A mistyped flag that silently reads `true`
   * is the failure this helper replaces, so it must not reappear as
   * tolerance for a different spelling.
   */
  it('refuses anything else instead of guessing', () => {
    for (const bad of ['yes', 'no', 'TRUE', '', 'on', 2]) {
      expect(() => booleanFlag.parse(bad)).toThrow();
    }
  });
});

/**
 * Every boolean query flag in the API, written down.
 *
 * The helper above can be right and the bug still live if one schema was
 * missed, and a missed one is invisible: it answers 200 with the wrong rows.
 * This table is also the list, so adding a tenth flag without routing it
 * through `booleanFlag` shows up here as a missing row rather than as a
 * support question six months later.
 */
describe('every boolean query flag honours false', () => {
  const A_UUID = '11111111-1111-4111-8111-111111111111';

  const cases: Array<
    [string, string, () => Promise<{ parse: (v: unknown) => unknown }>, Record<string, unknown>?]
  > = [
    // Carries the schema's required fields, so a failure here is about the
    // flag and not about a missing branch id.
    ['attendance heatmap', 'engagedOnly', async () =>
      (await import('../attendance/schemas')).heatmapQuerySchema, { branchId: A_UUID }],
    ['uniform outfits', 'includeInactive', async () =>
      (await import('../departments/schemas')).listOutfitsQuerySchema],
    ['new-believer enrollments', 'stale', async () =>
      (await import('../new-believers/schemas')).listEnrollmentsQuerySchema],
    ['new-believer sessions', 'upcoming', async () =>
      (await import('../new-believers/schemas')).listSessionsQuerySchema],
    ['branch leadership', 'includeHistory', async () =>
      (await import('../branches/schemas')).getLeadershipQuerySchema],
    ['outreach programmes', 'isCompleted', async () =>
      (await import('../outreach/schemas')).listProgramsQuerySchema],
    ['souls', 'overdueOnly', async () =>
      (await import('../outreach/schemas')).listSoulsQuerySchema],
    ['membership cohorts', 'enrolmentOpen', async () =>
      (await import('../membership/schemas')).listCohortsQuerySchema],
    ['membership cohorts', 'includeInactive', async () =>
      (await import('../membership/schemas')).listCohortsQuerySchema],
  ];

  for (const [label, field, load, required] of cases) {
    it(`${label}: ${field}=false is false`, async () => {
      const schema = await load();
      const parsed = schema.parse({ ...(required ?? {}), [field]: 'false' }) as Record<
        string,
        unknown
      >;
      expect(parsed[field]).toBe(false);
    });
  }
});
