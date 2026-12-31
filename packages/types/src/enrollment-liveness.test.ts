import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { LIVE_ENROLLMENT_STATUS, isLiveEnrollment } from './membership';

/**
 * One definition of "still in the class", enforced.
 *
 * ── What went wrong ───────────────────────────────────────────────────────
 *
 * An enrolment that ends keeps its row — the audit trail needs it — and is
 * marked `withdrawn`, `deferred` or `graduated`. That makes "no longer in the
 * class" a PREDICATE rather than a missing row, and a predicate has to be
 * restated at every read or it is silently lost.
 *
 * It was lost once. `getMyMembership` selected the member's most recent
 * enrolment of any status and handed it back in the field both clients render
 * as the class you are in. A member whose admin had removed her went on being
 * shown "Your progress in <cohort> — In progress", with the five unmet
 * requirements listed underneath, every time she opened the page. Every admin
 * screen showed her correctly gone, so nothing looked wrong from the inside
 * and only she could see it. It ran for three months.
 *
 * ── Why a test rather than a code review ──────────────────────────────────
 *
 * Four other reads got the predicate right. The defect was never that the
 * rule was unknown; it was that the rule lived in four hand-typed copies of
 * `status === 'enrolled'` and nothing noticed when a fifth read omitted it. A
 * missing WHERE clause is invisible in a diff: there is no line to review.
 *
 * So the rule has one home — `LIVE_ENROLLMENT_STATUS` and `isLiveEnrollment`
 * in `membership.ts` — and this test fails if a new copy appears. Adding a
 * read that forgets the predicate entirely is still possible; what is no
 * longer possible is the rule drifting between the places that do apply it,
 * or someone changing one copy and missing the rest.
 *
 * ── If you are here because this test failed ──────────────────────────────
 *
 * Do not add your file to the allowlist to make it pass. Import
 * `isLiveEnrollment` (in TypeScript) or `LIVE_ENROLLMENT_STATUS` (in a
 * Drizzle `eq(...)`) instead. The allowlist is for files that DEFINE the
 * rule, not for files that would rather not follow it.
 */

const root = fileURLToPath(new URL('../../../', import.meta.url));

/** Where product code that reads enrolments lives. */
const SEARCH_ROOTS = ['apps/api/src', 'apps/web/src', 'apps/mobile', 'packages/api-client/src'];

/**
 * Files permitted to spell the literal out, and why.
 *
 * Only the definition itself, and the places that describe the column rather
 * than query it. A test fixture naming a status is fine; a test ASSERTING on
 * one is fine too — neither is a read that can leak to a member.
 */
const ALLOWED = [
  // The single definition.
  'packages/types/src/membership.ts',
  // Describes the column's permitted values; does not read them.
  'packages/database/src/schema/membership.ts',
];

/**
 * A comparison against the live status, written by hand.
 *
 * Deliberately matches comparisons only — `=== 'enrolled'`, `!== 'enrolled'`,
 * and Drizzle's `eq(..., 'enrolled')`. Writing `status: 'enrolled'` when
 * CREATING an enrolment is not a liveness test and is left alone.
 */
const HAND_WRITTEN = [
  /[!=]==?\s*['"]enrolled['"]/,
  /\beq\s*\([^)]*\.status\s*,\s*['"]enrolled['"]\s*\)/,
];

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    let entries: string[];
    try {
      entries = readdirSync(d);
    } catch {
      return; // Directory absent in this checkout; nothing to police.
    }
    for (const entry of entries) {
      if (entry === 'node_modules' || entry === 'dist' || entry.startsWith('.')) continue;
      const full = `${d}/${entry}`;
      if (statSync(full).isDirectory()) walk(full);
      else if (/\.(ts|tsx)$/.test(entry)) out.push(full);
    }
  };
  walk(root + dir);
  return out;
}

describe('enrolment liveness has exactly one definition', () => {
  it('is the status the column actually uses', () => {
    expect(LIVE_ENROLLMENT_STATUS).toBe('enrolled');
  });

  it('treats only that status as live', () => {
    expect(isLiveEnrollment({ status: 'enrolled' })).toBe(true);
    for (const ended of ['withdrawn', 'deferred', 'graduated']) {
      expect(isLiveEnrollment({ status: ended })).toBe(false);
    }
  });

  it('survives a missing enrolment without throwing', () => {
    // `getMyMembership` asks this of a row that may not exist.
    expect(isLiveEnrollment(null)).toBe(false);
    expect(isLiveEnrollment(undefined)).toBe(false);
  });

  it('is not re-implemented anywhere in product code', () => {
    const offenders: string[] = [];

    for (const dir of SEARCH_ROOTS) {
      for (const file of sourceFiles(dir)) {
        const rel = file.slice(root.length);
        if (ALLOWED.includes(rel)) continue;

        const lines = readFileSync(file, 'utf8').split('\n');
        lines.forEach((line, i) => {
          if (line.trimStart().startsWith('*') || line.trimStart().startsWith('//')) return;
          if (HAND_WRITTEN.some((p) => p.test(line))) {
            offenders.push(`${rel}:${i + 1}  ${line.trim()}`);
          }
        });
      }
    }

    expect(
      offenders,
      'Hand-written enrolment liveness check(s). Use isLiveEnrollment() or ' +
        'LIVE_ENROLLMENT_STATUS from @kairos/types instead — see the comment ' +
        `at the top of this file for what a drifting copy cost last time:\n${offenders.join('\n')}`,
    ).toEqual([]);
  });
});
