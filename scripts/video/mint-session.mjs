/**
 * Signs in by hand, once, and banks the session for the capture to reuse.
 *
 * Needed for any target with MFA on the account. The harness signs in from a
 * script, which cannot produce a TOTP code, and a code read out once is no use
 * anyway because it expires in thirty seconds while a capture run takes
 * minutes.
 *
 * So this opens a real browser window, fills the email and password, and then
 * waits for a person to type the code and press the button. The moment the app
 * lands somewhere that is not the login page, the storage state is written to
 * the same file the capture already reads, and every later run is headless and
 * unattended until that session expires.
 *
 *   node scripts/video/mint-session.mjs
 *   VIDEO_WEB_URL=https://staging.kairos.kharis.org node scripts/video/mint-session.mjs
 *
 * The window stays open on failure so the page can be read, rather than
 * vanishing with a timeout.
 */
import { chromium } from '@playwright/test';
import { APP } from './config.mjs';
import { AUTH_STATE } from './lib/session.mjs';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

const WAIT_MINUTES = 5;

const browser = await chromium.launch({ headless: false, slowMo: 40 });
const context = await browser.newContext({ viewport: { width: 1280, height: 860 } });
const page = await context.newPage();

console.log(`\n  target: ${APP.web}`);
console.log(`  account: ${APP.email}\n`);

await page.goto(`${APP.web}/login`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
await page.locator('input[type="email"], input[name="email"]').first().fill(APP.email);
await page.locator('input[type="password"], input[name="password"]').first().fill(APP.password);
await page.locator('button[type="submit"]').first().click();

console.log('  Email and password submitted.');
console.log('  >> Type the code in the browser window and continue. <<');
console.log(`  Waiting up to ${WAIT_MINUTES} minutes.\n`);

/**
 * Wait for a page that only a signed-in session can reach.
 *
 * "Not /login" is not that test: /mfa is not /login either, and the first
 * version of this banked the state while the code screen was still up, then
 * reported success. /policies is the same trap. So the condition names the
 * screens that mean "still signing in" and waits for anything else.
 */
const STILL_SIGNING_IN = /\/(login|mfa|two-factor|accept-policies|policies)(\/|$)/;

try {
  await page.waitForURL((u) => !STILL_SIGNING_IN.test(u.pathname), {
    timeout: WAIT_MINUTES * 60_000,
  });
} catch {
  console.error(`\n  Still at ${page.url()} — nothing was saved.`);
  console.error('  The window is left open so the page can be read. Ctrl+C to close.');
  await page.waitForTimeout(10 * 60_000);
  process.exit(1);
}

await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});
console.log(`  landed on ${page.url()}`);

/**
 * And prove it, rather than trusting the address bar. A session that cannot
 * fetch the signed-in member is no use to the capture, and finding that out
 * here costs seconds where finding it out mid-run costs the whole take.
 */
const token = await page.evaluate(() => {
  for (let i = 0; i < localStorage.length; i += 1) {
    const raw = localStorage.getItem(localStorage.key(i));
    if (!raw || !raw.includes('accessToken')) continue;
    const m = raw.match(/"accessToken":"([^"]+)"/);
    if (m) return m[1];
  }
  return null;
});
if (!token) {
  console.error('\n  Signed in, but no access token in storage. Nothing saved.');
  await browser.close();
  process.exit(1);
}
const probe = await page.request.get(`${APP.api}/api/members/me`, {
  headers: { Authorization: `Bearer ${token}` },
});
if (!probe.ok()) {
  console.error(`\n  Token rejected by the API (${probe.status()}). Nothing saved.`);
  await browser.close();
  process.exit(1);
}
const who = (await probe.json()).data ?? {};
console.log(`  verified as ${who.firstName} ${who.lastName}`);

mkdirSync(dirname(AUTH_STATE), { recursive: true });
await context.storageState({ path: AUTH_STATE });
console.log(`\n  session saved to ${AUTH_STATE}`);
console.log('  Capture runs are headless from here until it expires.\n');

await browser.close();
