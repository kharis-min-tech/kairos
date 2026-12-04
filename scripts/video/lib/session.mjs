/**
 * Signing in, once.
 *
 * The app re-prompts for policy acceptance whenever a live policy version is
 * newer than the one a member accepted. A fresh seed always triggers it: the
 * seed records v1.0 while the running config publishes 2026-11-v2, and two
 * policies (acceptable use, admin confidentiality) have never been accepted at
 * all. So every capture run would otherwise open on the policy gate.
 *
 * Acceptance goes through the API rather than the gate's UI. The controls on
 * that screen are custom components, not plain checkboxes, and a capture
 * harness that depends on the internals of a widget breaks the first time the
 * widget is restyled. The API contract is the stable surface. The gate screen
 * is still filmed for the governance beat, deliberately and on its own.
 */
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { APP, BUILD_DIR } from '../config.mjs';

export const AUTH_STATE = join(BUILD_DIR, 'auth.json');

/**
 * Whether the banked session still works.
 *
 * This used to trust the file's age, which is not the same question. An access
 * token expires on its own schedule, so a state file written well inside any
 * age window can still be dead. When it is, the app renders but every data
 * call returns 401, and the recording captures a UI full of empty and error
 * panels: footage that looks plausible in the build log and is unusable.
 *
 * So ask the server instead of the clock.
 */
export async function authIsLive(browser) {
  if (!existsSync(AUTH_STATE)) return false;
  const context = await browser.newContext({ storageState: AUTH_STATE });
  try {
    const page = await context.newPage();
    /**
     * Land on a page that needs a session, not on /login.
     *
     * The banked access token lives fifteen minutes. /login never exercises
     * it, so this used to read the stored token, find it stale and declare
     * the whole session dead — which against a target with MFA means the run
     * stops and somebody has to type a code again. Loading an authenticated
     * page lets the app spend its refresh token first, so a mint lasts as
     * long as that refresh token rather than a quarter of an hour.
     */
    await page.goto(`${APP.web}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    await page.waitForLoadState('networkidle', { timeout: 20_000 }).catch(() => {});

    const token = await accessToken(page);
    if (!token) return false;
    const res = await page.request.get(`${APP.api}/api/members/me`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok()) return false;

    // Keep whatever the refresh produced, or the next run starts from the
    // same stale token and refreshes all over again.
    await context.storageState({ path: AUTH_STATE }).catch(() => {});
    return true;
  } catch {
    return false;
  } finally {
    await context.close().catch(() => {});
  }
}

/** Age of the banked state, for logging only. Never a liveness signal. */
export function authAgeMinutes() {
  return existsSync(AUTH_STATE) ? (Date.now() - statSync(AUTH_STATE).mtimeMs) / 60000 : Infinity;
}

/** Pulls the access token out of the persisted auth store. Searches for the
 *  field rather than assuming the store's shape, so a zustand version bump
 *  does not silently break capture. */
async function accessToken(page) {
  return page.evaluate(() => {
    const raw = localStorage.getItem('kairos-auth');
    if (!raw) return null;
    const find = (o) => {
      if (!o || typeof o !== 'object') return null;
      if (typeof o.accessToken === 'string') return o.accessToken;
      for (const v of Object.values(o)) {
        const hit = find(v);
        if (hit) return hit;
      }
      return null;
    };
    try { return find(JSON.parse(raw)); } catch { return null; }
  });
}

/** Grants every outstanding required consent. Returns what it accepted. */
export async function ensureConsent(page) {
  const token = await accessToken(page);
  if (!token) throw new Error('No access token in localStorage; sign-in did not complete.');
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const res = await page.request.get(`${APP.api}/api/me/consent`, { headers });
  if (!res.ok()) throw new Error(`GET /api/me/consent -> ${res.status()}`);
  const { data } = await res.json();

  const outstanding = (data.statuses ?? []).filter((s) => s.required && s.needsAccept);
  for (const s of outstanding) {
    const post = await page.request.post(`${APP.api}/api/me/consent`, {
      headers,
      data: { consentType: s.consentType, granted: true },
    });
    if (!post.ok()) throw new Error(`POST consent ${s.consentType} -> ${post.status()} ${await post.text()}`);
  }
  return outstanding.map((s) => s.consentType);
}

/** Drives the real login form, clears the policy gate, lands on the app. */
export async function signIn(page) {
  await page.goto(`${APP.web}/login`, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.locator('input[type="email"], input[name="email"]').first().fill(APP.email);
  await page.locator('input[type="password"], input[name="password"]').first().fill(APP.password);
  await page.locator('button[type="submit"]').first().click();

  await page.waitForURL((u) => !u.pathname.endsWith('/login'), { timeout: 60_000 });
  const accepted = await ensureConsent(page);

  await page.goto(`${APP.web}/dashboard`, { waitUntil: 'networkidle', timeout: 60_000 });
  return { url: page.url(), accepted };
}

/** Signs in on a throwaway context and banks the storage state for reuse. */
export async function mintAuthState(browser, contextOptions = {}) {
  mkdirSync(BUILD_DIR, { recursive: true });
  const context = await browser.newContext(contextOptions);
  const page = await context.newPage();
  try {
    const result = await signIn(page);
    await context.storageState({ path: AUTH_STATE });
    return result;
  } finally {
    await context.close();
  }
}
