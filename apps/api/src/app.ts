import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { errorHandler } from './middleware/error-handler';
import { loggingMiddleware } from './middleware/logging';
import { consentGateMiddleware } from './middleware/consent-gate';
import { authRouter } from './auth/router';
import { oauthServerRouter } from './oauth-server/router';
import { branchesRouter } from './branches/router';
import { membersRouter } from './members/router';
import { fellowshipsRouter } from './fellowships/router';
import { departmentsRouter } from './departments/router';
import { analyticsRouter } from './analytics/router';
import { reportsRouter } from './reports/router';
import { newBelieversRouter } from './new-believers/router';
import { membershipRouter } from './membership/router';
import { backfillRouter } from './backfill/router';
import outreachRouter from './outreach/router';
import soulsRouter from './outreach/souls-router';
import { meRouter } from './me/router';
import { followupsRouter } from './followups/router';
import { formsRouter } from './forms/router';
import { attendanceRouter } from './attendance/router';
import { mediaRouter } from './media/router';
import { giftAidRouter, publicGiftAidRouter } from './gift-aid/router';
import { publicPilotInterestRouter } from './pilot-interest/router';
import { db } from './db';
import { successResponse } from '@kairos/utils';
import { branches, regions } from '@kairos/database';
import { eq } from 'drizzle-orm';

export function createApp() {
  const app = new Hono();

  // Global middleware — logging runs FIRST so request entry/exit is captured
  // even on auth failures. It also seeds the AsyncLocalStorage context that
  // every subsequent `logger.*` call inherits (requestId, method, path).
  app.use('*', loggingMiddleware);
  app.use('*', cors({
    origin: (origin) => {
      if (origin && /^http:\/\/localhost:\d+$/.test(origin)) return origin;
      return 'http://localhost:3002';
    },
    credentials: true,
  }));

  // Security headers on every API response. `Referrer-Policy` is named by DPIA
  // risk R5; `X-Content-Type-Options` is here because the CSV export routes
  // serve attacker-influenced content (member names, form answers) as
  // text/csv, and a sniffing browser that decides it is HTML would execute it.
  app.use('*', async (c, next) => {
    await next();
    c.header('Referrer-Policy', 'no-referrer');
    c.header('X-Content-Type-Options', 'nosniff');
  });

  // Health check
  app.get('/health', (c) => c.json({ status: 'ok', timestamp: new Date().toISOString() }));

  // Public routes (no auth required)
  app.get('/api/public/branches', async (c) => {
    const rows = await db
      .select({ id: branches.id, branchName: branches.branchName, regionName: regions.regionName })
      .from(branches)
      .innerJoin(regions, eq(branches.regionId, regions.id))
      .where(eq(branches.isActive, true))
      .orderBy(branches.branchName);
    return c.json(successResponse(rows));
  });

  // Gift Aid: the public declaration form. Mounted BEFORE the consent gate
  // because the people it serves have no Kairos account and so can owe no
  // policy acceptance.
  app.route('/api/public/gift-aid', publicGiftAidRouter);

  // The pilot sign-up, for the same reason: every branch leader answering it
  // is doing so before anyone at their branch has an account.
  app.route('/api/public/pilot-interest', publicPilotInterestRouter);

  // Consent gate — 403s any /api/* request from a user who owes a required
  // policy acceptance (with an allowlist for the consent flow + GDPR
  // escape hatches). Client-side, the dashboard layout also redirects to
  // /accept-policies; this middleware is the belt-and-braces server-side
  // enforcement so direct API calls can't bypass the policy screen.
  app.use('/api/*', consentGateMiddleware);

  // Module routers
  app.route('/api/auth', authRouter);
  // Kairos as an OAuth2 / OIDC authorization server (Better-Auth Phase 2).
  app.route('/api/oauth', oauthServerRouter);
  app.route('/api/branches', branchesRouter);
  app.route('/api/members', membersRouter);
  app.route('/api/fellowships', fellowshipsRouter);
  app.route('/api/departments', departmentsRouter);
  app.route('/api/analytics', analyticsRouter);
  app.route('/api/reports', reportsRouter);
  app.route('/api/new-believers', newBelieversRouter);
  app.route('/api/membership', membershipRouter);
  app.route('/api/backfill', backfillRouter);
  app.route('/api/outreach', outreachRouter);
  app.route('/api/souls', soulsRouter);
  app.route('/api/me', meRouter);
  app.route('/api/followups', followupsRouter);
  app.route('/api/forms', formsRouter);
  app.route('/api/attendance', attendanceRouter);
  app.route('/api/media', mediaRouter);
  app.route('/api/gift-aid', giftAidRouter);

  // Error handler
  app.onError(errorHandler);

  return app;
}
