/**
 * Regenerates the screenshots embedded in the docs pages.
 *
 * The existing set was captured by hand, in light mode, against sparse data,
 * and the filenames drifted as they were added: mostly `name.png` plus
 * `name-dark.png`, but also `fellowship-dark`, `regions-black` and three
 * `-light` suffixes. The map below is the authority for which file each shot
 * writes, so the pages keep working without being edited.
 *
 * Shot at 2x in both themes, with the same dressing the promo stills use: no
 * dev-tools badge, no internal codename in the visible data, no scrollbars.
 *
 * Pages that need a map token or an interaction to reach are listed as
 * MANUAL and reported rather than quietly skipped.
 */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { APP, FRAME, REPO_ROOT } from './config.mjs';
import { AUTH_STATE, mintAuthState, authIsLive } from './lib/session.mjs';

const OUT = join(REPO_ROOT, 'apps/docs/public/screenshots');

/** route -> { light, dark } output basenames, matching what the pages ask for. */
const SHOTS = [
  { path: '/login', light: 'login', dark: 'login-dark', anon: true },
  { path: '/dashboard', light: 'dashboard', dark: 'dashboard-dark' },
  { path: '/members', light: 'members', dark: 'members-dark' },
  { path: '/fellowships', light: 'fellowships', dark: 'fellowship-dark' },
  { path: '/fellowships/new', light: 'creating-a-fellowship', dark: 'creating-a-fellowship-dark' },
  { path: '/departments', light: 'departments', dark: 'departments-dark' },
  { path: '/departments/new', light: 'set-up-department-light', dark: 'set-up-department' },
  { path: '/attendance', light: 'attendance', dark: 'attendance-dark' },
  { path: '/me/attendance', light: 'my-attendance', dark: 'my-attendance-dark' },
  { path: '/my-branch', light: 'my-branch', dark: 'my-branch-dark' },
  { path: '/reports', light: 'reports', dark: 'reports-dark' },
  { path: '/admin/branches', light: 'branches', dark: 'branches-dark' },
  { path: '/admin/regions', light: 'regions', dark: 'regions-black' },
  { path: '/new-believers', light: 'new-believers', dark: 'new-believers-dark' },
  { path: '/souls', light: 'souls-pipeline', dark: 'souls-pipeline-dark' },
  { path: '/souls-dashboard', light: 'souls-dashboard-light', dark: 'souls-dashboard' },
  { path: '/forms', light: 'forms', dark: 'forms-dark' },
  { path: '/profile', light: 'profile', dark: 'profile-dark' },
  { path: '/profile/settings', light: 'settings', dark: 'settings-dark' },
  /**
   * Two-step sign-in, shown already on.
   *
   * The setup itself is not filmed: enrolling needs an authenticator, and
   * doing it on a real account issues a new secret and breaks whatever is
   * already paired. What a reader actually wants is to know what the settled
   * state looks like, which this is, and the page's prose carries the rest.
   */
  { path: '/profile/settings/security', light: 'two-step', dark: 'two-step-dark', stopAfter: 'Two-step sign-in' },
  /**
   * These three were on the MANUAL list, which was wrong: the routes exist.
   * They were the oldest shots on the site, still carrying the previous
   * generation's sidebar and the Kairos name.
   */
  { path: '/forms/submissions', light: 'form-submission', dark: 'form-submission-dark', stopBelow: 'table' },
  { path: '/fellowships/map', light: 'fellowships-map-light', dark: 'fellowships-map-dark', stopBelow: '.mapboxgl-map' },
  { path: '/outreach/programs', light: 'outreach', dark: 'outreach-dark' },
  {
    path: '/fellowships/map',
    light: 'nearest-fellowship-light',
    dark: 'nearest-fellowship-dark',
    act: [
      { fill: ['input[placeholder*="postcode" i]', 'SE1 7PB'] },
      { click: 'button:has-text("GO")' },
      { wait: 4000 },
    ],
    stopBelow: '.mapboxgl-map',
  },
];

/**
 * Shoot only what is named, when anything is.
 *
 * Without this the only option is all forty-odd, which against a deployment
 * means recapturing every page from live data to add one file.
 */
const ONLY = process.argv.slice(2).filter((a) => !a.startsWith('-'));
const WANTED = ONLY.length
  ? SHOTS.filter((s) => ONLY.some((o) => s.light === o || s.dark === o || s.path === o))
  : SHOTS;

/** Cannot be reached by navigation alone. */
/**
 * Nothing, now.
 *
 * Every entry that used to be here was wrong, and the shots they excused were
 * the oldest on the site: still showing the previous generation's sidebar and
 * the Kairos name, years after the app stopped looking like that. The map
 * needs a Mapbox token, which the deployment has even though a local dev
 * server does not; /forms/submissions and /outreach/programs are both real
 * routes; and the nearest-fellowship view is a postcode search away, which
 * `act` now performs.
 *
 * Leave it empty. A page that cannot be reached should get a shot entry that
 * fails loudly, not a note explaining why nobody looked.
 */
const MANUAL = [];

const ERROR_RX = /(something went wrong|failed to|unable to load|an error occurred)/i;

async function dress(page) {
  await page
    .addStyleTag({
      content: `
        ::-webkit-scrollbar{display:none}
        nextjs-portal,[data-nextjs-dev-tools-button],[data-nextjs-toast]{display:none!important}
      `,
    })
    .catch(() => {});
  /**
   * Blur real people, the same way the clips do.
   *
   * These stills were originally taken against the local seed, where every
   * name is invented. Shot against a deployment they carry whoever is really
   * in there, so the four named people and any address that is not one of the
   * seed domains get blurred before the shutter.
   */
  await page.evaluate(() => {
    const NAMES = ['Daniel Bolarinwa', 'David Antwi', 'Luke Mbanya', 'Phoebe Frimpong', 'Ruth Hilary'];
    const esc = (s) => String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const names = NAMES.flatMap((n) => {
      const p = n.trim().split(/\s+/);
      return [esc(n), esc(p.join('.')), esc(p.join('_')), esc(p.join('-')), esc(p.join('').toLowerCase())];
    });
    const email = String.raw`[\w.+-]+@(?!kairos\.local|kharis\.org)[\w-]+\.[\w.]+`;
    const re = new RegExp([...names, email].join('|'), 'i');

    /**
     * Phone numbers, by exception rather than by name.
     *
     * The seed uses Ofcom's drama range (+447700000xxx), which exists to be
     * printed, plus a couple of obvious dummies. Anything else on a page shot
     * against a deployment is a real mobile belonging to a real person, and
     * the member directory prints one under every name.
     */
    const PHONE = String.raw`(?:\+44|0)\d[\d\s()-]{7,}\d`;
    const FAKE = /^(?:\+?44|0)?7700000\d+$|^0?123456789\d?$|^0?7897654321$|^\+?447700900\d+$/;
    const hasRealPhone = (text) => {
      const found = text.match(new RegExp(PHONE, 'g'));
      if (!found) return false;
      return found.some((p) => !FAKE.test(p.replace(/[\s()-]/g, '')));
    };

    const hits = (text) => re.test(text) || hasRealPhone(text);

    for (const el of document.body.querySelectorAll('*')) {
      if (el.dataset.redacted === '1') continue;
      const tag = el.tagName;
      if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'SVG') continue;
      const text = el.textContent || '';
      if (!hits(text)) continue;
      // Blur the leaf that carries it, not the whole card above it.
      if ([...el.children].some((c) => hits(c.textContent || ''))) continue;
      el.dataset.redacted = '1';
      el.style.filter = 'blur(6px)';
    }

    /**
     * Uploaded photographs.
     *
     * Every avatar and cover image is served from Cloudflare Images, and
     * against a deployment those are real people's faces. Blurring text alone
     * left them in: a name can be covered while the photograph beside it is
     * not, which is worse than useless.
     */
    for (const img of document.querySelectorAll('img[src*="imagedelivery.net"]')) {
      img.style.filter = 'blur(8px)';
    }
  });

  await page.evaluate(() => {
    const swaps = [
      [/@kairos\.local/g, '@kharis.org'],
      [/\bNew Applicant\b/g, 'Blessing Okafor'],
      [/\bUnverified User\b/g, 'Tunde Afolabi'],
      /**
       * The dashboard greets whoever is signed in by first name, so every
       * shot of it carried the account holder's. Blurring it would leave a
       * smudge where the page's friendliest line should be, and the same
       * name is blurred two pages away in the directory, so showing it here
       * was inconsistent as well as personal. Swapped, not hidden.
       *
       * Runs after the blur pass, so a full name has already been covered
       * and only the bare greeting is left to rewrite.
       */
      [/\bGood (day|morning|afternoon|evening), [^!]+!/g, 'Good $1, Samuel!'],
    ];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const nodes = [];
    while (walker.nextNode()) nodes.push(walker.currentNode);
    for (const n of nodes) {
      let t = n.nodeValue;
      if (!t || !t.trim()) continue;
      for (const [rx, to] of swaps) t = t.replace(rx, to);
      if (t !== n.nodeValue) n.nodeValue = t;
    }
  });
}

mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ headless: true });
const results = [];

try {
  if (!(await authIsLive(browser))) {
    await mintAuthState(browser, { viewport: { width: FRAME.width, height: FRAME.height } });
    console.log('signed in fresh\n');
  } else {
    console.log('session verified live\n');
  }

  for (const theme of ['light', 'dark']) {
    const ctx = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      deviceScaleFactor: 2,
      colorScheme: theme,
      storageState: AUTH_STATE,
    });
    await ctx.addInitScript(
      ([t]) => {
        try { localStorage.setItem('theme', t); } catch { /* blocked */ }
        try { sessionStorage.setItem('kairos.mfa_nag_dismissed', '1'); } catch { /* blocked */ }
      },
      [theme],
    );

    // The sign-in screen must not be shot while signed in, or it redirects.
    const anonCtx = await browser.newContext({
      viewport: { width: 1600, height: 1000 },
      deviceScaleFactor: 2,
      colorScheme: theme,
    });
    await anonCtx.addInitScript(
      ([t]) => { try { localStorage.setItem('theme', t); } catch { /* blocked */ } },
      [theme],
    );

    for (const shot of WANTED) {
      const name = shot[theme];
      const page = await (shot.anon ? anonCtx : ctx).newPage();
      let status = 0;
      page.on('response', (r) => {
        if (r.url().startsWith(APP.web) && r.request().resourceType() === 'document') status = r.status();
      });
      try {
        await page.goto(`${APP.web}${shot.path}`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});
        await page.waitForTimeout(1500);

        /**
         * A page that needs a nudge before it shows what the docs describe.
         * Only the nearest-fellowship shot uses it: the map opens on the
         * globe, and the thing being documented is what comes back after a
         * postcode search.
         */
        for (const step of shot.act ?? []) {
          if (step.fill) await page.fill(step.fill[0], step.fill[1], { timeout: 15_000 });
          if (step.click) await page.click(step.click, { timeout: 15_000 });
          if (step.wait) await page.waitForTimeout(step.wait);
        }

        await dress(page);

        const body = (await page.locator('body').innerText().catch(() => '')).replace(/\s+/g, ' ').trim();
        const landed = new URL(page.url()).pathname;
        const dark = await page.evaluate(() => /dark/.test(document.documentElement.className));

        let verdict = 'ok';
        if (status >= 500 || body.length < 40) verdict = 'BROKEN';
        else if (landed !== shot.path) verdict = 'REDIRECTED';
        else if (ERROR_RX.test(body)) verdict = 'DEGRADED';
        else if (theme === 'dark' && !dark) verdict = 'NOT DARK';

        if (verdict === 'ok' || verdict === 'DEGRADED') {
          /**
           * `stopAfter` trims a long page to the part the section is about.
           *
           * The security page carries connected accounts and authorised apps
           * below the fold, and the docs section is only about two-step. Those
           * lower blocks also showed a leftover OAuth client called "Test SSO
           * App" and the old Kairos codename, published at full legibility.
           *
           * Measured from the card rather than written as a fixed height, so a
           * reshoot after the page grows still cuts in the right place.
           */
          let clip;
          if (shot.stopAfter || shot.stopBelow) {
            clip = await page.evaluate(
              ([needle, selector]) => {
                // `stopBelow` takes a selector, for a page whose useful part
                // has no heading to name: the fellowship map fills about a
                // third of the frame and leaves the rest blank page.
                const box = selector
                  ? document.querySelector(selector)
                  : (() => {
                      const hit = [...document.querySelectorAll('h1,h2,h3,h4,p,span,div')].find(
                        (e) => (e.textContent || '').trim() === needle,
                      );
                      return hit?.closest('div[class*="rounded"]') ?? hit?.parentElement ?? null;
                    })();
                if (!box) return null;
                const r = box.getBoundingClientRect();
                return {
                  x: 0,
                  y: 0,
                  width: document.documentElement.clientWidth,
                  height: Math.ceil(r.bottom + 14),
                };
              },
              [shot.stopAfter ?? null, shot.stopBelow ?? null],
            );
          }
          await page.screenshot({ path: join(OUT, `${name}.png`), ...(clip ? { clip } : {}) });
        }
        results.push({ theme, name, path: shot.path, verdict, landed });
      } catch (err) {
        results.push({ theme, name, path: shot.path, verdict: 'THREW', landed: err.message.split('\n')[0].slice(0, 50) });
      }
      await page.close();
    }
    await ctx.close();
    await anonCtx.close();
  }
} finally {
  await browser.close();
}

const pad = (s, n) => String(s).padEnd(n);
console.log(`${pad('theme', 7)}${pad('verdict', 12)}${pad('file', 30)}route`);
console.log('-'.repeat(84));
for (const r of results) {
  console.log(`${pad(r.theme, 7)}${pad(r.verdict, 12)}${pad(r.name + '.png', 30)}${r.path}${r.verdict === 'REDIRECTED' ? ` -> ${r.landed}` : ''}`);
}
const ok = results.filter((r) => r.verdict === 'ok').length;
console.log(`\n${ok}/${results.length} written to apps/docs/public/screenshots\n`);
// That directory is gitignored. The pages read these from the asset bucket,
// so a re-shoot is not live until it has been published.
console.log('Not live yet. Publish with:');
console.log('  node scripts/video/publish-assets.mjs --screenshots\n');
console.log('Still needs capturing by hand:');
for (const m of MANUAL) console.log(`  ${m.files}\n      ${m.why}`);
