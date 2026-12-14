import { Hono } from 'hono';
import { zValidator } from '@hono/zod-validator';
import { authMiddleware, requireRole, requireCapability, getAuth, ANY_SCOPE } from '../middleware/auth';
import { db } from '../db';
import { readCfImagesConfigOrNull } from '../media/service';
import { getAuthSecrets } from '../lib/auth-secrets';
import { successResponse } from '@kairos/utils';
import {
  updateMemberSchema,
  approveMemberSchema,
  assignRoleSchema,
  listMembersQuerySchema,
  createMemberSchema,
  upsertHealthRecordSchema,
  unguardedMinorsQuerySchema,
  reviewMinorSchema,
  setMembershipClassSchema,
  importMembersFormSchema,
  linkGuardianSchema,
} from './schemas';
import {
  listMembers,
  getMember,
  getMyProfile,
  updateMember,
  approveMember,
  assignRole,
  removeRole,
  getMemberRoles,
  deactivateMember,
  createMember,
  reactivateMember,
  importMembers,
  exportMembersCsv,
  listRoles,
  switchActiveBranch,
  getHealthRecord,
  upsertHealthRecord,
  listUnguardedMinors,
  listDormantMinors,
  reviewMinor,
  setMembershipClassCompleted,
  listGuardians,
  attachGuardian,
  detachGuardian,
  resetMemberMfa,
} from './service';
import { getMemberStats } from '../analytics/service';
import { getMemberFollowupHistory } from './followups-history-service';
import { extractRequestContext } from '../audit/context';

export const membersRouter = new Hono();

// All member routes require authentication
membersRouter.use('*', authMiddleware);

// ── Profile ────────────────────────────────────────────────

membersRouter.get('/me', async (c) => {
  const auth = getAuth(c);
  const profile = await getMyProfile(db, auth);
  return c.json(successResponse(profile));
});

// ── Members CRUD ───────────────────────────────────────────

/**
 * The directory answers every authenticated caller, but not with the same row.
 *
 * It used to carry `authMiddleware` and nothing else, and a row was the whole
 * contact record: email, phone, address, date of birth and all three emergency
 * contact fields. So a brand-new self-registered member could page their
 * branch's roll in full.
 *
 * A capability gate here closed that and took the mobile Community tab's
 * People segment with it — an ordinary member-facing browse on a tab every
 * user has, which displays nothing but an avatar, a name and a branch. So the
 * narrowing is by FIELD, not by access: `listMembers` serves the full record
 * to a caller holding one of the directory capabilities and
 * `MemberDirectoryCore` to everyone else, with the withheld fields absent
 * rather than null. The row-level branch narrowing and the minor redaction are
 * unchanged and still apply on top.
 *
 * What this endpoint now guarantees: a caller receives a field only if they
 * hold a grant that needs it, or the surface they are on displays it.
 *
 * The leader-facing directory screen — which does show contact details, and
 * offers approvals and exports — is a separate surface, gated client-side on
 * the same capability list (`apps/mobile/lib/capabilities.ts`).
 */
membersRouter.get('/', zValidator('query', listMembersQuerySchema), async (c) => {
  const auth = getAuth(c);
  const query = c.req.valid('query');
  const result = await listMembers(db, auth, query);
  return c.json(successResponse(result));
});

membersRouter.post('/', requireCapability('branch:write', ANY_SCOPE), zValidator('json', createMemberSchema), async (c) => {
  const auth = getAuth(c);
  const input = c.req.valid('json');
  const result = await createMember(db, input, auth);
  return c.json(successResponse(result, 'Member created'), 201);
});

// This route had no validator at all — the handler hand-rolled the only
// check there was (file present and not a string). zValidator now owns the
// upload's shape, and `importMembers` validates each CSV row against
// `importMemberRowSchema` before it reaches the insert.
membersRouter.post(
  '/import',
  requireCapability('branch:write', ANY_SCOPE),
  zValidator('form', importMembersFormSchema),
  async (c) => {
    const auth = getAuth(c);
    const { file } = c.req.valid('form');
    const text = await file.text();
    const result = await importMembers(db, text, auth);
    return c.json(successResponse(result, 'Import complete'), 201);
  },
);

membersRouter.get('/export', requireCapability('branch:write', ANY_SCOPE), async (c) => {
  const auth = getAuth(c);
  // extractRequestContext so the audit row carries the IP the file left to.
  const csv = await exportMembersCsv(db, auth, extractRequestContext(c));
  return new Response(csv, {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="members.csv"',
    },
  });
});

// ── Roles Catalog ──────────────────────────────────────────

// Scope-less on purpose, and one of the few places that is right: this is the
// static catalogue of role names, with no branch data in it at all. The caller
// needs it to populate a picker, and which branches they may then assign in is
// decided by `assignRole`, against the branch the grant names.
//
// Marked for the ANY_SCOPE pass, which makes the third argument required so
// that a deliberately unscoped check reads as one.
membersRouter.get('/roles', requireCapability('branch:rbac', ANY_SCOPE), async (c) => {
  const allRoles = await listRoles(db);
  return c.json(successResponse(allRoles));
});

// ── Safeguarding review ────────────────────────────────────
// Static path — must precede '/:id' so it isn't captured as an id.
membersRouter.get(
  '/safeguarding/unguarded-minors',
  zValidator('query', unguardedMinorsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listUnguardedMinors(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

// Task #4 Phase B — dormant minors review (SG Lead surface)
membersRouter.get(
  '/safeguarding/dormant-minors',
  zValidator('query', unguardedMinorsQuerySchema),
  async (c) => {
    const auth = getAuth(c);
    const result = await listDormantMinors(db, auth, c.req.valid('query'));
    return c.json(successResponse(result));
  },
);

membersRouter.post(
  '/safeguarding/dormant-minors/:id/review',
  zValidator('json', reviewMinorSchema),
  async (c) => {
    const auth = getAuth(c);
    const { decision } = c.req.valid('json');
    const result = await reviewMinor(db, auth, c.req.param('id'), decision);
    return c.json(successResponse(result));
  },
);

membersRouter.get('/:id', async (c) => {
  const auth = getAuth(c);
  const member = await getMember(db, c.req.param('id'), auth);
  return c.json(successResponse(member));
});

membersRouter.patch('/:id', zValidator('json', updateMemberSchema), async (c) => {
  const auth = getAuth(c);
  const member = await updateMember(
    db,
    c.req.param('id'),
    c.req.valid('json'),
    auth,
    extractRequestContext(c),
    readCfImagesConfigOrNull(c),
  );
  return c.json(successResponse(member));
});

membersRouter.patch('/:id/active-branch', async (c) => {
  const auth = getAuth(c);
  const result = await switchActiveBranch(db, auth, c.req.param('id'), getAuthSecrets(c));
  return c.json(successResponse(result, 'Active branch updated'));
});

membersRouter.delete('/:id', requireCapability('branch:write', ANY_SCOPE), async (c) => {
  const member = await deactivateMember(db, c.req.param('id')!, getAuth(c));
  return c.json(successResponse(member, 'Member deactivated'));
});

/**
 * Remove a member's second factor.
 *
 * `requireRole('admin')` and not a capability: this is a sharper power than
 * granting a role, so the branch-level grant holders who can do that should
 * not inherit it. See the service function for what else is true of it by
 * construction - the member is emailed, and it is audited either way.
 */
membersRouter.post('/:id/mfa-reset', requireRole('admin'), async (c) => {
  const result = await resetMemberMfa(
    db,
    getAuth(c),
    c.req.param('id')!,
    extractRequestContext(c),
  );
  return c.json(
    successResponse(
      result,
      result.hadFactor
        ? 'Two-step sign-in removed. They can sign in with their password and set it up again.'
        : 'This member did not have two-step sign-in set up.',
    ),
  );
});

membersRouter.post('/:id/reactivate', requireCapability('branch:write', ANY_SCOPE), async (c) => {
  const auth = getAuth(c);
  const member = await reactivateMember(db, c.req.param('id')!, auth);
  return c.json(successResponse(member, 'Member reactivated'));
});

membersRouter.get('/:id/stats', async (c) => {
  const auth = getAuth(c);
  const memberId = c.req.param('id');
  const stats = await getMemberStats(db, { ...auth, memberId });
  return c.json(successResponse(stats));
});

// ── Follow-up history (0046) ───────────────────────────────
//
// Unified timeline of every follow-up recorded for this member across
// fellowships + departments. Self-view always allowed; leader-view needs
// branch:write on the member's home branch. Enforcement lives in the
// service function.
membersRouter.get('/:id/followups', async (c) => {
  const auth = getAuth(c);
  const memberId = c.req.param('id');
  const history = await getMemberFollowupHistory(db, auth, memberId);
  return c.json(successResponse(history));
});

// ── Approval ───────────────────────────────────────────────

membersRouter.post('/:id/approve', requireCapability('signup:approve', ANY_SCOPE), zValidator('json', approveMemberSchema), async (c) => {
  const auth = getAuth(c);
  const { approved } = c.req.valid('json');
  const member = await approveMember(db, c.req.param('id'), approved, auth);
  return c.json(successResponse(member));
});

// ── Membership class (Task #33 P1) ─────────────────────────
// Stamp or clear the timestamp the member completed the 4-week class.
// `completedAt: null` clears. Branch-write gated; branch-narrowed in service.

membersRouter.post(
  '/:id/membership-class',
  requireCapability('branch:write', ANY_SCOPE),
  zValidator('json', setMembershipClassSchema),
  async (c) => {
    const auth = getAuth(c);
    const { completed, completedAt } = c.req.valid('json');
    const member = await setMembershipClassCompleted(
      db,
      c.req.param('id'),
      { completed, completedAt: completedAt ? new Date(completedAt) : null },
      auth,
    );
    return c.json(successResponse(member, completed ? 'Membership certified' : 'Membership cleared'));
  },
);

// ── Health Records (minor data protection) ────────────────

membersRouter.get('/:id/health-record', async (c) => {
  const auth = getAuth(c);
  const record = await getHealthRecord(db, c.req.param('id'), auth);
  return c.json(successResponse(record));
});

membersRouter.put('/:id/health-record', zValidator('json', upsertHealthRecordSchema), async (c) => {
  const auth = getAuth(c);
  const record = await upsertHealthRecord(db, c.req.param('id'), c.req.valid('json'), auth);
  return c.json(successResponse(record, 'Health record saved'));
});

// ── Roles ──────────────────────────────────────────────────

membersRouter.get('/:id/roles', async (c) => {
  const auth = getAuth(c);
  const roles = await getMemberRoles(db, c.req.param('id'), auth);
  return c.json(successResponse(roles));
});

// No route-level gate on either of these two. The authority depends on the
// branch the grant is scoped to, which for an assign is only known after the
// role row is read (its scope kind decides whether the branch in the body is
// even used) and for a revoke is only on the assignment row. A closure can see
// the URL and the body and nothing else, and gating on `auth.branchId` instead
// is the exact inversion this sweep exists to remove. The check lives in the
// service, as it does for the guardian routes below.
membersRouter.post('/:id/roles', zValidator('json', assignRoleSchema), async (c) => {
  const auth = getAuth(c);
  const assignment = await assignRole(db, c.req.param('id'), c.req.valid('json'), auth);
  return c.json(successResponse(assignment), 201);
});

membersRouter.delete('/:id/roles/:roleAssignmentId', async (c) => {
  const auth = getAuth(c);
  const result = await removeRole(db, c.req.param('id')!, c.req.param('roleAssignmentId')!, auth);
  return c.json(successResponse(result, 'Role removed'));
});

// ── Guardian links ─────────────────────────────────────────
//
// No `requireCapability` here on purpose. The capability is `safeguarding:write`
// scoped to the SUBJECT's home branch, and the subject's branch is only known
// after a database read — a route-level closure can only see the URL and body,
// and gating on `auth.branchId` instead is the exact mistake these services
// were just hardened against. The scoped check lives in the service, as it does
// for `reviewMinor` and `loadMemberForSafeguarding`.
//
// `extractRequestContext(c)` is threaded through so the audit row carries the
// actor's IP, user-agent and country.

// The read is gated in `listGuardians` on `safeguarding:read` over the
// SUBJECT's branch, with the same guardian bypass the health record uses, so a
// parent can see who else holds their child. The writes below take
// `safeguarding:write` and admit no guardian bypass.
membersRouter.get('/:id/guardians', async (c) => {
  const auth = getAuth(c);
  const links = await listGuardians(db, auth, c.req.param('id')!);
  return c.json(successResponse(links));
});

membersRouter.post('/:id/guardians', zValidator('json', linkGuardianSchema), async (c) => {
  const auth = getAuth(c);
  const link = await attachGuardian(
    db,
    auth,
    c.req.param('id')!,
    c.req.valid('json'),
    extractRequestContext(c),
  );
  return c.json(successResponse(link, 'Guardian linked'), 201);
});

membersRouter.delete('/:id/guardians/:guardianMemberId', async (c) => {
  const auth = getAuth(c);
  const result = await detachGuardian(
    db,
    auth,
    c.req.param('id')!,
    c.req.param('guardianMemberId')!,
    extractRequestContext(c),
  );
  return c.json(successResponse(result, 'Guardian removed'));
});
