import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, requireCapability, getAuth, branchIdFromBody, ANY_SCOPE } from '../middleware/auth';

const fellowshipScope = (c: import('hono').Context) => ({
  kind: 'fellowship' as const,
  id: c.req.param('id')!,
});
import { db } from '../db';
import { successResponse } from '@kairos/utils';
import {
  createFellowshipSchema,
  updateFellowshipSchema,
  createMeetingSchema,
  listMeetingsQuerySchema,
  updateMeetingSchema,
  addMemberSchema,
  recordAttendanceSchema,
  listFellowshipsQuerySchema,
  createJoinRequestSchema,
  reviewJoinRequestSchema,
  createFellowshipFollowupSchema,
  updateFellowshipFollowupSchema,
  listFellowshipFollowupsQuerySchema,
  overdueFellowshipFollowupsQuerySchema,
} from './schemas';
import {
  listFellowships,
  getFellowshipDetail,
  createFellowship,
  updateFellowship,
  deactivateFellowship,
  listFellowshipMembers,
  addFellowshipMember,
  removeFellowshipMember,
  listMeetings,
  getMeeting,
  createMeeting,
  updateMeeting,
  recordAttendance,
  getMeetingAttendance,
  getAttendanceSummary,
  getFellowshipStats,
  createJoinRequest,
  listJoinRequests,
  listMyJoinRequests,
  reviewJoinRequest,
  listFellowshipsForMap,
} from './service';
import {
  createFellowshipFollowup,
  listFellowshipFollowups,
  listFellowshipFollowupsForMember,
  listOverdueFellowshipFollowups,
  updateFellowshipFollowup,
} from './followups-service';

export const fellowshipsRouter = new Hono();

// All fellowship routes require authentication
fellowshipsRouter.use('*', authMiddleware);

// ── Fellowships CRUD ───────────────────────────────────────

fellowshipsRouter.get('/', zValidator('query', listFellowshipsQuerySchema), async (c) => {
  const auth = getAuth(c);
  const query = c.req.valid('query');
  const result = await listFellowships(db, auth, query);
  return c.json(successResponse(result));
});

fellowshipsRouter.get('/map', async (c) => {
  const auth = getAuth(c);
  const data = await listFellowshipsForMap(db, auth);
  return c.json(successResponse(data));
});

fellowshipsRouter.get('/:id', async (c) => {
  const auth = getAuth(c);
  const fellowship = await getFellowshipDetail(db, auth, c.req.param('id')!);
  return c.json(successResponse(fellowship));
});

fellowshipsRouter.post(
  '/',
  zValidator('json', createFellowshipSchema),
  requireCapability('branch:write', branchIdFromBody),
  async (c) => {
    const auth = getAuth(c);
    const fellowship = await createFellowship(db, auth, c.req.valid('json'));
    return c.json(successResponse(fellowship), 201);
  },
);

fellowshipsRouter.patch('/:id', requireCapability('branch:write', ANY_SCOPE), zValidator('json', updateFellowshipSchema), async (c) => {
  const auth = getAuth(c);
  const fellowship = await updateFellowship(db, auth, c.req.param('id')!, c.req.valid('json'));
  return c.json(successResponse(fellowship));
});

fellowshipsRouter.delete('/:id', requireCapability('branch:write', ANY_SCOPE), async (c) => {
  const auth = getAuth(c);
  const fellowship = await deactivateFellowship(db, auth, c.req.param('id')!);
  return c.json(successResponse(fellowship, 'Fellowship deactivated'));
});

// ── Fellowship Members ─────────────────────────────────────

fellowshipsRouter.get('/:id/members', async (c) => {
  const auth = getAuth(c);
  const members = await listFellowshipMembers(db, auth, c.req.param('id')!);
  return c.json(successResponse(members));
});

fellowshipsRouter.post('/:id/members', requireCapability('fellowship:write', fellowshipScope), zValidator('json', addMemberSchema), async (c) => {
  const auth = getAuth(c);
  const member = await addFellowshipMember(db, auth, c.req.param('id')!, c.req.valid('json'));
  return c.json(successResponse(member), 201);
});

fellowshipsRouter.delete('/:id/members/:memberId', requireCapability('fellowship:write', fellowshipScope), async (c) => {
  const auth = getAuth(c);
  const result = await removeFellowshipMember(db, auth, c.req.param('id')!, c.req.param('memberId')!);
  return c.json(successResponse(result, 'Member removed from fellowship'));
});

// ── Fellowship Meetings ────────────────────────────────────

fellowshipsRouter.get('/:id/meetings', zValidator('query', listMeetingsQuerySchema), async (c) => {
  const auth = getAuth(c);
  const meetings = await listMeetings(db, auth, c.req.param('id')!, c.req.valid('query'));
  return c.json(successResponse(meetings));
});

// One meeting, for the roll-call screen, which used to find it by scanning
// the whole meeting list.
fellowshipsRouter.get('/:id/meetings/:meetingId', async (c) => {
  const auth = getAuth(c);
  const meeting = await getMeeting(db, auth, c.req.param('id')!, c.req.param('meetingId')!);
  return c.json(successResponse(meeting));
});

fellowshipsRouter.post('/:id/meetings', requireCapability('fellowship:write', fellowshipScope), zValidator('json', createMeetingSchema), async (c) => {
  const auth = getAuth(c);
  const meeting = await createMeeting(db, auth, c.req.param('id')!, c.req.valid('json'));
  return c.json(successResponse(meeting), 201);
});

fellowshipsRouter.patch('/:id/meetings/:meetingId', requireCapability('fellowship:write', fellowshipScope), zValidator('json', updateMeetingSchema), async (c) => {
  const auth = getAuth(c);
  const meeting = await updateMeeting(db, auth, c.req.param('id')!, c.req.param('meetingId')!, c.req.valid('json'));
  return c.json(successResponse(meeting));
});

// ── Meeting Attendance ─────────────────────────────────────

fellowshipsRouter.post('/:id/meetings/:meetingId/attendance', requireCapability('fellowship:write', fellowshipScope), zValidator('json', recordAttendanceSchema), async (c) => {
  const auth = getAuth(c);
  const { records } = c.req.valid('json');
  await recordAttendance(db, auth, c.req.param('id')!, c.req.param('meetingId')!, records);
  return c.json(successResponse(null, 'Attendance recorded'));
});

fellowshipsRouter.get('/:id/meetings/:meetingId/attendance', async (c) => {
  const auth = getAuth(c);
  const attendance = await getMeetingAttendance(db, auth, c.req.param('id')!, c.req.param('meetingId')!);
  return c.json(successResponse(attendance));
});

fellowshipsRouter.get('/:id/attendance/summary', async (c) => {
  const auth = getAuth(c);
  const summary = await getAttendanceSummary(db, auth, c.req.param('id')!);
  return c.json(successResponse(summary));
});

fellowshipsRouter.get('/:id/stats', async (c) => {
  const auth = getAuth(c);
  const stats = await getFellowshipStats(db, auth, c.req.param('id')!);
  return c.json(successResponse(stats));
});

// ── Join Requests ──────────────────────────────────────────

// Declared before `/:id/join-requests` so "me" isn't captured as a fellowship
// id. The caller's own applications; the filter is their own member id.
fellowshipsRouter.get('/me/join-requests', async (c) => {
  const auth = getAuth(c);
  return c.json(successResponse(await listMyJoinRequests(db, auth)));
});


fellowshipsRouter.post('/:id/join-requests', zValidator('json', createJoinRequestSchema), async (c) => {
  const auth = getAuth(c);
  const request = await createJoinRequest(db, auth, c.req.param('id')!, c.req.valid('json'));
  return c.json(successResponse(request), 201);
});

fellowshipsRouter.get('/:id/join-requests', async (c) => {
  const auth = getAuth(c);
  const requests = await listJoinRequests(db, auth, c.req.param('id')!);
  return c.json(successResponse(requests));
});

fellowshipsRouter.patch('/:id/join-requests/:requestId', zValidator('json', reviewJoinRequestSchema), async (c) => {
  const auth = getAuth(c);
  const result = await reviewJoinRequest(
    db,
    auth,
    c.req.param('id')!,
    c.req.param('requestId')!,
    c.req.valid('json'),
  );
  return c.json(successResponse(result));
});

// ── Followups ──────────────────────────────────────────────

fellowshipsRouter.get(
  '/:id/followups',
  zValidator('query', listFellowshipFollowupsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const rows = await listFellowshipFollowups(
      db,
      auth,
      c.req.param('id')!,
      c.req.valid('query'),
    );
    return c.json(successResponse(rows));
  },
);

fellowshipsRouter.get(
  '/:id/followups/overdue',
  zValidator('query', overdueFellowshipFollowupsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const { days } = c.req.valid('query');
    const rows = await listOverdueFellowshipFollowups(db, auth, c.req.param('id')!, days);
    return c.json(successResponse(rows));
  },
);

fellowshipsRouter.get('/:id/members/:memberId/followups', async (c) => {
  const auth = getAuth(c);
  const rows = await listFellowshipFollowupsForMember(
    db,
    auth,
    c.req.param('id')!,
    c.req.param('memberId')!,
  );
  return c.json(successResponse(rows));
});

fellowshipsRouter.post(
  '/:id/members/:memberId/followups',
  requireCapability('fellowship:write', fellowshipScope),
  zValidator('json', createFellowshipFollowupSchema),
  async (c) => {
    const auth = getAuth(c);
    const created = await createFellowshipFollowup(
      db,
      auth,
      c.req.param('id')!,
      c.req.param('memberId')!,
      c.req.valid('json'),
    );
    return c.json(successResponse(created), 201);
  },
);

fellowshipsRouter.patch(
  '/:id/followups/:followupId',
  requireCapability('fellowship:write', fellowshipScope),
  zValidator('json', updateFellowshipFollowupSchema),
  async (c) => {
    const auth = getAuth(c);
    const updated = await updateFellowshipFollowup(
      db,
      auth,
      c.req.param('id')!,
      c.req.param('followupId')!,
      c.req.valid('json'),
    );
    return c.json(successResponse(updated));
  },
);

// There is no DELETE here, deliberately. A follow-up is a contact record and
// a welfare or safeguarding concern lives on one, so it is corrected through
// PATCH rather than destroyed. The route that used to be here let a fellowship
// leader erase a safeguarding concern outright, with no audit trail and no way
// to recover it. See docs/security/data-retention.md.
