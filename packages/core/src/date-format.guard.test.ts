import { describe, expect, it } from 'vitest';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The lint rule banning locale-less date formatting lives in the three
 * `eslint.config.js` files, and only `apps/api`, `apps/mobile` and `apps/web`
 * have a `lint` script. **`packages/ui` and `packages/ui-native` have no
 * ESLint config at all**, so the rule does not reach them.
 *
 * That is not a theoretical gap. The two worst instances of this bug were
 * `DatePicker.tsx` and `TimePicker.tsx` in `packages/ui-native`: one feeds the
 * date shown on sixteen mobile screens, the other rendered "2:30 PM" from a
 * component whose own documentation promised a 24-hour clock. A lint rule in
 * the apps would have caught neither.
 *
 * So this test covers the packages the linter cannot see. It is deliberately
 * narrow: it asserts on the two unlinted UI packages rather than the whole
 * repo, because everything else already has the rule and a second mechanism
 * covering the same ground would just be two things to keep in step.
 */
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../..');
const UNLINTED = ['packages/ui/src', 'packages/ui-native/src'];

/** A call with no locale, or with `undefined` where the locale belongs. */
const LOCALE_LESS = /\.toLocale(?:Date|Time)String\(\s*(?:\)|undefined\b)/;

function sourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      out.push(...sourceFiles(full));
    } else if (/\.tsx?$/.test(entry) && !/\.test\.tsx?$/.test(entry)) {
      out.push(full);
    }
  }
  return out;
}

describe('locale-less date formatting in the unlinted UI packages', () => {
  it('finds source files to check, so a wrong path cannot pass silently', () => {
    for (const pkg of UNLINTED) {
      expect(sourceFiles(join(REPO, pkg)).length).toBeGreaterThan(0);
    }
  });

  it('never calls toLocaleDateString or toLocaleTimeString without a locale', () => {
    const offenders: string[] = [];
    for (const pkg of UNLINTED) {
      for (const file of sourceFiles(join(REPO, pkg))) {
        readFileSync(file, 'utf8')
          .split('\n')
          .forEach((line, i) => {
            // Skip the prose in doc comments, which names the banned call on
            // purpose to explain why it was removed.
            if (/^\s*(\*|\/\/)/.test(line)) return;
            if (LOCALE_LESS.test(line)) {
              offenders.push(`${relative(REPO, file)}:${i + 1}  ${line.trim()}`);
            }
          });
      }
    }
    expect(offenders).toEqual([]);
  });
});
