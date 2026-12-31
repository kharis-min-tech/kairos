/**
 * Finding ffmpeg.
 *
 * ffmpeg is installed here through winget, which puts it on the *user* PATH.
 * A shell spawned by a tool does not always inherit that scope, so a run that
 * works when typed by hand fails from the harness with ENOENT, and ENOENT on
 * `ffmpeg` reads like "not installed" rather than "not on this process's
 * PATH". That cost an hour the first time.
 *
 * So resolve it explicitly: PATH first, because somebody who has put a
 * specific build on PATH means it, then the install locations we actually
 * know about. The answer is cached; the filesystem is not going to change its
 * mind mid-run.
 */
import { existsSync, readdirSync } from 'node:fs';
import { delimiter, join } from 'node:path';

const EXE = process.platform === 'win32' ? '.exe' : '';

/** Winget keeps the version in the directory name, so the leaf is globbed. */
function wingetCandidates(tool) {
  const root = join(
    process.env.LOCALAPPDATA ?? '',
    'Microsoft/WinGet/Packages/Gyan.FFmpeg_Microsoft.Winget.Source_8wekyb3d8bbwe',
  );
  if (!process.env.LOCALAPPDATA || !existsSync(root)) return [];
  try {
    return readdirSync(root)
      .sort()
      .reverse()
      .map((dir) => join(root, dir, 'bin', `${tool}${EXE}`));
  } catch {
    return [];
  }
}

const cache = new Map();

/**
 * Absolute path to `ffmpeg` or `ffprobe`.
 *
 * Throws rather than returning the bare name. A bare name defers the failure
 * to the first encode, which is after the capture run has already spent ten
 * minutes filming, and the error it produces names the wrong problem.
 */
export function tool(name) {
  if (cache.has(name)) return cache.get(name);

  const onPath = (process.env.PATH ?? '')
    .split(delimiter)
    .filter(Boolean)
    .map((dir) => join(dir, `${name}${EXE}`));

  const found = [...onPath, ...wingetCandidates(name)].find((p) => existsSync(p));
  if (!found) {
    throw new Error(
      `${name} not found. Install it with \`winget install Gyan.FFmpeg\`, ` +
        `or put a build on PATH. Looked on PATH and in the winget package directory.`,
    );
  }
  cache.set(name, found);
  return found;
}

export const ffmpeg = () => tool('ffmpeg');
export const ffprobe = () => tool('ffprobe');
