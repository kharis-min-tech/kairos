/** Screenshots the docs site so theme changes can be judged rather than assumed. */
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { BUILD_DIR } from './config.mjs';

const BASE = process.env.DOCS_URL ?? 'http://localhost:5199';
const out = join(BUILD_DIR, 'docs-shots');
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ headless: true });
const ctx = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 2 });
const page = await ctx.newPage();
for (const [slug, path] of [['home', '/'], ['members', '/people/members'], ['attendance', '/gatherings/taking-attendance']]) {
  await page.goto(`${BASE}${path}`, { waitUntil: 'networkidle', timeout: 60_000 });
  await page.waitForTimeout(1200);
  await page.screenshot({ path: join(out, `${slug}.png`), fullPage: slug === 'home' });
  console.log(`${slug} -> ${page.url()}`);
}
await ctx.close(); await browser.close();
