/**
 * Where the screenshots and the how-to videos actually live.
 *
 * None of them are in this repository. Forty-seven screenshots came to 12 MB
 * and twenty narrated-length clips would have been several times that, which
 * is weight every clone carries forever and noise in the diff of every pull
 * request that happens to re-shoot one. They live in an R2 bucket instead,
 * and the pages keep referring to them by the same short paths they always
 * did: `/screenshots/members.png`.
 *
 * `asset-manifest.json` is the join between the two. It is written by
 * scripts/video/publish-assets.mjs on upload and committed, because it is the
 * only record of which bytes a given page is asking for.
 *
 *   base    the public origin of the bucket. Empty until a hostname is
 *           connected, which is what makes the fallback below matter.
 *   files   short path -> object key, the key carrying a content hash.
 *
 * The hash is the point. An object named for its own contents can be served
 * `immutable` with a year's expiry and still change the moment a screenshot
 * is re-shot, because re-shooting it produces a different name. The
 * alternative, a stable name and a short expiry, is a slow site that is also
 * sometimes wrong.
 *
 * A path the manifest does not know is returned untouched, so it resolves
 * against `public/` as before. That is what keeps `npm run docs:dev` working
 * for somebody who has never run the publish script, and it is why removing
 * the files from the repository is safe: the pages degrade to a missing image,
 * never to a broken build.
 */
import manifest from './asset-manifest.json';

type Manifest = { base: string; files: Record<string, string> };

const { base, files } = manifest as Manifest;

/** Trailing slashes make a double slash on join, which R2 treats as a key. */
const origin = base.replace(/\/+$/, '');

/**
 * Turns a short path into the URL a browser should fetch.
 *
 * Anything already absolute is left alone: an author who writes a full URL in
 * a page means it.
 */
export function asset(path: string): string {
  if (/^(https?:)?\/\//.test(path)) return path;
  const key = files[path.startsWith('/') ? path : `/${path}`];
  return key && origin ? `${origin}/${key}` : path;
}

/** Whether a path is published. Used by the build to report what is missing. */
export function isPublished(path: string): boolean {
  return Boolean(origin && files[path.startsWith('/') ? path : `/${path}`]);
}
