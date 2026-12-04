/**
 * Puts the docs' screenshots and how-to clips in R2, and writes the manifest
 * the site reads them through.
 *
 *   node scripts/video/publish-assets.mjs                 everything that has changed
 *   node scripts/video/publish-assets.mjs --videos        clips only
 *   node scripts/video/publish-assets.mjs --screenshots   stills only
 *   node scripts/video/publish-assets.mjs --base https://media.kharis.org
 *   node scripts/video/publish-assets.mjs --dry-run       say what would go, send nothing
 *
 * Why not just commit them
 * ------------------------
 * The screenshots alone were 12 MB of binaries that every clone carries
 * forever and that turn up as unreadable diffs in any pull request that
 * happens to re-shoot one. Video is worse by an order of magnitude. Neither
 * is source, both are build output, and build output belongs where build
 * output goes.
 *
 * Content hashing, and what it buys
 * ---------------------------------
 * Every object is named for a hash of its own bytes, so two things are true
 * at once that normally are not: the object can be served `immutable` with a
 * year's expiry, and a re-shot screenshot is visible the moment the manifest
 * changes. There is no cache to purge and no version to bump, because a
 * changed file is simply a different object.
 *
 * It also makes this script cheap to re-run. A file whose hash already
 * appears in the manifest is not uploaded again, so the ordinary case after
 * re-shooting one clip is one upload and a one-line manifest diff.
 *
 * What it does not do
 * -------------------
 * It never deletes. Supplanted objects stay in the bucket, costing a fraction
 * of a penny a month and buying the ability to roll the manifest back to any
 * earlier commit and have the site still work. A bucket-wide tidy-up is a
 * decision for a human, and a lifecycle rule is the right tool for it.
 */
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync, statSync } from 'node:fs';
import { extname, join } from 'node:path';
import { REPO_ROOT, BUILD_DIR } from './config.mjs';

const BUCKET = 'ikharis-media';
const MANIFEST = join(REPO_ROOT, 'apps/docs/.vitepress/asset-manifest.json');

/** A year, and immutable, which the content hash is what makes safe. */
const CACHE_CONTROL = 'public, max-age=31536000, immutable';

const TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
  '.mp4': 'video/mp4',
};

const args = process.argv.slice(2);
const flag = (name) => args.includes(`--${name}`);
const value = (name) => (args.includes(`--${name}`) ? args[args.indexOf(`--${name}`) + 1] : null);

const dryRun = flag('dry-run');
const only = flag('videos') ? 'videos' : flag('screenshots') ? 'screenshots' : null;

/**
 * The two sources.
 *
 * `from` is where the files are on disk, `at` is the short path a page asks
 * for, and `key` is the prefix in the bucket. The short path is what the
 * markdown and FeatureVideo.vue already write, so these three lines are the
 * whole mapping between an author's spelling and an object.
 */
const SOURCES = [
  {
    name: 'screenshots',
    from: join(REPO_ROOT, 'apps/docs/public/screenshots'),
    at: '/screenshots',
    key: 'docs/screenshots',
    exts: ['.png', '.jpg', '.webp'],
  },
  {
    name: 'videos',
    from: join(BUILD_DIR, 'howto'),
    at: '/videos',
    key: 'docs/videos',
    exts: ['.mp4', '.jpg'],
  },
];

/**
 * Read it, rather than ask whether it is there and then read it.
 *
 * `existsSync` followed by a read is a check against one moment and a use at
 * another, and the two can disagree — CodeQL flags the pattern (js/file-system-race)
 * where the later use is the write at the end of this script. One syscall that
 * either returns the bytes or says why it could not is both simpler and has no
 * window in the middle.
 *
 * Only a missing file is a fresh start. Anything else — a directory in its
 * place, a permissions problem, unreadable JSON — is a real fault, and
 * silently publishing with an empty manifest would orphan every asset already
 * in the bucket.
 */
function readManifest() {
  try {
    return JSON.parse(readFileSync(MANIFEST, 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return { base: '', files: {} };
    throw error;
  }
}

const manifest = readManifest();

const base = value('base');
if (base) manifest.base = base.replace(/\/+$/, '');

const hash = (file) => createHash('sha256').update(readFileSync(file)).digest('hex').slice(0, 8);

/**
 * Wrangler's own entry script, run by this Node.
 *
 * Not `npx wrangler`. On Windows that resolves to `npx.cmd`, and Node refuses
 * to spawnSync a `.cmd` without a shell since the batch-file argument
 * injection fix; the error is `EINVAL`, which says nothing about any of that.
 * Adding `shell: true` would work and would also put every file path through
 * cmd's quoting rules. Calling the script directly avoids the shell entirely.
 */
const WRANGLER = join(REPO_ROOT, 'node_modules/wrangler/bin/wrangler.js');

function putOnce(key, file, type) {
  execFileSync(
    process.execPath,
    [
      WRANGLER, 'r2', 'object', 'put', `${BUCKET}/${key}`,
      '--file', file,
      '--content-type', type,
      '--cache-control', CACHE_CONTROL,
      '--remote',
    ],
    { cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 16 * 1024 * 1024 },
  );
}

/**
 * Upload, with two more goes at it.
 *
 * Sixty-odd uploads in a row over a domestic connection will drop one, and
 * wrangler reports that as a bare `fetch failed`. Without a retry, one
 * dropped request ends the run before the manifest is written, so the fifty
 * objects that did arrive are not recorded and the next run sends them all
 * again. The upload is idempotent, so retrying is free.
 */
function upload(key, file, type) {
  for (let attempt = 1; ; attempt++) {
    try {
      return putOnce(key, file, type);
    } catch (err) {
      if (attempt === 3) throw err;
      // A moment between tries. A connection that has just been refused is
      // rarely ready again in the same millisecond.
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 1500 * attempt);
    }
  }
}

const sent = [];
const kept = [];
const skipped = [];
let bytes = 0;

for (const source of SOURCES) {
  if (only && source.name !== only) continue;
  // Same reasoning as readManifest: list it, and let "not there" be the
  // answer, rather than asking first and listing second.
  let entries;
  try {
    entries = readdirSync(source.from);
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    skipped.push(`${source.name}: nothing at ${source.from}`);
    continue;
  }

  const files = entries
    .filter((f) => source.exts.includes(extname(f).toLowerCase()))
    .sort();

  for (const file of files) {
    const full = join(source.from, file);
    const ext = extname(file).toLowerCase();
    const short = `${source.at}/${file}`;
    const key = `${source.key}/${file.slice(0, -ext.length)}.${hash(full)}${ext}`;

    if (manifest.files[short] === key) {
      kept.push(short);
      continue;
    }

    bytes += statSync(full).size;
    if (!dryRun) upload(key, full, TYPES[ext] ?? 'application/octet-stream');
    manifest.files[short] = key;
    sent.push({ short, key, size: statSync(full).size });
  }
}

if (!dryRun) {
  // Sorted, so the committed diff of a one-file re-shoot is one line rather
  // than a reordering of the whole object.
  const ordered = Object.fromEntries(Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)));
  writeFileSync(MANIFEST, `${JSON.stringify({ base: manifest.base, files: ordered }, null, 2)}\n`);
}

const pad = (s, n) => String(s).padEnd(n);
for (const s of sent) console.log(`${dryRun ? 'would send' : 'sent     '}  ${pad(s.short, 44)}${(s.size / 1e6).toFixed(2)} MB`);
for (const s of skipped) console.log(`skipped    ${s}`);

console.log(
  `\n${sent.length} ${dryRun ? 'to upload' : 'uploaded'} (${(bytes / 1e6).toFixed(1)} MB), ` +
    `${kept.length} already current`,
);

if (!manifest.base) {
  console.log(
    '\nThe manifest has no base, so the pages still resolve these against public/.\n' +
      'Connect a hostname to the bucket, then re-run with:\n' +
      '  node scripts/video/publish-assets.mjs --base https://<hostname>',
  );
} else if (!dryRun) {
  console.log(`\nbase ${manifest.base}`);
  console.log(`manifest ${MANIFEST}`);
}
