import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, getAuth } from '../middleware/auth';
import { db } from '../db';
import { extractRequestContext } from '../audit/context';
import { successResponse } from '@kairos/utils';
import {
  submitFormSchema,
  memberSearchQuerySchema,
  listSubmissionsQuerySchema,
  listMySubmissionsQuerySchema,
  updateSubmissionSchema,
  exportSubmissionsQuerySchema,
  archiveAttendeesSchema,
  listDormantQuerySchema,
} from './schemas';
import {
  submitForm,
  searchMembers,
  listSubmissions,
  listMySubmissions,
  getSubmission,
  updateSubmission,
  exportSubmissionsToCSV,
  listDormantAttendees,
  archiveAttendees,
  listDormantVisitors,
  archiveVisitors,
  getMyFormsCapabilities,
} from './service';

export const formsRouter = new Hono();

formsRouter.use('*', authMiddleware);

// ── Static routes (declared BEFORE any /:id-style param) ────

// Caller capabilities — drives /forms landing + /forms/submissions filter gating.
formsRouter.get('/me/capabilities', async (c) => {
  const auth = getAuth(c);
  const result = await getMyFormsCapabilities(db, auth);
  return c.json(successResponse(result));
});

// Caller's own submissions — their personal paper trail across all branches.
// No visibility gate: this is `submittedBy = auth.memberId`, not a review surface.
formsRouter.get(
  '/me/submissions',
  zValidator('query', listMySubmissionsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listMySubmissions(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

// Member typeahead for the altar-call search-and-select. Any logged-in member.
formsRouter.get(
  '/member-search',
  zValidator('query', memberSearchQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await searchMembers(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

// Submissions list — leader+ (enforced in service).
formsRouter.get(
  '/submissions',
  zValidator('query', listSubmissionsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listSubmissions(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

// CSV export — must precede /submissions/:id. leader+.
formsRouter.get(
  '/submissions/export',
  zValidator('query', exportSubmissionsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const csv = await exportSubmissionsToCSV(
      db,
      auth,
      c.req.valid('query'),
      extractRequestContext(c),
    );
    const formType = c.req.valid('query').formType;
    c.header('Content-Type', 'text/csv');
    c.header('Content-Disposition', `attachment; filename="forms-${formType}-export.csv"`);
    return c.body(csv);
  },
);

formsRouter.get('/submissions/:id', async (c) => {
  const auth = getAuth(c);
  const result = await getSubmission(db, auth, c.req.param('id')!);
  return c.json(successResponse(result));
});

formsRouter.patch(
  '/submissions/:id',
  zValidator('json', updateSubmissionSchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await updateSubmission(db, auth, c.req.param('id')!, c.req.valid('json'));
    return c.json(successResponse(result));
  },
);

// ── Dormant attendee lifecycle ─────────────────────────────

formsRouter.get(
  '/attendees/dormant',
  zValidator('query', listDormantQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listDormantAttendees(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

formsRouter.post(
  '/attendees/archive',
  zValidator('json', archiveAttendeesSchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await archiveAttendees(db, auth, c.req.valid('json'));
    return c.json(successResponse(result));
  },
);

// ── Dormant visitor lifecycle (#4 Phase A) ─────────────────

formsRouter.get(
  '/visitors/dormant',
  zValidator('query', listDormantQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listDormantVisitors(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

formsRouter.post(
  '/visitors/archive',
  zValidator('json', archiveAttendeesSchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await archiveVisitors(db, auth, c.req.valid('json'));
    return c.json(successResponse(result));
  },
);

// ── Submit (dynamic :formType param sits last) ─────────────

formsRouter.post(
  '/:formType/submit',
  zValidator('json', submitFormSchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await submitForm(db, auth, c.req.param('formType')!, c.req.valid('json'));
    return c.json(successResponse(result), 201);
  },
);
