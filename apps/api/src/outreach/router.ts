import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { db } from '../db';
import { authMiddleware } from '../middleware/auth';
import type { AuthContext } from '@kairos/types';
import {
  createProgramSchema,
  updateProgramSchema,
  listProgramsQuerySchema,
  registerWorkerSchema,
} from './schemas';
import {
  createProgram,
  listPrograms,
  getProgram,
  updateProgram,
  registerWorker,
} from './service';
import dashboardRouter from './dashboard-router';

type Variables = {
  auth: AuthContext;
};

const app = new Hono<{ Variables: Variables }>();

// Apply auth middleware to all routes
app.use('*', authMiddleware);

// Mount dashboard routes
app.route('/dashboard', dashboardRouter);

/**
 * POST /api/outreach/programs
 * Create a new outreach program
 *
 * The gate is in the service, not here, because who may create a programme
 * depends on the branch and group named in the BODY: branch leadership over
 * that branch, or the lead of the fellowship or department the programme is
 * attributed to. See `enforceProgramWrite`.
 *
 * What used to be here was
 *     if (!['admin', 'pastor', 'leader'].includes(effectiveRole)) -> 403
 * and `effectiveRole` is only ever 'admin' or 'member'. 'member' was not in
 * the list, so every Main Pastor, branch admin and fellowship leader was
 * refused and only a platform admin could create a programme. It also
 * returned a bare `{ error }` rather than going through the error handler.
 */
app.post(
  '/programs',
  zValidator('json', createProgramSchema),
  async (c) => {
    const auth = c.get('auth');
    const input = c.req.valid('json');

    const program = await createProgram(db, input, auth);
    return c.json({ success: true, data: program }, 201);
  }
);

/**
 * GET /api/outreach/programs
 * List outreach programs with pagination and filters
 */
app.get(
  '/programs',
  zValidator('query', listProgramsQuerySchema),
  async (c) => {
    const auth = c.get('auth');
    const query = c.req.valid('query');
    

    const result = await listPrograms(db, auth, query);
    return c.json({ success: true, data: { data: result.data, meta: result.meta } });
  }
);

/**
 * GET /api/outreach/programs/:id
 * Get a single outreach program with details
 */
app.get('/programs/:id', async (c) => {
  const auth = c.get('auth');
  const programId = c.req.param('id');

  const program = await getProgram(db, programId, auth);
  return c.json({ success: true, data: program });
});

/**
 * PUT /api/outreach/programs/:id
 * Update an outreach program
 * Requires: Admin, Pastor, or Coordinator
 */
app.put(
  '/programs/:id',
  zValidator('json', updateProgramSchema),
  async (c) => {
    const auth = c.get('auth');
    const programId = c.req.param('id');
    const input = c.req.valid('json');

    const program = await updateProgram(db, programId, input, auth);
    return c.json({ success: true, data: program });
  }
);

/**
 * POST /api/outreach/programs/:id/participants
 * Register a worker for an outreach program
 */
app.post(
  '/programs/:id/participants',
  zValidator('json', registerWorkerSchema),
  async (c) => {
    const auth = c.get('auth');
    const programId = c.req.param('id');
    const input = c.req.valid('json');

    const result = await registerWorker(db, programId, input, auth);
    return c.json({ success: true, data: result }, 201);
  }
);

export default app;
