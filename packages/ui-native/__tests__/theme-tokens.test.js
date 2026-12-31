const fs = require('node:fs');
const path = require('node:path');

/**
 * One colour source, checked by machine.
 *
 * `Calendar.tsx` carried `'#ffffff'` in two places: the dot on a chosen day
 * and the text on the brand fill. Both read correctly in the light theme and
 * both were invisible against a light `primary`, because a literal is the one
 * thing a palette change cannot reach.
 *
 * The fix was `c.onPrimary`. This test is what keeps the next literal out:
 * every colour in the package belongs in `tokens.ts`, so a hex anywhere else
 * is a component that has opted out of theming.
 */

const SRC = path.join(__dirname, '..', 'src');

/** `'#fff'`, `'#ffffff'`, `'#ffffffcc'` — a quoted hex colour, nothing else. */
const HEX_COLOUR = /['"]#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})['"]/g;

function sourceFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return /\.tsx?$/.test(entry.name) ? [full] : [];
  });
}

describe('ui-native colours', () => {
  it('keeps every literal colour in tokens.ts, so a palette change reaches all of them', () => {
    const offenders = sourceFiles(SRC)
      .filter((file) => path.basename(file) !== 'tokens.ts')
      .flatMap((file) => {
        const found = fs.readFileSync(file, 'utf8').match(HEX_COLOUR) ?? [];
        return found.map((hex) => `${path.relative(SRC, file)}: ${hex}`);
      });

    expect(offenders).toEqual([]);
  });

  it('exposes a token for text and marks sitting on the brand fill', () => {
    // The replacement for the literal has to exist in both themes, or the
    // fix is only a fix in the one that was being looked at.
    const tokens = fs.readFileSync(path.join(SRC, 'tokens.ts'), 'utf8');
    expect(tokens).toMatch(/\bonPrimary\s*:/);
  });

  it('reads the token rather than a literal for the chosen day in Calendar', () => {
    const calendar = fs.readFileSync(path.join(SRC, 'Calendar.tsx'), 'utf8');
    expect(calendar).toMatch(/c\.onPrimary/);
  });
});
