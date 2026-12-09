import { Hono } from 'hono';
import { authMiddleware, requireCapability, getAuth } from '../middleware/auth';
import { db } from '../db';
import { successResponse } from '@kairos/utils';
import { getAdminStats, getBranchStats, getMemberStats, getFellowshipStats } from './service';

export const analyticsRouter = new Hono();

analyticsRouter.use('*', authMiddleware);

// Branch-tier reads are gated here rather than in the service, which is where
// the other modules put a check that names no entity in the URL. `/branch` and
// `/fellowship` resolve their branch from the caller's own token, so the scope
// is the caller's branch by construction and the closure can say so.
//
// Both endpoints previously had NO authorization of any kind: `getAdminStats`
// throws for non-admins, but `getBranchStats` and `getFellowshipStats` only
// read a branch id off the auth context and returned it. So any signed-in
// member could pull their branch's roll breakdown, fellowship and meeting
// counts, PENDING-APPROVAL count and an 8-week attendance trend.
const requireBranchRead = requireCapability('branch:read', (c) => {
  const auth = getAuth(c);
  const branchId = auth.scope?.kind === 'branch' ? auth.scope.id : auth.branchId;
  return branchId ? { kind: 'branch', id: branchId } : null;
});

// GET /api/analytics/admin — Church-wide stats (admin only)
analyticsRouter.get('/admin', async (c) => {
  const auth = getAuth(c);
  const stats = await getAdminStats(db, auth);
  return c.json(successResponse(stats));
});

// GET /api/analytics/branch — Branch stats (pastor/leader dashboard)
analyticsRouter.get('/branch', requireBranchRead, async (c) => {
  const auth = getAuth(c);
  const stats = await getBranchStats(db, auth);
  return c.json(successResponse(stats));
});

// GET /api/analytics/fellowship — Fellowship stats (fellowship page summary)
analyticsRouter.get('/fellowship', requireBranchRead, async (c) => {
  const auth = getAuth(c);
  const stats = await getFellowshipStats(db, auth);
  return c.json(successResponse(stats));
});

// GET /api/analytics/member — Personal stats (member dashboard)
analyticsRouter.get('/member', async (c) => {
  const auth = getAuth(c);
  const stats = await getMemberStats(db, auth);
  return c.json(successResponse(stats));
});
