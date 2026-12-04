/**
 * Films the how-to clips.
 *
 *   node scripts/video/shoot-howto.mjs                     every ready flow, both themes
 *   node scripts/video/shoot-howto.mjs adding-a-member     one flow
 *   node scripts/video/shoot-howto.mjs --theme dark        one theme
 *
 * Each flow becomes four files per theme pair: an mp4 and a poster frame, in
 * light and in dark. They go to .build/howto, which is disposable, and from
 * there to R2 with publish-assets.mjs. Nothing lands in the repository.
 *
 * Both themes, and why
 * --------------------
 * The handbook opens in light and has a toggle, so a reader on either side of
 * it should not be shown a clip from the other. The screenshots solve this by
 * putting both in the page and hiding one with CSS, which means every page
 * downloads two images. A clip is a hundred times the size of a still, so it
 * is shot twice and FeatureVideo.vue picks one. Twice the filming, half the
 * bytes over the wire.
 *
 * The run reports per flow rather than failing the batch. A selector that has
 * been renamed in the app breaks one clip; it should not cost the other
 * nineteen their re-shoot.
 */
import { chromium } from '@playwright/test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, rmSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP, FRAME, BUILD_DIR } from './config.mjs';
import { AUTH_STATE, mintAuthState, authIsLive } from './lib/session.mjs';
import { STAGE_INIT, runStep, stageReady } from './lib/stage.mjs';
import { ffmpeg } from './lib/bin.mjs';
import { makeFlows, ready, planned } from './flows/howto.mjs';

const OUT = join(BUILD_DIR, 'howto');
const RAW = join(BUILD_DIR, 'howto-raw');

/**
 * 1280x720, not the promo's 1920x1080.
 *
 * These sit in a documentation column about 720 CSS pixels wide, so a 1080p
 * clip is downscaled by more than half in the page and spends its bitrate on
 * detail nobody sees. 720p halves the file for footage that is being shown
 * smaller than either. The promo is a different job and keeps its frame.
 */
const SHOT = { width: 1280, height: 720 };

/**
 * People to blur, for runs against a deployment rather than the seeded local
 * stack. Matched case-insensitively wherever they are drawn, and blurred in
 * the DOM before any frame is captured.
 *
 * This covers these names and nothing else. Anybody else in that database is
 * filmed in full, which is the thing to weigh before pointing VIDEO_WEB_URL at
 * an environment holding real records.
 *
 * Add a name with --redact "Some Name", repeated as needed.
 */
const REDACT = [
  'Daniel Bolarinwa',
  'David Antwi',
  'Luke Mbanya',
  'Phoebe Frimpong',
  /**
   * Found in the membership interest pool while writing the admit flow, not
   * on anybody's list: a real name against a personal gmail address, waiting
   * 65 days. The derived forms this list builds (first.last, firstlast) never
   * produce that address, so it is named outright as well.
   */
  'Ruth Hilary',
  'akaadouruth@gmail.com',
  ...process.argv.reduce(
    (acc, a, i) => (a === '--redact' && process.argv[i + 1] ? [...acc, process.argv[i + 1]] : acc),
    [],
  ),
];

const args = process.argv.slice(2);
const themeArg = args.includes('--theme') ? args[args.indexOf('--theme') + 1] : null;
const themes = themeArg ? [themeArg] : ['light', 'dark'];
// A --redact value is a person's name, not a flow id, so it has to come out
// of the positional list the same way --theme's value does.
const redactArgs = args.reduce(
  (acc, a, i) => (a === '--redact' && args[i + 1] ? [...acc, args[i + 1]] : acc),
  [],
);
const wanted = args.filter(
  (a) => !a.startsWith('--') && a !== themeArg && !redactArgs.includes(a),
);

const selected = wanted.length
  ? wanted.map((id) => {
      const flow = [...ready, ...planned].find((f) => f.id === id);
      if (!flow) throw new Error(`no flow called "${id}"`);
      if (!flow.steps.length) throw new Error(`"${id}" has no steps yet: ${flow.todo || 'not written'}`);
      return flow.id;
    })
  : ready.map((f) => f.id);

/**
 * webm in, mp4 and a poster out.
 *
 * Playwright writes variable-frame-rate VP8, which Safari will not play and
 * which seeks badly everywhere. The encode below is tuned for screen content
 * rather than for film: `-tune stillimage` keeps text edges sharp at a
 * bitrate that would smear them otherwise, and the frame rate is pinned to 30
 * so the duration the page reads matches the duration that was filmed.
 *
 * No audio track at all. A silent AAC stream is a few KB per clip and forty
 * clips of nothing is still nothing, but it also makes a browser show a
 * volume control on a clip that has nothing to hear.
 */
function transcode(webm, mp4, poster, lead = 0) {
  execFileSync(
    ffmpeg(),
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      // Recording starts when the context is created, which is before the
      // sign-in state is restored, before the first navigation and before the
      // overlay installs: three to five seconds of blank page and half-drawn
      // layout at the head of every clip. On a loop that dead air is the most
      // conspicuous thing in it. The caller measures the gap; a third of a
      // second is left in so the clip opens on a settled page rather than on
      // the first caption already up.
      '-ss', Math.max(0, lead - 0.35).toFixed(2),
      '-i', webm,
      '-an',
      '-r', '30',
      '-vf', `scale=${SHOT.width}:${SHOT.height}:flags=lanczos,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'slow', '-crf', '26', '-tune', 'stillimage',
      '-profile:v', 'high', '-level', '4.0',
      '-movflags', '+faststart',
      mp4,
    ],
    { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );

  // The poster is taken a second in rather than at zero: frame zero is often
  // the page mid-paint, and a poster of a half-drawn layout is the first
  // thing a reader sees of the feature.
  execFileSync(
    ffmpeg(),
    [
      '-hide_banner', '-loglevel', 'error', '-y',
      '-ss', '1.0', '-i', mp4, '-frames:v', '1',
      '-q:v', '4',
      poster,
    ],
    { encoding: 'utf8' },
  );
}

mkdirSync(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const results = [];
/** Set when a take saw a 401, cleared by the sign-in that answers it. */
let expired = false;

try {
  if (!(await authIsLive(browser))) {
    /**
     * A scripted sign-in cannot clear MFA, and any target that is not the
     * local stack has it on. Failing here with the remedy is better than
     * filling the form headlessly, stalling on the code screen and reporting
     * it sixty seconds later as a selector timeout.
     */
    if (!/localhost|127\.0\.0\.1/.test(APP.web)) {
      throw new Error(
        `No usable session for ${APP.web}, and this target needs a code that a script cannot produce.\n` +
          `  Sign in once by hand, then run this again:\n` +
          `    VIDEO_WEB_URL=${APP.web} node scripts/video/mint-session.mjs`,
      );
    }
    await mintAuthState(browser, { viewport: SHOT });
    console.log('signed in fresh\n');
  } else {
    console.log('session verified live\n');
  }

  for (const theme of themes) {
    for (const id of selected) {
     /**
      * One retry per take.
      *
      * Most of what goes wrong on a run of forty clips is not wrong with the
      * flow: a Next dev server compiling a route for the first time, or a
      * generated name landing on one the previous take took. Both pass on a
      * second attempt, and a run that gives up on the first is a run somebody
      * has to babysit. A flow that is genuinely broken fails twice and costs
      * thirty seconds to say so.
      */
     for (let attempt = 1; attempt <= 2; attempt++) {
      // A fresh sign-in costs a few seconds and is the only thing that
      // rescues the rest of the run once the token has gone.
      if (expired) {
        // Mid-run, same problem as at the start: a scripted sign-in cannot
        // clear MFA. Say so and stop, rather than silently filming a signed
        // out app whose panels are all empty.
        if (!/localhost|127\.0\.0\.1/.test(APP.web)) {
          throw new Error(
            `The session expired part way through, and ${APP.web} needs a code to sign in again.\n` +
              `  Mint a fresh one and shoot the rest:\n` +
              `    VIDEO_WEB_URL=${APP.web} node scripts/video/mint-session.mjs`,
          );
        }
        await mintAuthState(browser, { viewport: SHOT });
        console.log('      token expired, signed in again');
        expired = false;
      }
      /**
       * A fresh set of flows per take, not per run.
       *
       * The names the flows type in have to be unique, because the app
       * enforces it, and both themes are filmed in the same process. Building
       * the list once would give the light take the dark take's name and a
       * 409 on every create. One call per take is the whole fix, and it is
       * also what makes the retry above worth having.
       */
      const flow = makeFlows().find((f) => f.id === id);
      const tag = `${flow.id}-${theme}`;
      const dir = join(RAW, tag);
      rmSync(dir, { recursive: true, force: true });
      mkdirSync(dir, { recursive: true });

      const recordingFrom = Date.now();
      const context = await browser.newContext({
        viewport: SHOT,
        deviceScaleFactor: 1,
        colorScheme: theme,
        storageState: AUTH_STATE,
        // Recording at the shot size means no scaling pass in Playwright and
        // no mismatch between what the cursor coordinates mean and what the
        // frame shows.
        recordVideo: { dir, size: SHOT },
        // The clips never mention a date, but a stable clock keeps two runs of
        // the same flow visually identical, which is what makes a re-shoot of
        // one clip safe to publish on its own.
        locale: 'en-GB',
        timezoneId: 'Europe/London',
      });

      await context.addInitScript(
        ([t, r]) => {
          window.__stageTheme = t;
          window.__stageRedact = r;
        },
        [theme, REDACT],
      );

      /**
       * Gift Aid is off limits.
       *
       * No flow goes near it, but these runs really submit, and against a
       * deployment a stray click on a nav item is a write to somebody's
       * declaration. Blocked at the network rather than trusted to the flows:
       * a page that is never fetched cannot be filmed or posted to.
       */
      await context.route('**/*gift-aid*', (route) => route.abort());
      await context.route('**/*giftaid*', (route) => route.abort());
      await context.addInitScript(STAGE_INIT);

      const page = await context.newPage();
      const trouble = [];
      page.on('pageerror', (e) => trouble.push(String(e).slice(0, 140)));
      page.on('response', (r) => {
        if (r.url().includes('/api/') && r.status() >= 400) {
          trouble.push(`${r.status()} ${r.request().method()} ${r.url().replace(APP.api, '').split('?')[0]}`);
        }
      });

      let failed = null;
      let runtime = 0;
      let lead = 0;

      try {
        // The first step always carries the goto, so this only has to put the
        // viewport somewhere harmless while the overlay installs.
        // Two minutes, not one. This is a Next dev server and the first hit on
        // a route it has not built yet can take well over a minute; the second
        // takes two seconds. A cold compile is not a broken flow, and timing
        // out on one costs the whole clip.
        await page.goto(`${APP.web}${flow.steps[0].goto ?? '/dashboard'}`, {
          waitUntil: 'domcontentloaded',
          timeout: 120_000,
        });
        await page.addStyleTag({
          content: `
            ::-webkit-scrollbar{display:none}
            nextjs-portal,[data-nextjs-dev-tools-button],[data-nextjs-toast]{display:none!important}
          `,
        }).catch(() => {});
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
        await stageReady(page);
        await page.waitForTimeout(900);
        // Everything up to here is pre-roll and gets cut off the front.
        lead = (Date.now() - recordingFrom) / 1000;

        for (const [i, step] of flow.steps.entries()) {
          // The goto on step one has already happened above, or the clip opens
          // on a navigation and the first frames are a white flash.
          const first = i === 0;
          try {
            runtime += await runStep(page, first ? { ...step, goto: undefined } : step, i, flow.steps.length);
          } catch (err) {
            // Playwright's own message names a selector and a timeout and
            // nothing about which of eight steps was running, which on a
            // flow that fills in a form is not enough to find the line.
            const did =
              step.click ? `click ${step.click}`
              : step.type ? `type into ${step.type[0]}`
              : step.select ? `select ${JSON.stringify(step.select[1])} from ${step.select[0]}`
              : step.expect ? `expect ${step.expect}`
              : 'hold';
            throw new Error(`step ${i + 1} (${did}): ${err.message.split('\n')[0]}`);
          }
        }

        // Clear the overlay and hold, so the clip ends on the product rather
        // than on a caption, and so the poster frame has somewhere clean to
        // come from on a short clip.
        await page.evaluate(() => window.__stage.clear());
        await page.waitForTimeout(1200);
      } catch (err) {
        failed = err.message.split('\n')[0].slice(0, 160);
      }

      /**
       * A take that was signed out is a failed take, however well it ran.
       *
       * The banked token is checked once at the start of a run, and a run of
       * forty clips outlives it. When it goes, the app keeps rendering: the
       * chrome is there, the navigation works, every panel is empty, and the
       * clip encodes and reports its length and its size like any other. This
       * is the one failure the footage cannot tell you about afterwards,
       * which is why it is caught here rather than left to a viewing.
       */
      /**
       * 401 and 403 are not the same news.
       *
       * 401 is nobody: the token is gone and every later take films an empty
       * app, so the run has to stop. 403 is somebody who is not allowed, which
       * means the session is perfectly alive and one call was refused. Treating
       * them alike aborted a whole run as "expired" a minute after the session
       * had been minted and verified, and sent somebody off to type a code
       * that was not needed.
       */
      const signedOut = trouble.some((t) => t.startsWith('401'));
      const forbidden = trouble.filter((t) => t.startsWith('403'));

      if (signedOut && !failed) failed = 'signed out mid-take: the access token expired';
      if (signedOut) expired = true;
      if (forbidden.length && !failed) failed = `refused mid-take: ${forbidden[0]}`;

      const video = page.video();
      await context.close();

      let bytes = 0;
      if (!failed && video) {
        const webm = await video.path();
        const mp4 = join(OUT, `${tag}.mp4`);
        const poster = join(OUT, `${tag}.jpg`);
        try {
          transcode(webm, mp4, poster, lead);
          bytes = existsSync(mp4) ? statSync(mp4).size : 0;
        } catch (err) {
          failed = `transcode: ${err.message.split('\n')[0].slice(0, 120)}`;
        }
      }

      if (failed && attempt === 1) {
        console.log(`${theme.padEnd(6)}${flow.id.padEnd(30)}retrying`);
        console.log(`      ${failed}`);
        continue;
      }

      results.push({
        id: flow.id,
        theme,
        runtime,
        bytes,
        failed,
        trouble: [...new Set(trouble)].slice(0, 3),
      });

      const status = failed ? 'FAILED' : `${runtime.toFixed(1)}s  ${(bytes / 1e6).toFixed(2)} MB`;
      console.log(`${theme.padEnd(6)}${flow.id.padEnd(30)}${status}`);
      if (failed) console.log(`      ${failed}`);
      for (const t of results.at(-1).trouble) console.log(`      ${t}`);
      break;
     }
    }
  }
} finally {
  await browser.close();
}

rmSync(RAW, { recursive: true, force: true });

const good = results.filter((r) => !r.failed);
console.log(`\n${good.length}/${results.length} clips written to ${OUT}`);
if (good.length) {
  const total = good.reduce((n, r) => n + r.bytes, 0);
  const longest = good.reduce((a, b) => (a.runtime > b.runtime ? a : b));
  console.log(
    `${(total / 1e6).toFixed(1)} MB in total, ` +
      `longest ${longest.runtime.toFixed(1)}s (${longest.id})`,
  );
}

const bad = results.filter((r) => r.failed);
if (bad.length) {
  console.log(`\nbroken: ${bad.map((b) => `${b.id} (${b.theme})`).join(', ')}`);
}
if (!wanted.length && planned.length) {
  console.log(`\n${planned.length} flows still to write:`);
  for (const p of planned) console.log(`  ${p.id.padEnd(30)}${p.todo || 'not started'}`);
}
console.log('\nNext: node scripts/video/publish-assets.mjs --videos');
