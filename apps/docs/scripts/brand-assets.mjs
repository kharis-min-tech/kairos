/**
 * Generates the nav-bar logo from the brand's source of truth.
 *
 * The docs nav used to set the product name as text, styled purple. That is
 * the one place the identity explicitly says not to do it: `KharisLogo` in
 * the web app is described as "the logo ... anywhere iKharis was previously
 * set as text next to an icon", and the lettering is outlined vector from the
 * same board as the mark, so it never waits on a webfont and never reflows
 * the hand-tuned spacing between the K and the h.
 *
 * The geometry is read from packages/core rather than copied, so a change to
 * the mark reaches this site on the next run instead of leaving the docs on a
 * stale logo. The import is a relative path into the built module because the
 * docs app is not a workspace member of that package.
 *
 * Two files, because an <img> cannot inherit currentColor the way the React
 * component does, so each ground needs its colour baked in. The gold `i` dot
 * is in both: it reads on either, and it is the one accent in the identity.
 *
 * Run: node scripts/brand-assets.mjs
 */
import { writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  LOCKUP_VIEWBOX,
  LOCKUP_ASPECT,
  MARK_SUBPATHS,
  MARK_ACCENT,
  WORDMARK_LETTERS,
} from '../../../packages/core/dist/brand-mark.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const PUBLIC = join(HERE, '..', 'public');

/** The horizontal lockup: the iK mark with "haris" set beside it. */
function lockupSvg({ tone, accent = MARK_ACCENT, height = 28 }) {
  const mark = MARK_SUBPATHS.map(
    (s) => `<path d="${s.d}" fill="${s.role === 'accent' ? accent : tone}"/>`,
  ).join('');
  const word = WORDMARK_LETTERS.map((l) => `<path d="${l.d}" fill="${tone}"/>`).join('');
  const width = (height * LOCKUP_ASPECT).toFixed(2);
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${LOCKUP_VIEWBOX}" ` +
    `width="${width}" height="${height}" fill="none" role="img" aria-label="iKharis">` +
    `${mark}${word}</svg>`
  );
}

mkdirSync(PUBLIC, { recursive: true });

const files = [
  // Brand purple on a light ground, which is how the product signs itself.
  ['logo-light.svg', lockupSvg({ tone: '#5D3FD3' })],
  // Reversed. Purple on near-black is the weaker of the two readings, and the
  // gold dot is already carrying the brand colour at this size.
  ['logo-dark.svg', lockupSvg({ tone: '#ffffff' })],
];

for (const [name, svg] of files) {
  writeFileSync(join(PUBLIC, name), svg + '\n', 'utf8');
  console.log(`${name}  ${svg.length} bytes`);
}
