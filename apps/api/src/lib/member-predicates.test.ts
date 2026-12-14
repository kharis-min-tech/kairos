import { describe, it, expect } from 'vitest';
import { isRealMember, isPastoralMember } from './member-predicates';

/**
 * These assert on the COLUMN the predicate binds, which is the whole point of
 * the file: `isRealMember` is the single definition of "confirmed Member" and
 * it moved from the timestamp to the flag in migration 0073. A member whose
 * class date was never recorded is still a Member, and the timestamp cannot
 * say so.
 *
 * Drizzle's condition objects are inspected rather than compiled, because the
 * test suite's db is a double and never builds real SQL. `queryChunks` holds
 * the column object, so the column's `name` is the artefact to assert on.
 */
function boundColumns(sql: unknown): string[] {
  const chunks = (sql as { queryChunks?: unknown[] })?.queryChunks ?? [];
  const names: string[] = [];
  for (const chunk of chunks) {
    const c = chunk as { name?: string };
    if (c && typeof c.name === 'string') names.push(c.name);
  }
  return names;
}

describe('isRealMember', () => {
  it('keys off the completion flag, not the completion date', () => {
    expect(boundColumns(isRealMember())).toContain('membership_class_completed');
  });

  it('does not read the timestamp, so a Member with no recorded date still counts', () => {
    // The regression this pins: reverting to `isNotNull(membershipClassCompletedAt)`
    // drops every backfilled Member whose date nobody remembered off the
    // directory roll and the growth chart, silently and in the undercounting
    // direction.
    expect(boundColumns(isRealMember())).not.toContain('membership_class_completed_at');
  });
});

describe('isPastoralMember', () => {
  it('still spans Members and Attendees via memberType', () => {
    expect(boundColumns(isPastoralMember())).toContain('member_type');
  });
});
