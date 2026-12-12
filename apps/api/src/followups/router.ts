import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, getAuth } from '../middleware/auth';
import { db } from '../db';
import { successResponse } from '@kairos/utils';
import {
  createBranchFollowupSchema,
  updateBranchFollowupSchema,
  followupQueueQuerySchema,
} from './schemas';
import {
  createBranchFollowup,
  updateBranchFollowup,
  listFirstTimersNeedingFollowup,
  listMembersWithoutGroup,
  listDueFollowups,
} from './service';

/**
 * Cross-cutting follow-up surface. Fellowship- and department-context writes
 * stay on their own module routes, where the context is implicit in the route
 * you called; this router owns the branch context and the queues of people who
 * need a follow-up but belong to no group.
 *
 * Scope is enforced inside the service against the SUBJECT's branch rather than
 * the caller's, so an admin acting across branches files the record in the
 * right place.
 */
export const followupsRouter = new Hono();

followupsRouter.use('*', authMiddleware);

// Static paths before anything parameterised.
followupsRouter.get(
  '/queues/first-timers',
  zValidator('query', followupQueueQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const rows = await listFirstTimersNeedingFollowup(db, auth, c.req.valid('query'));
    return c.json(successResponse(rows));
  },
);

followupsRouter.get(
  '/queues/no-group',
  zValidator('query', followupQueueQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const rows = await listMembersWithoutGroup(db, auth, c.req.valid('query'));
    return c.json(successResponse(rows));
  },
);

followupsRouter.get('/due', zValidator('query', followupQueueQuerySchema), async (c) => {
  const auth = getAuth(c);
  const rows = await listDueFollowups(db, auth, c.req.valid('query'));
  return c.json(successResponse(rows));
});

followupsRouter.post('/', zValidator('json', createBranchFollowupSchema), async (c) => {
  const auth = getAuth(c);
  const created = await createBranchFollowup(db, auth, c.req.valid('json'));
  return c.json(successResponse(created), 201);
});

/**
 * Correct a branch follow-up. There is no DELETE counterpart on this router
 * and there will not be one: a follow-up is a contact record, a welfare or
 * safeguarding concern lives on one, and the decision of 12/12/2026 is that
 * these are corrected rather than destroyed. The fellowship and department
 * delete routes were removed in the same change.
 *
 * No `requireCapability` gate here, matching the POST above: the branch this
 * targets is a property of the stored row, not of the request, so the check
 * runs inside the service once the row is loaded. A gate reading the body
 * would be checking a branch the caller chose.
 */
followupsRouter.patch('/:id', zValidator('json', updateBranchFollowupSchema), async (c) => {
  const auth = getAuth(c);
  const updated = await updateBranchFollowup(db, auth, c.req.param('id')!, c.req.valid('json'));
  return c.json(successResponse(updated));
});
