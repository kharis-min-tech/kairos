import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import {
  authMiddleware,
  requireCapability,
  getAuth,
  branchIdFromBody,
  branchIdFromQuery,
} from '../middleware/auth';
import { db } from '../db';
import { successResponse } from '@kairos/utils';
import {
  backfillCandidatesQuerySchema,
  backfillMatchSchema,
  backfillRecordSchema,
} from './schemas';
import { listBackfillCandidates, matchBackfillLines, recordBackfill } from './service';

/**
 * `/api/backfill` — recording class completions that predate Kairos.
 *
 * Every route takes `branchId` explicitly and `requireCapability` is bound to
 * it, so a grant is checked against the branch being written rather than the
 * branch the caller happens to be standing in. The service re-checks with
 * `branchIdsWithCapability`, which is not redundant: the middleware guards the
 * route and the service guards the function, and only the second survives
 * someone calling the service from somewhere else.
 */
export const backfillRouter = new Hono();
backfillRouter.use('*', authMiddleware);

backfillRouter.get(
  '/candidates',
  zValidator('query', backfillCandidatesQuerySchema),
  requireCapability('branch:write', branchIdFromQuery),
  async (c) => {
    const auth = getAuth(c);
    const result = await listBackfillCandidates(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

backfillRouter.post(
  '/match',
  zValidator('json', backfillMatchSchema),
  requireCapability('branch:write', branchIdFromBody),
  async (c) => {
    const auth = getAuth(c);
    const result = await matchBackfillLines(db, auth, c.req.valid('json'));
    return c.json(successResponse(result));
  },
);

backfillRouter.post(
  '/record',
  zValidator('json', backfillRecordSchema),
  requireCapability('branch:write', branchIdFromBody),
  async (c) => {
    const auth = getAuth(c);
    const result = await recordBackfill(db, auth, c.req.valid('json'));
    const noun = result.recorded === 1 ? 'completion' : 'completions';
    return c.json(successResponse(result, `${result.recorded} ${noun} recorded`));
  },
);
