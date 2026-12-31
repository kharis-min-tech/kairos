import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

/**
 * A source-level guard, not a render test.
 *
 * `EmptyState` existed in both packages and about 36 mobile files still
 * hand-rolled a bare `<Text>` for the same job, four of them holding the
 * identical sentence "No members recorded yet." with four local styles that
 * had drifted apart on colour, alignment and padding.
 *
 * Nothing stopped that, which is the actual defect: a component nobody has
 * to use gets used by whoever happens to remember it. So this asserts on the
 * source, the way `date-filter-calendar.test` asserts that registers carry a
 * date filter. A screen that genuinely needs its own styled line has to make
 * that visible by adding itself to the exceptions below.
 */

const ROOT = join(__dirname, '..');

/**
 * Not empty states, and each one would read worse as one:
 *
 * - an error with a retry is not an absence, it is a failure
 * - "not found" is about the thing you asked for, not about a list
 * - a success message is the opposite of empty
 * - a privacy notice sits in front of a list that is NOT empty ("12 people
 *   serve here, the list is visible once you join")
 */
const ALLOWED = [
  'app/profile.tsx', // "Not signed in."
  'app/attendance/[id].tsx', // "Service not found."
  'app/rota-admin/[branchDeptId]/instance/[instanceId].tsx', // "Instance not found."
  'app/new-believers/[id].tsx', // "Enrollment not found."
  'app/new-believers/sessions/[id].tsx', // "Session not found."
  'app/forms/[formType].tsx', // the submission success message
  'app/admin/checkin-qr.tsx', // "Could not load QR", with a retry
  'app/follow-ups.tsx', // a meta line inside an EmptyState
  'app/departments/[id].tsx', // "N people serve here, visible once you join"
  'app/fellowships/[id].tsx', // the same notice on a fellowship
];

function sourceFiles(): string[] {
  return execFileSync('git', ['ls-files', 'app', 'components'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
    .split('\n')
    .filter((p) => p.endsWith('.tsx') && !p.includes('.test.'));
}

describe('the empty-state convention', () => {
  it('leaves no screen hand-rolling its own empty-state line', () => {
    const offenders: string[] = [];

    for (const rel of sourceFiles()) {
      if (ALLOWED.includes(rel)) continue;
      const src = readFileSync(join(ROOT, rel), 'utf8');
      for (const m of src.matchAll(/<Text style=\{styles\.(empty[A-Za-z]*)\}/g)) {
        offenders.push(`${rel}: styles.${m[1]}`);
      }
    }

    expect(offenders).toEqual([]);
  });

  it('keeps the exception list honest, so a stale entry cannot hide a regression', () => {
    const stale = ALLOWED.filter((rel) => {
      const src = readFileSync(join(ROOT, rel), 'utf8');
      return !/<Text style=\{styles\.empty[A-Za-z]*\}/.test(src);
    });

    // An entry that no longer holds a hand-rolled line is a licence nobody
    // needs, and it would silently cover the next one added to that file.
    expect(stale).toEqual([]);
  });
});
