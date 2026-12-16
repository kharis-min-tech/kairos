import { describe, it, expect } from 'vitest';
import { assignFollowupSchema } from './schemas';

const base = {
  contextKind: 'fellowship' as const,
  fellowshipId: '440e8400-0000-0000-0000-000000000004',
  memberId: '880e8400-0000-0000-0000-000000000011',
  assignedToId: '880e8400-0000-0000-0000-000000000022',
};

/**
 * The end date on an assignment, added 15/12/2026 for the mass campaigns.
 *
 * Only the expiry is covered here. The rest of this schema is exercised through
 * `assignments-service.test.ts`, which is where the context rules live.
 */
describe('assignFollowupSchema: the end date', () => {
  it('accepts an ISO string from a client', () => {
    const parsed = assignFollowupSchema.parse({
      ...base,
      expiresAt: '2027-01-05T09:00:00.000Z',
    });

    // Coerced, because JSON has no date type and the column does.
    expect(parsed.expiresAt).toBeInstanceOf(Date);
    expect(parsed.expiresAt!.toISOString()).toBe('2027-01-05T09:00:00.000Z');
  });

  it('accepts no date at all, which is the common case', () => {
    const parsed = assignFollowupSchema.parse(base);

    // Every assignment the Follow-Up Team makes week to week has no expiry and
    // runs until somebody ends it.
    expect(parsed.expiresAt).toBeUndefined();
  });

  it('refuses a date already in the past', () => {
    const result = assignFollowupSchema.safeParse({
      ...base,
      expiresAt: '2020-01-01T00:00:00.000Z',
    });

    // The table's CHECK permits a past expiry, because that is exactly the
    // state the nightly sweep clears. Creating one is different: the row would
    // grant nothing from the moment it was written, and read on the queue as
    // live cover until the sweep ran.
    expect(result.success).toBe(false);
    expect(result.error!.issues[0]!.message).toMatch(/in the future/);
  });

  it('refuses something that is not a date', () => {
    expect(assignFollowupSchema.safeParse({ ...base, expiresAt: 'next tuesday' }).success).toBe(
      false,
    );
  });

  it('accepts an explicit null, which a client sends to mean no end date', () => {
    const parsed = assignFollowupSchema.parse({ ...base, expiresAt: null });

    expect(parsed.expiresAt).toBeNull();
  });
});
