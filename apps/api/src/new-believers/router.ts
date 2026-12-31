import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, requireCapability, getAuth, ANY_SCOPE } from '../middleware/auth';
import { db } from '../db';
import { successResponse } from '@kairos/utils';
import {
  createEnrollmentSchema,
  updateEnrollmentSchema,
  listEnrollmentsQuerySchema,
  createSessionSchema,
  updateSessionSchema,
  recordAttendanceSchema,
  listSessionsQuerySchema,
  bulkAdvanceSchema,
  healthQuerySchema,
  createMentorFollowupSchema,
  updateMentorFollowupSchema,
  removeEnrollmentSchema,
} from './schemas';
import {
  listEnrollments,
  getEnrollment,
  createEnrollment,
  updateEnrollment,
  removeFromPipeline,
  bulkAdvance,
  listSessions,
  getSession,
  createSession,
  updateSession,
  recordSessionAttendance,
  getSessionAttendance,
  getHealthSummary,
  listMentorFollowups,
  createMentorFollowup,
  updateMentorFollowup,
  getNewBelieverHats,
} from './service';

export const newBelieversRouter = new Hono();

// All routes require authentication
newBelieversRouter.use('*', authMiddleware);

// ── Health (programme-health insights strip) ───────────────
// Static path must sit ABOVE any future `/:id` route per apps/api/CLAUDE.md.

newBelieversRouter.get(
  '/health',
  zValidator('query', healthQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await getHealthSummary(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

// ── Caller "hats" — drives /new-believers page mode (Kanban vs tabs) ──

newBelieversRouter.get('/me', async (c) => {
  const auth = getAuth(c);
  // Without a branch the answer is empty. Admins without a branch get a flag-only payload.
  if (!auth.branchId) {
    return c.json(
      successResponse({
        isNbLeader: false,
        hasTeacherRole: false,
        taughtEnrollmentIds: [] as string[],
        mentoredEnrollmentIds: [] as string[],
        ownEnrollmentIds: [] as string[],
      }),
    );
  }
  const hats = await getNewBelieverHats(db, auth, auth.branchId);
  return c.json(successResponse(hats));
});

// ── Enrollments ────────────────────────────────────────────

newBelieversRouter.get(
  '/enrollments',
  zValidator('query', listEnrollmentsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const query = c.req.valid('query');
    const result = await listEnrollments(db, auth, query);
    return c.json(successResponse(result));
  }
);

newBelieversRouter.get('/enrollments/alerts', async (c) => {
  const auth = getAuth(c);
  // Reuse listEnrollments with stale=true to surface at-risk members
  const result = await listEnrollments(db, auth, {
    stale: true,
    page: 1,
    limit: 100,
  });
  return c.json(successResponse(result));
});

newBelieversRouter.post(
  '/enrollments/bulk-advance',
  zValidator('json', bulkAdvanceSchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await bulkAdvance(db, auth, c.req.valid('json'));
    return c.json(successResponse(result));
  }
);

newBelieversRouter.get('/enrollments/:id', async (c) => {
  const auth = getAuth(c);
  const enrollment = await getEnrollment(db, auth, c.req.param('id')!);
  return c.json(successResponse(enrollment));
});

newBelieversRouter.post(
  '/enrollments',
  requireCapability('branch:write', ANY_SCOPE),
  zValidator('json', createEnrollmentSchema),
  async (c) => {
    const auth = getAuth(c);
    const enrollment = await createEnrollment(db, auth, c.req.valid('json'));
    return c.json(successResponse(enrollment), 201);
  }
);

newBelieversRouter.patch(
  '/enrollments/:id',
  zValidator('json', updateEnrollmentSchema),
  async (c) => {
    const auth = getAuth(c);
    const enrollment = await updateEnrollment(db, auth, c.req.param('id')!, c.req.valid('json'));
    return c.json(successResponse(enrollment));
  }
);

newBelieversRouter.post(
  '/enrollments/:id/remove',
  zValidator('json', removeEnrollmentSchema),
  async (c) => {
    const auth = getAuth(c);
    const enrollment = await removeFromPipeline(
      db,
      auth,
      c.req.param('id')!,
      c.req.valid('json'),
    );
    return c.json(successResponse(enrollment));
  }
);

// ── Sessions ───────────────────────────────────────────────

newBelieversRouter.get(
  '/sessions',
  zValidator('query', listSessionsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const query = c.req.valid('query');
    const sessions = await listSessions(db, auth, query);
    return c.json(successResponse(sessions));
  }
);

newBelieversRouter.post(
  '/sessions',
  zValidator('json', createSessionSchema),
  async (c) => {
    const auth = getAuth(c);
    const session = await createSession(db, auth, c.req.valid('json'));
    return c.json(successResponse(session), 201);
  }
);

newBelieversRouter.patch(
  '/sessions/:id',
  zValidator('json', updateSessionSchema),
  async (c) => {
    const auth = getAuth(c);
    const session = await updateSession(db, auth, c.req.param('id')!, c.req.valid('json'));
    return c.json(successResponse(session));
  }
);

// One session, for the session-detail screen, which used to find it by
// scanning the whole session list.
newBelieversRouter.get('/sessions/:id', async (c) => {
  const auth = getAuth(c);
  const session = await getSession(db, auth, c.req.param('id')!);
  return c.json(successResponse(session));
});

// ── Attendance ─────────────────────────────────────────────

newBelieversRouter.get('/sessions/:sessionId/attendance', async (c) => {
  const auth = getAuth(c);
  const attendance = await getSessionAttendance(db, auth, c.req.param('sessionId')!);
  return c.json(successResponse(attendance));
});

newBelieversRouter.post(
  '/sessions/:sessionId/attendance',
  zValidator('json', recordAttendanceSchema),
  async (c) => {
    const auth = getAuth(c);
    const { records } = c.req.valid('json');
    const result = await recordSessionAttendance(db, auth, c.req.param('sessionId')!, records);
    return c.json(successResponse(result, 'Attendance recorded'));
  }
);

// ── Mentor follow-ups (nested under enrollment) ───────────

newBelieversRouter.get('/enrollments/:id/mentor-followups', async (c) => {
  const auth = getAuth(c);
  const rows = await listMentorFollowups(db, auth, c.req.param('id')!);
  return c.json(successResponse(rows));
});

newBelieversRouter.post(
  '/enrollments/:id/mentor-followups',
  zValidator('json', createMentorFollowupSchema),
  async (c) => {
    const auth = getAuth(c);
    const row = await createMentorFollowup(db, auth, c.req.param('id')!, c.req.valid('json'));
    return c.json(successResponse(row), 201);
  },
);

// No DELETE. No follow-up in this system is deletable, in any table, by
// anybody (12/12/2026) — the fellowship and department routes went in the same
// change. This is the correction path that replaces it.
newBelieversRouter.patch(
  '/mentor-followups/:id',
  zValidator('json', updateMentorFollowupSchema),
  async (c) => {
    const auth = getAuth(c);
    const row = await updateMentorFollowup(db, auth, c.req.param('id')!, c.req.valid('json'));
    return c.json(successResponse(row));
  },
);
