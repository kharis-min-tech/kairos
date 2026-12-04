/**
 * Shared configuration for the iKharis video harness.
 *
 * One place for the things that must not drift between narration, capture and
 * assembly: the voice, the frame, and where build artefacts land. Everything
 * under BUILD_DIR is disposable: delete it and the next run rebuilds from the
 * script. Nothing in there belongs in git.
 */
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));
export const REPO_ROOT = join(HERE, '..', '..');

/**
 * Flux generation, so the endpoint is /v2/speak. Aura model strings are
 * rejected there and Flux strings are rejected on /v1/speak, so the two
 * generations cannot be mixed. Changing `model` invalidates the narration
 * cache automatically, because the cache key includes it.
 */
export const TTS = {
  endpoint: 'https://api.deepgram.com/v2/speak',
  model: 'flux-meghan-en',
  expressivity: 2,
};

export const FRAME = { width: 1920, height: 1080, fps: 30 };

/**
 * Transitions.
 *
 * A crossfade overlaps two shots, which shortens the cut and would drag the
 * narration out of sync if the overlap landed on speech. So every shot carries
 * silence at both ends: `lead` before its line starts and `pad` after it ends.
 * The dissolve is consumed by that silence, speech is never heard underneath a
 * fade, and the arithmetic stays honest.
 *
 * Keep `duration` below lead + pad or the overlap starts eating words.
 */
export const TRANSITION = { duration: 0.45, lead: 0.4, pad: 0.6, type: 'fade' };

/** The film set: the local stack from scripts/local-up.ps1, never production. */
export const APP = {
  web: process.env.VIDEO_WEB_URL ?? 'http://localhost:3002',
  api: process.env.VIDEO_API_URL ?? 'http://localhost:3001',
  email: 'admin@kairos.local',
  password: 'Password1!',
};

export const BUILD_DIR = join(HERE, '.build');
export const NARRATION_DIR = join(BUILD_DIR, 'narration');
export const CLIP_DIR = join(BUILD_DIR, 'clips');
export const OUT_DIR = join(BUILD_DIR, 'out');
