import { and, desc, eq, inArray, isNotNull, lte, or, sql } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import {
  fellowships,
  branches,
  branchDepartments,
  departments,
  members,
  consentRecords,
  fellowshipMembers,
  departmentMembers,
  serviceAttendance,
  services,
  fellowshipMeetings,
  fellowshipMeetingAttendance,
  newBelieverEnrollments,
  formSubmissions,
  notificationPreferences,
  fellowshipJoinRequests,
  departmentJoinRequests,
  memberFollowups,
  memberFollowupAssignments,
  mentorFollowups,
  souls,
  memberGuardians,
} from '@kairos/database';
import { isMinorMember, MINOR_AGE_THRESHOLD } from '@kairos/types';
import type {
  AuthContext,
  MeActivityItem,
  MeApprovalItem,
  MeFollowupItem,
  MeLeadershipResponse,
} from '@kairos/types';
import {
  verifyPassword,
  UnauthorizedError,
  NotFoundError,
  ValidationError,
  ConflictError,
} from '@kairos/utils';
import { randomTokenHex, logger } from '@kairos/utils';
import { authHasCapability } from '../lib/grants';
import { isLiveAssignment } from '../lib/followup-tier';
import { FunctionalRole, roleRevealsOthersData, type Grant } from '@kairos/types';

/**
 * The branches this caller holds a given functional role over, from their
 * live grants.
 *
 * Replaces reading `auth.branchSystemAdminBranchIds` /
 * `auth.branchDataAdminBranchIds`, which are JWT claims minted at login and
 * never re-resolved — the one piece of authority in the system that could be
 * stale while `auth.grants` beside it was fresh.
 */
function branchIdsForRole(
  auth: AuthContext & { grants?: readonly Grant[] },
  role: FunctionalRole,
): string[] {
  const ids = new Set<string>();
  for (const g of auth.grants ?? []) {
    if (g.role === role && g.scope.kind === 'branch') ids.add(g.scope.id);
  }
  return [...ids];
}
import { deleteStoredImage, type CfImagesConfig } from '../media/service';
import { recordAuditEvent, type RequestContext } from '../audit/service';
import { AuditAction, AuditOutcome } from '@kairos/types';
import { createMemberShell } from '../lib/member-shell';

/**
 * Build the caller's leadership footprint:
 *   - branch-admin authority arrays (echoed from AuthContext)
 *   - fellowships where the caller is the leader / co-leader
 *   - branch-departments where the caller is the lead / deputy
 *
 * The fellowships + departments queries are restricted to active rows so the
 * caller doesn't see entities they used to lead.
 *
 * ── Scope-aware filtering (Phase 4) ───────────────────────────────────
 *
 * When `auth.scope` is set, the user has picked a single role/entity at
 * /select-role and is acting through it. We narrow the response so the
 * dashboard + reports surfaces (which read this endpoint as their source of
 * truth) only see the chosen entity:
 *
 *   - scope=fellowship:F  → leadFellowships/coLeadFellowships filtered to F;
 *                          departments + branch-admin arrays emptied.
 *   - scope=department:D  → mirror: only D in leadDepartments/deputyDepartments,
 *                          others emptied.
 *   - scope=branch:B      → branchSystemAdminBranchIds/branchDataAdminBranchIds
 *                          filtered to just B (kept only if the user actually
 *                          holds it); fellowship/department arrays emptied.
 *   - scope=undefined     → unfiltered, legacy behavior.
 */
export async function getMyLeadership(
  db: Database,
  auth: AuthContext,
): Promise<MeLeadershipResponse> {
  const memberId = auth.memberId;

  const [fellowshipRows, departmentRows] = await Promise.all([
    db
      .select({
        id: fellowships.id,
        fellowshipName: fellowships.fellowshipName,
        branchId: fellowships.branchId,
        leaderId: fellowships.leaderId,
        coLeaderId: fellowships.coLeaderId,
      })
      .from(fellowships)
      .where(
        and(
          eq(fellowships.isActive, true),
          or(eq(fellowships.leaderId, memberId), eq(fellowships.coLeaderId, memberId)),
        ),
      ),
    db
      .select({
        id: branchDepartments.id,
        departmentName: departments.departmentName,
        branchId: branchDepartments.branchId,
        leadMemberId: branchDepartments.leadMemberId,
        deputyMemberId: branchDepartments.deputyMemberId,
      })
      .from(branchDepartments)
      .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
      .where(
        and(
          eq(branchDepartments.isActive, true),
          or(
            eq(branchDepartments.leadMemberId, memberId),
            eq(branchDepartments.deputyMemberId, memberId),
          ),
        ),
      ),
  ]);

  const leadFellowships = fellowshipRows
    .filter((r) => r.leaderId === memberId)
    .map((r) => ({ id: r.id, fellowshipName: r.fellowshipName, branchId: r.branchId }));
  const coLeadFellowships = fellowshipRows
    .filter((r) => r.coLeaderId === memberId)
    .map((r) => ({ id: r.id, fellowshipName: r.fellowshipName, branchId: r.branchId }));

  const leadDepartments = departmentRows
    .filter((r) => r.leadMemberId === memberId)
    .map((r) => ({ id: r.id, departmentName: r.departmentName, branchId: r.branchId }));
  const deputyDepartments = departmentRows
    .filter((r) => r.deputyMemberId === memberId)
    .map((r) => ({ id: r.id, departmentName: r.departmentName, branchId: r.branchId }));

  // Derived from the live grants, not read off the token.
  //
  // These two arrays used to come straight from `auth`, where they are JWT
  // claims minted at login. `authMiddleware` re-resolves `auth.grants` from
  // the database on every request but leaves these alone, so they were the
  // only mutable authority in the system that could be stale — and this
  // endpoint is what the web Reports page uses to decide which persona tabs
  // to show. A newly-granted branch admin saw no branch tab until their token
  // happened to refresh, which reads as "the grant didn't work".
  //
  // Reading them from grants makes them as fresh as everything else, and
  // deletes the only reason the claims needed to exist.
  const branchSystemAdminBranchIds = branchIdsForRole(auth, FunctionalRole.BranchAdmin);
  const branchDataAdminBranchIds = branchIdsForRole(auth, FunctionalRole.BranchDataAdmin);

  // ── Scope-aware narrowing ────────────────────────────────────────────
  const scope = auth.scope;
  if (scope?.kind === 'fellowship') {
    return {
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      leadFellowships: leadFellowships.filter((f) => f.id === scope.id),
      coLeadFellowships: coLeadFellowships.filter((f) => f.id === scope.id),
      leadDepartments: [],
      deputyDepartments: [],
    };
  }
  if (scope?.kind === 'department') {
    return {
      branchSystemAdminBranchIds: [],
      branchDataAdminBranchIds: [],
      leadFellowships: [],
      coLeadFellowships: [],
      leadDepartments: leadDepartments.filter((d) => d.id === scope.id),
      deputyDepartments: deputyDepartments.filter((d) => d.id === scope.id),
    };
  }
  if (scope?.kind === 'branch') {
    return {
      branchSystemAdminBranchIds: branchSystemAdminBranchIds.filter((b) => b === scope.id),
      branchDataAdminBranchIds: branchDataAdminBranchIds.filter((b) => b === scope.id),
      leadFellowships: [],
      coLeadFellowships: [],
      leadDepartments: [],
      deputyDepartments: [],
    };
  }

  return {
    branchSystemAdminBranchIds,
    branchDataAdminBranchIds,
    leadFellowships,
    coLeadFellowships,
    leadDepartments,
    deputyDepartments,
  };
}

/**
 * Does the caller hold any role that surfaces PII of other members? Used to
 * decide whether the confidentiality-undertaking gate applies. Returns true
 * when the caller:
 *   - is a system admin (`systemRole = 'admin'`), OR
 *   - holds ANY grant whose role reveals other people's data, OR
 *   - is the active leader / co-leader of any fellowship, OR
 *   - is the active lead / deputy of any branch_department.
 *
 * ## Why this is not a list of roles any more
 *
 * It used to name two: BranchAdmin and BranchDataAdmin. That, plus the two DB
 * checks below, made four — and the undertaking's own prose named the same
 * four. Six granted roles that plainly see other people's personal data were
 * therefore never asked to sign the Article 32(4) undertaking at all:
 *
 *   - **Gift Aid Admin**, who reads donors' names, home addresses and
 *     financial declarations across the whole church.
 *   - **Safeguarding Head** and **Safeguarding Lead**, who read safeguarding
 *     records, the most sensitive thing here.
 *   - **Membership Admin** and **Membership Champion**.
 *   - **New Believers Mentor** and **Teacher**.
 *
 * And **Main Pastor**, which is the sharpest case: it is not a role row but a
 * `branch_leadership` appointment resolved into a BranchPastor grant, carrying
 * `safeguarding:read/write`. It implies no BranchAdmin grant, so a Main Pastor
 * holding nothing else read their branch's safeguarding records and was never
 * once asked to sign.
 *
 * So the question is asked of the capability map instead of a list. Every
 * capability in the union is classified in `CapabilityRevealsOthersData`, and
 * a new one does not compile until it is classified, which is what stops a
 * thirteenth role repeating this quietly.
 *
 * The fellowship / department checks still hit the DB, and are not redundant
 * with the grant check: that leadership is recorded structurally on
 * `fellowships.leader_id` and `branch_departments.lead_member_id`, so somebody
 * can hold it without a matching `member_roles` row. Kept cheap by selecting
 * only the id.
 */
export async function hasPrivilegedRole(
  db: Database,
  auth: AuthContext,
): Promise<boolean> {
  if (auth.systemRole === 'admin') return true;
  // From grants, not from the token — same reason as `getMyLeadership`. This
  // one decides who owes the confidentiality undertaking, so a stale answer
  // meant a freshly-promoted branch admin was not asked to sign it until
  // their token refreshed.
  if (auth.grants?.some((g) => roleRevealsOthersData(g.role))) return true;

  const memberId = auth.memberId;
  const [fellowshipRows, departmentRows] = await Promise.all([
    db
      .select({ id: fellowships.id })
      .from(fellowships)
      .where(
        and(
          eq(fellowships.isActive, true),
          or(eq(fellowships.leaderId, memberId), eq(fellowships.coLeaderId, memberId)),
        ),
      )
      .limit(1),
    db
      .select({ id: branchDepartments.id })
      .from(branchDepartments)
      .where(
        and(
          eq(branchDepartments.isActive, true),
          or(
            eq(branchDepartments.leadMemberId, memberId),
            eq(branchDepartments.deputyMemberId, memberId),
          ),
        ),
      )
      .limit(1),
  ]);

  return fellowshipRows.length > 0 || departmentRows.length > 0;
}

/**
 * GDPR right to erasure — user-initiated account deletion.
 *
 * Rather than a hard delete (which would cascade-remove attendance history and
 * safeguarding audit trail we may need to keep), we scrub direct PII on the
 * member row and flip isActive=false. Related tables that reference this
 * memberId (attendance, form submissions, consent audit) are kept, but now
 * point at an anonymised shell.
 *
 * The requester must supply their current password. On success:
 *   - Their email, phone, address, DOB, photo etc. are cleared / replaced
 *   - Password hash is scrambled so no future login attempt succeeds
 *   - isActive=false — refresh-token path already filters on isActive so
 *     existing sessions can't be extended past the 15-minute access-token TTL
 *
 * Consent records remain (kept for the audit lifetime documented in the
 * privacy notice). Notification preferences are deleted since they're
 * behavioural state, not audit.
 */
export async function deleteMyAccount(
  db: Database,
  memberId: string,
  currentPassword: string,
  cfImages?: CfImagesConfig | null,
  ctx?: RequestContext,
): Promise<void> {
  const [member] = await db
    .select({
      id: members.id,
      passwordHash: members.passwordHash,
      isActive: members.isActive,
      // Needed before the scrub, because the scrub nulls it. Without reading it
      // first the handle to the remote object is lost and the photograph
      // becomes undeletable — which is precisely DPIA risk R5.
      photoUrl: members.photoUrl,
    })
    .from(members)
    .where(eq(members.id, memberId))
    .limit(1);

  if (!member) {
    throw new NotFoundError('Member');
  }
  if (!member.isActive) {
    throw new UnauthorizedError('This account is already deactivated');
  }

  const valid = await verifyPassword(currentPassword, member.passwordHash);
  if (!valid) {
    throw new UnauthorizedError('Password is incorrect');
  }

  // Scrub PII. Email must stay unique + not-null; replace with a per-id
  // placeholder that no real user will ever produce.
  const now = new Date();
  const anonEmail = `deleted-${memberId}@deleted.kairos.local`;
  const unusablePasswordHash = `!DELETED!${randomTokenHex(24)}`;

  await db
    .update(members)
    .set({
      firstName: 'Deleted',
      lastName: 'User',
      middleName: null,
      dateOfBirth: null,
      gender: null,
      email: anonEmail,
      phone: null,
      address: null,
      city: null,
      postalCode: null,
      secondaryAddress: null,
      secondaryCity: null,
      secondaryPostalCode: null,
      photoUrl: null,
      emergencyContactName: null,
      emergencyContactPhone: null,
      emergencyContactRelationship: null,
      honorific: null,
      profession: null,
      passwordHash: unusablePasswordHash,
      passwordResetToken: null,
      passwordResetExpiry: null,
      emailVerified: false,
      isActive: false,
      approvalStatus: 'rejected',
      updatedAt: now,
    })
    .where(eq(members.id, memberId));

  // Wipe notification preferences — they're per-member behavioural state, not
  // audit. Keeping them serves no one.
  await db.delete(notificationPreferences).where(eq(notificationPreferences.memberId, memberId));

  // Destroy the profile photograph itself. Nulling `photo_url` above scrubs the
  // reference; the image lives in Cloudflare Images and survives unless it is
  // explicitly deleted. Before this, an erasure left a child's photograph
  // permanently retrievable by anyone who had ever seen the URL, and
  // unfindable from our side — DPIA risk R5, and the reason that assessment
  // calls R5 irreversible.
  //
  // Deliberately AFTER the row scrub, not before: if image deletion throws or
  // the service is unreachable, the member's right to erasure must still be
  // honoured in the database. `deleteStoredImage` swallows its own failures and
  // reports them rather than throwing, so this cannot undo the scrub.
  const photoOutcome = await deleteStoredImage(cfImages ?? null, member.photoUrl);

  // The erasure is now evidence, because its two halves can come apart. An
  // outcome of 'failed' means the row is scrubbed and the image is NOT gone —
  // an incomplete erasure, which the controller has to be able to discover.
  // No erased data is recorded here, only the outcome: an audit row that kept
  // what was deleted would defeat the erasure it describes.
  await recordAuditEvent(db, {
    actorMemberId: memberId,
    action: AuditAction.MemberErased,
    outcome: photoOutcome === 'failed' ? AuditOutcome.Failure : AuditOutcome.Success,
    targetType: 'member',
    targetId: memberId,
    metadata: {
      selfService: true,
      photoDeletion: photoOutcome,
      notificationPreferencesDeleted: true,
    },
    ...(ctx && { ctx }),
  });

  if (photoOutcome === 'failed') {
    logger.error('me.delete_account.photo_not_destroyed', {
      module: 'me',
      memberId,
      detail: 'Member row scrubbed but the profile image was not deleted. Erasure is INCOMPLETE.',
    });
  }
}

/**
 * GDPR data portability — return a machine-readable dump of the requester's
 * data. Covers the biggest first-party surfaces:
 *   - their member row
 *   - consent history
 *   - fellowship + department memberships
 *   - attendance (service + fellowship meetings)
 *   - new-believer pipeline enrolment
 *   - form submissions where they are the subject
 *   - notification preferences
 *
 * Anything beyond this (audit log, follow-ups written by leaders about them,
 * safeguarding notes, outreach participation) is available on request per the
 * privacy notice; keeping the automated export focused avoids leaking third-
 * party data (e.g. mentor session notes) that isn't strictly the requester's
 * own contribution.
 */
export async function exportMyData(db: Database, memberId: string) {
  // Row-level lookups are joined so each returned row carries the human-readable
  // name (fellowship name, department name, branch name, meeting date) alongside
  // its ID. Keeps IDs in the payload so the JSON export stays machine-readable
  // (GDPR Art. 20) while giving the HTML renderer something a person can read.
  const [
    memberRow,
    consents,
    fellowshipMembershipsEnriched,
    deptMembershipsEnriched,
    serviceAttendanceEnriched,
    fellowshipAttendanceEnriched,
    nbEnrollmentsEnriched,
    formSubmissionRows,
    prefs,
  ] = await Promise.all([
    db.select().from(members).where(eq(members.id, memberId)).limit(1),
    db.select().from(consentRecords).where(eq(consentRecords.memberId, memberId)),

    db
      .select({
        fellowshipId: fellowshipMembers.fellowshipId,
        fellowshipName: fellowships.fellowshipName,
        fellowshipType: fellowships.fellowshipType,
        branchId: fellowships.branchId,
        branchName: branches.branchName,
        joinDate: fellowshipMembers.joinDate,
        leaveDate: fellowshipMembers.leaveDate,
        isActive: fellowshipMembers.isActive,
        notes: fellowshipMembers.notes,
      })
      .from(fellowshipMembers)
      .innerJoin(fellowships, eq(fellowshipMembers.fellowshipId, fellowships.id))
      .leftJoin(branches, eq(fellowships.branchId, branches.id))
      .where(eq(fellowshipMembers.memberId, memberId)),

    db
      .select({
        branchDepartmentId: departmentMembers.branchDepartmentId,
        departmentName: departments.departmentName,
        branchId: branchDepartments.branchId,
        branchName: branches.branchName,
        joinDate: departmentMembers.joinDate,
        leaveDate: departmentMembers.leaveDate,
        isActive: departmentMembers.isActive,
        membershipStatus: departmentMembers.membershipStatus,
      })
      .from(departmentMembers)
      .innerJoin(branchDepartments, eq(departmentMembers.branchDepartmentId, branchDepartments.id))
      .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
      .leftJoin(branches, eq(branchDepartments.branchId, branches.id))
      .where(eq(departmentMembers.memberId, memberId)),

    db
      .select({
        serviceId: serviceAttendance.serviceId,
        serviceDate: services.serviceDate,
        serviceType: services.serviceType,
        serviceTitle: services.serviceTitle,
        branchName: branches.branchName,
        attendanceStatus: serviceAttendance.attendanceStatus,
        arrivalTime: serviceAttendance.arrivalTime,
        isFirstTimeVisitor: serviceAttendance.isFirstTimeVisitor,
        recordedAt: serviceAttendance.recordedAt,
      })
      .from(serviceAttendance)
      .innerJoin(services, eq(serviceAttendance.serviceId, services.id))
      .leftJoin(branches, eq(services.branchId, branches.id))
      .where(eq(serviceAttendance.memberId, memberId)),

    db
      .select({
        meetingId: fellowshipMeetingAttendance.meetingId,
        meetingDate: fellowshipMeetings.meetingDate,
        meetingTitle: fellowshipMeetings.meetingTitle,
        meetingTopic: fellowshipMeetings.meetingTopic,
        fellowshipId: fellowshipMeetings.fellowshipId,
        fellowshipName: fellowships.fellowshipName,
        attendanceStatus: fellowshipMeetingAttendance.attendanceStatus,
        arrivalTime: fellowshipMeetingAttendance.arrivalTime,
        recordedAt: fellowshipMeetingAttendance.recordedAt,
      })
      .from(fellowshipMeetingAttendance)
      .innerJoin(fellowshipMeetings, eq(fellowshipMeetingAttendance.meetingId, fellowshipMeetings.id))
      .leftJoin(fellowships, eq(fellowshipMeetings.fellowshipId, fellowships.id))
      .where(eq(fellowshipMeetingAttendance.memberId, memberId)),

    db
      .select({
        id: newBelieverEnrollments.id,
        branchId: newBelieverEnrollments.branchId,
        branchName: branches.branchName,
        stage: newBelieverEnrollments.stage,
        enrolledAt: newBelieverEnrollments.enrolledAt,
        completedAt: newBelieverEnrollments.completedAt,
        isActive: newBelieverEnrollments.isActive,
      })
      .from(newBelieverEnrollments)
      .leftJoin(branches, eq(newBelieverEnrollments.branchId, branches.id))
      .where(eq(newBelieverEnrollments.memberId, memberId)),

    db.select().from(formSubmissions).where(eq(formSubmissions.subjectMemberId, memberId)),
    db.select().from(notificationPreferences).where(eq(notificationPreferences.memberId, memberId)),
  ]);

  if (memberRow.length === 0) {
    throw new NotFoundError('Member');
  }

  // Strip the password hash from the exported member row — an attacker
  // shouldn't be able to grab it via this endpoint even for their own account.
  const { passwordHash: _drop, passwordResetToken: _drop2, ...safeMember } = memberRow[0]!;
  void _drop; void _drop2;

  // Enrich home + secondary branch on the member row so the profile section
  // shows names, not UUIDs.
  const branchIds = [safeMember.homeBranchId, safeMember.secondaryBranchId]
    .filter((v): v is string => typeof v === 'string' && v.length > 0);
  const branchLookup = branchIds.length
    ? await db
        .select({ id: branches.id, branchName: branches.branchName, city: branches.city })
        .from(branches)
        .where(inArray(branches.id, branchIds))
    : [];
  const branchById = new Map(branchLookup.map((b) => [b.id, b]));

  const memberOut = {
    ...safeMember,
    homeBranchName: safeMember.homeBranchId ? branchById.get(safeMember.homeBranchId)?.branchName ?? null : null,
    secondaryBranchName: safeMember.secondaryBranchId
      ? branchById.get(safeMember.secondaryBranchId)?.branchName ?? null
      : null,
  };

  return {
    exportedAt: new Date().toISOString(),
    member: memberOut,
    consents,
    fellowshipMemberships: fellowshipMembershipsEnriched,
    departmentMemberships: deptMembershipsEnriched,
    serviceAttendance: serviceAttendanceEnriched,
    fellowshipMeetingAttendance: fellowshipAttendanceEnriched,
    newBelieverEnrollments: nbEnrollmentsEnriched,
    formSubmissionsAboutMe: formSubmissionRows,
    notificationPreferences: prefs,
  };
}

// ── Unified inbox — approvals + follow-ups ────────────────
//
// Both feeds walk the caller's scope grants and roll cross-domain rows into a
// single list. Non-admin scoping is intentionally narrow: the caller sees the
// fellowships / departments they lead, not everything in the branch. Admin
// (systemRole='admin' OR BranchAdmin grant on this branch) sees everything
// in `auth.branchId`.

async function fellowshipIdsCallerCanApprove(
  db: Database,
  auth: AuthContext,
): Promise<string[]> {
  const branchWide = authHasCapability(auth, 'branch:write', {
    kind: 'branch',
    id: auth.branchId,
  });
  const conditions = [eq(fellowships.branchId, auth.branchId), eq(fellowships.isActive, true)];
  if (!branchWide) {
    const leaderFellowshipIds = (auth.grants ?? [])
      .filter((g) => g.scope.kind === 'fellowship')
      .map((g) => g.scope.id);
    if (leaderFellowshipIds.length === 0) return [];
    conditions.push(inArray(fellowships.id, leaderFellowshipIds));
  }
  const rows = await db
    .select({ id: fellowships.id })
    .from(fellowships)
    .where(and(...conditions));
  return rows.map((r) => r.id);
}

async function branchDeptIdsCallerCanApprove(
  db: Database,
  auth: AuthContext,
): Promise<string[]> {
  const branchWide = authHasCapability(auth, 'branch:write', {
    kind: 'branch',
    id: auth.branchId,
  });
  const conditions = [
    eq(branchDepartments.branchId, auth.branchId),
    eq(branchDepartments.isActive, true),
  ];
  if (!branchWide) {
    const leaderDeptIds = (auth.grants ?? [])
      .filter((g) => g.scope.kind === 'department')
      .map((g) => g.scope.id);
    if (leaderDeptIds.length === 0) return [];
    conditions.push(inArray(branchDepartments.id, leaderDeptIds));
  }
  const rows = await db
    .select({ id: branchDepartments.id })
    .from(branchDepartments)
    .where(and(...conditions));
  return rows.map((r) => r.id);
}

export async function listMyApprovals(
  db: Database,
  auth: AuthContext,
): Promise<MeApprovalItem[]> {
  const items: MeApprovalItem[] = [];
  const branchWide = authHasCapability(auth, 'branch:write', {
    kind: 'branch',
    id: auth.branchId,
  });

  // 1) Member signups — branch-scoped, only branch admins see them.
  if (branchWide) {
    const signupRows = await db
      .select({
        id: members.id,
        firstName: members.firstName,
        lastName: members.lastName,
        createdAt: members.createdAt,
        branchName: branches.branchName,
      })
      .from(members)
      .leftJoin(branches, eq(members.homeBranchId, branches.id))
      .where(
        and(
          eq(members.homeBranchId, auth.branchId),
          eq(members.approvalStatus, 'pending'),
          eq(members.isActive, true),
        ),
      )
      .orderBy(desc(members.createdAt));
    for (const r of signupRows) {
      items.push({
        kind: 'member_signup',
        id: r.id,
        subjectMemberId: r.id,
        subjectName: `${r.firstName} ${r.lastName}`,
        branchName: r.branchName ?? null,
        createdAt: (r.createdAt as Date).toISOString(),
      });
    }
  }

  // 2) Fellowship join requests — for fellowships the caller can approve.
  const fellowshipIds = await fellowshipIdsCallerCanApprove(db, auth);
  if (fellowshipIds.length > 0) {
    const fjrRows = await db
      .select({
        id: fellowshipJoinRequests.id,
        memberId: fellowshipJoinRequests.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        fellowshipId: fellowshipJoinRequests.fellowshipId,
        fellowshipName: fellowships.fellowshipName,
        createdAt: fellowshipJoinRequests.createdAt,
      })
      .from(fellowshipJoinRequests)
      .innerJoin(members, eq(fellowshipJoinRequests.memberId, members.id))
      .innerJoin(fellowships, eq(fellowshipJoinRequests.fellowshipId, fellowships.id))
      .where(
        and(
          inArray(fellowshipJoinRequests.fellowshipId, fellowshipIds),
          eq(fellowshipJoinRequests.status, 'pending'),
        ),
      )
      .orderBy(desc(fellowshipJoinRequests.createdAt));
    for (const r of fjrRows) {
      items.push({
        kind: 'fellowship_join',
        id: r.id,
        subjectMemberId: r.memberId,
        subjectName: `${r.firstName} ${r.lastName}`,
        // Non-null by the query: it filters fellowship_id to a known list,
        // and the table CHECK means only fellowship-context rows have it set.
        fellowshipId: r.fellowshipId!,
        fellowshipName: r.fellowshipName,
        createdAt: (r.createdAt as Date).toISOString(),
      });
    }
  }

  // 3) Department join requests — anything in an open state.
  const branchDeptIds = await branchDeptIdsCallerCanApprove(db, auth);
  if (branchDeptIds.length > 0) {
    const openStatuses = [
      'applied',
      'interview_scheduled',
      'interviewed',
      'offered',
      'probation',
    ];
    const djrRows = await db
      .select({
        id: departmentJoinRequests.id,
        memberId: departmentJoinRequests.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        branchDeptId: departmentJoinRequests.branchDepartmentId,
        departmentName: departments.departmentName,
        status: departmentJoinRequests.status,
        createdAt: departmentJoinRequests.createdAt,
      })
      .from(departmentJoinRequests)
      .innerJoin(members, eq(departmentJoinRequests.memberId, members.id))
      .innerJoin(
        branchDepartments,
        eq(departmentJoinRequests.branchDepartmentId, branchDepartments.id),
      )
      .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
      .where(
        and(
          inArray(departmentJoinRequests.branchDepartmentId, branchDeptIds),
          inArray(departmentJoinRequests.status, openStatuses),
        ),
      )
      .orderBy(desc(departmentJoinRequests.createdAt));
    for (const r of djrRows) {
      items.push({
        kind: 'department_join',
        id: r.id,
        subjectMemberId: r.memberId,
        subjectName: `${r.firstName} ${r.lastName}`,
        // Non-null by the query — see the fellowship case above.
        branchDeptId: r.branchDeptId!,
        departmentName: r.departmentName,
        status: r.status,
        createdAt: (r.createdAt as Date).toISOString(),
      });
    }
  }

  // Newest first across the whole feed — the client can filter by kind.
  items.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return items;
}

export async function listMyFollowups(
  db: Database,
  auth: AuthContext,
): Promise<MeFollowupItem[]> {
  const items: MeFollowupItem[] = [];
  const today = new Date().toISOString().slice(0, 10);

  // 1) Souls — assigned to me and in a non-terminal state. Kept personal-scope
  // (assignee, not branch-wide) so the caller sees their own workload.
  const soulRows = await db
    .select({
      id: souls.id,
      firstName: souls.firstName,
      lastName: souls.lastName,
      status: souls.status,
      createdAt: souls.createdAt,
    })
    .from(souls)
    .where(
      and(
        eq(souls.assignedMemberId, auth.memberId),
        inArray(souls.status, ['Following Up', 'Interested']),
      ),
    )
    .orderBy(desc(souls.createdAt));
  for (const r of soulRows) {
    items.push({
      kind: 'soul',
      id: r.id,
      subjectName: `${r.firstName} ${r.lastName}`,
      status: r.status,
      createdAt: (r.createdAt as Date).toISOString(),
    });
  }

  // 2) Fellowship followups — any row with a nextFollowUpDate that has come
  // due, for fellowships the caller can approve/manage.
  const fellowshipIds = await fellowshipIdsCallerCanApprove(db, auth);
  if (fellowshipIds.length > 0) {
    const ffRows = await db
      .select({
        id: memberFollowups.id,
        memberId: memberFollowups.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        fellowshipId: memberFollowups.fellowshipId,
        fellowshipName: fellowships.fellowshipName,
        nextFollowUpDate: memberFollowups.nextFollowUpDate,
        notes: memberFollowups.notes,
      })
      .from(memberFollowups)
      .innerJoin(members, eq(memberFollowups.memberId, members.id))
      .innerJoin(fellowships, eq(memberFollowups.fellowshipId, fellowships.id))
      .where(
        and(
          inArray(memberFollowups.fellowshipId, fellowshipIds),
          isNotNull(memberFollowups.nextFollowUpDate),
          lte(memberFollowups.nextFollowUpDate, today),
        ),
      )
      .orderBy(memberFollowups.nextFollowUpDate);
    for (const r of ffRows) {
      items.push({
        kind: 'fellowship_followup',
        id: r.id,
        memberId: r.memberId,
        subjectName: `${r.firstName} ${r.lastName}`,
        // Non-null by the query: it filters fellowship_id to a known list,
        // and the table CHECK means only fellowship-context rows have it set.
        fellowshipId: r.fellowshipId!,
        fellowshipName: r.fellowshipName,
        nextFollowUpDate: r.nextFollowUpDate as string,
        notes: r.notes,
      });
    }
  }

  // 3) Department followups — same pattern.
  const branchDeptIds = await branchDeptIdsCallerCanApprove(db, auth);
  if (branchDeptIds.length > 0) {
    const dfRows = await db
      .select({
        id: memberFollowups.id,
        memberId: memberFollowups.memberId,
        firstName: members.firstName,
        lastName: members.lastName,
        branchDeptId: memberFollowups.departmentId,
        departmentName: departments.departmentName,
        nextFollowUpDate: memberFollowups.nextFollowUpDate,
        notes: memberFollowups.notes,
      })
      .from(memberFollowups)
      .innerJoin(members, eq(memberFollowups.memberId, members.id))
      .innerJoin(
        branchDepartments,
        eq(memberFollowups.departmentId, branchDepartments.id),
      )
      .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
      .where(
        and(
          inArray(memberFollowups.departmentId, branchDeptIds),
          isNotNull(memberFollowups.nextFollowUpDate),
          lte(memberFollowups.nextFollowUpDate, today),
        ),
      )
      .orderBy(memberFollowups.nextFollowUpDate);
    for (const r of dfRows) {
      items.push({
        kind: 'department_followup',
        id: r.id,
        memberId: r.memberId,
        subjectName: `${r.firstName} ${r.lastName}`,
        // Non-null by the query — see the fellowship case above.
        branchDeptId: r.branchDeptId!,
        departmentName: r.departmentName,
        nextFollowUpDate: r.nextFollowUpDate as string,
        notes: r.notes,
      });
    }
  }

  // 4) Mentor followups — surface one row per active enrollment where the
  // caller is EITHER the assigned mentor OR has personally logged at least
  // one mentor followup (e.g. a co-mentor / NB-leader filling in for the
  // primary). Prevents the "I recorded a followup but it doesn't show in
  // my inbox" gap when a non-primary-mentor helped out.
  const mentorEnrollments = await db
    .select({
      id: newBelieverEnrollments.id,
      memberId: newBelieverEnrollments.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      // NOT `sql<Date | null>` — drizzle applies column type mappers only to
      // real columns, so a raw aggregate comes back as whatever the driver
      // hands over, which for Postgres `max(timestamptz)` is a string.
      lastContactedAt: sql<Date | string | null>`max(${mentorFollowups.contactedAt})`,
    })
    .from(newBelieverEnrollments)
    .innerJoin(members, eq(newBelieverEnrollments.memberId, members.id))
    .leftJoin(
      mentorFollowups,
      and(
        eq(mentorFollowups.enrollmentId, newBelieverEnrollments.id),
        eq(mentorFollowups.isActive, true),
      )!,
    )
    .where(
      and(
        eq(newBelieverEnrollments.isActive, true),
        or(
          eq(newBelieverEnrollments.mentorId, auth.memberId),
          eq(mentorFollowups.createdBy, auth.memberId),
        ),
      ),
    )
    .groupBy(
      newBelieverEnrollments.id,
      newBelieverEnrollments.memberId,
      members.firstName,
      members.lastName,
    );
  for (const r of mentorEnrollments) {
    items.push({
      kind: 'mentor_enrollment',
      id: r.id,
      memberId: r.memberId,
      subjectName: `${r.firstName} ${r.lastName}`,
      // Coerce through `new Date` because the aggregate above is a string at
      // runtime. Calling .toISOString() on it directly threw a TypeError that
      // 500'd this route — and GET /api/me/home with it — for any caller with
      // mentor enrolments in scope. Same guard as fellowships/service.ts and
      // attendance/service.ts.
      lastContactedAt: r.lastContactedAt
        ? new Date(r.lastContactedAt).toISOString()
        : null,
    });
  }

  // 5) People assigned to me. Unlike every kind above, these are produced by
  // the ASSIGNMENT rather than by a follow-up row, so somebody who has never
  // been contacted still appears — which is the point, because the queue
  // exists so that people in no group do not go missing.
  //
  // Personal scope, like the souls above: this is the caller's own workload,
  // never the branch's. The contact details come with it because an active
  // assignment widens the directory for that one person (ruled 09/12/2026);
  // everybody else in the branch still shows name, photo and branch.
  const assignmentRows = await db
    .select({
      id: memberFollowupAssignments.id,
      memberId: memberFollowupAssignments.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      photoUrl: members.photoUrl,
      phone: members.phone,
      email: members.email,
      contextKind: memberFollowupAssignments.contextKind,
      fellowshipName: fellowships.fellowshipName,
      departmentName: departments.departmentName,
      assignedAt: memberFollowupAssignments.assignedAt,
    })
    .from(memberFollowupAssignments)
    .innerJoin(members, eq(memberFollowupAssignments.memberId, members.id))
    .leftJoin(fellowships, eq(memberFollowupAssignments.fellowshipId, fellowships.id))
    .leftJoin(
      branchDepartments,
      eq(memberFollowupAssignments.departmentId, branchDepartments.id),
    )
    .leftJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(memberFollowupAssignments.assignedToId, auth.memberId),
        isLiveAssignment(),
        eq(members.isActive, true),
      ),
    )
    .orderBy(desc(memberFollowupAssignments.assignedAt));

  if (assignmentRows.length > 0) {
    // One grouped query rather than a per-row lookup: an assignee with twenty
    // people would otherwise cost twenty round trips on a Worker.
    const lastContact = await db
      .select({
        memberId: memberFollowups.memberId,
        // String at runtime, not a Date — see the mentor aggregate above.
        lastContactedAt: sql<Date | string | null>`max(${memberFollowups.contactedAt})`,
      })
      .from(memberFollowups)
      .where(
        inArray(
          memberFollowups.memberId,
          assignmentRows.map((r) => r.memberId),
        ),
      )
      .groupBy(memberFollowups.memberId);
    const lastByMember = new Map(lastContact.map((r) => [r.memberId, r.lastContactedAt]));

    for (const r of assignmentRows) {
      const last = lastByMember.get(r.memberId) ?? null;
      items.push({
        kind: 'assigned_member',
        id: r.id,
        memberId: r.memberId,
        subjectName: `${r.firstName} ${r.lastName}`,
        photoUrl: r.photoUrl,
        phone: r.phone,
        email: r.email,
        contextKind: r.contextKind as 'branch' | 'fellowship' | 'department',
        contextName: r.fellowshipName ?? r.departmentName ?? null,
        assignedAt: r.assignedAt.toISOString(),
        // Coerced through `new Date` because the aggregate is a string at
        // runtime. Calling .toISOString() on it directly is what 500'd this
        // route once already.
        lastContactedAt: last ? new Date(last).toISOString() : null,
      });
    }
  }

  return items;
}

/**
 * The log side of /follow-ups — every touchpoint the caller has personally
 * recorded, most-recent first. Union of soul captures + fellowship + dept +
 * NB mentor followups authored by the caller. Distinct rows per followup
 * (unlike listMyFollowups which collapses mentors to one row per enrollment).
 */
export async function listMyActivity(
  db: Database,
  auth: AuthContext,
): Promise<MeActivityItem[]> {
  const items: MeActivityItem[] = [];

  // 1) Souls assigned to me — the schema has `assignedMemberId` (who's
  // following up) but no `capturedBy`, so we use the assignee as a proxy for
  // "souls I'm working". Follow-up ticket: add capturedBy to souls schema.
  const soulRows = await db
    .select({
      id: souls.id,
      firstName: souls.firstName,
      lastName: souls.lastName,
      status: souls.status,
      createdAt: souls.createdAt,
    })
    .from(souls)
    .where(eq(souls.assignedMemberId, auth.memberId))
    .orderBy(desc(souls.createdAt))
    .limit(50);
  for (const r of soulRows) {
    items.push({
      kind: 'soul_capture',
      id: r.id,
      subjectName: `${r.firstName} ${r.lastName}`,
      status: r.status,
      createdAt: r.createdAt.toISOString(),
    });
  }

  // 2) Fellowship followups I recorded.
  const fellowshipRows = await db
    .select({
      id: memberFollowups.id,
      memberId: memberFollowups.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      fellowshipId: memberFollowups.fellowshipId,
      fellowshipName: fellowships.fellowshipName,
      contactedAt: memberFollowups.contactedAt,
      notes: memberFollowups.notes,
    })
    .from(memberFollowups)
    .innerJoin(members, eq(memberFollowups.memberId, members.id))
    .innerJoin(fellowships, eq(memberFollowups.fellowshipId, fellowships.id))
    .where(eq(memberFollowups.recordedById, auth.memberId))
    .orderBy(desc(memberFollowups.contactedAt))
    .limit(50);
  for (const r of fellowshipRows) {
    items.push({
      kind: 'fellowship_followup',
      id: r.id,
      memberId: r.memberId,
      subjectName: `${r.firstName} ${r.lastName}`,
      // Non-null by the query — see listMyFollowups.
      fellowshipId: r.fellowshipId!,
      fellowshipName: r.fellowshipName,
      contactedAt: r.contactedAt.toISOString(),
      notes: r.notes,
    });
  }

  // 3) Department followups I recorded.
  const deptRows = await db
    .select({
      id: memberFollowups.id,
      memberId: memberFollowups.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      branchDeptId: memberFollowups.departmentId,
      departmentName: departments.departmentName,
      contactedAt: memberFollowups.contactedAt,
      notes: memberFollowups.notes,
    })
    .from(memberFollowups)
    .innerJoin(members, eq(memberFollowups.memberId, members.id))
    .innerJoin(
      branchDepartments,
      eq(memberFollowups.departmentId, branchDepartments.id),
    )
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(eq(memberFollowups.recordedById, auth.memberId))
    .orderBy(desc(memberFollowups.contactedAt))
    .limit(50);
  for (const r of deptRows) {
    items.push({
      kind: 'department_followup',
      id: r.id,
      memberId: r.memberId,
      subjectName: `${r.firstName} ${r.lastName}`,
      // Non-null by the query — see listMyFollowups.
      branchDeptId: r.branchDeptId!,
      departmentName: r.departmentName,
      contactedAt: r.contactedAt.toISOString(),
      notes: r.notes,
    });
  }

  // 4) NB mentor followups I recorded (via createdBy — the actual author,
  // not the enrollment.mentorId which is the assigned mentor).
  const mentorRows = await db
    .select({
      id: mentorFollowups.id,
      enrollmentId: mentorFollowups.enrollmentId,
      memberId: newBelieverEnrollments.memberId,
      firstName: members.firstName,
      lastName: members.lastName,
      contactedAt: mentorFollowups.contactedAt,
      note: mentorFollowups.note,
    })
    .from(mentorFollowups)
    .innerJoin(
      newBelieverEnrollments,
      eq(mentorFollowups.enrollmentId, newBelieverEnrollments.id),
    )
    .innerJoin(members, eq(newBelieverEnrollments.memberId, members.id))
    .where(
      and(
        eq(mentorFollowups.createdBy, auth.memberId),
        eq(mentorFollowups.isActive, true),
      ),
    )
    .orderBy(desc(mentorFollowups.contactedAt))
    .limit(50);
  for (const r of mentorRows) {
    items.push({
      kind: 'mentor_followup',
      id: r.id,
      enrollmentId: r.enrollmentId,
      memberId: r.memberId,
      subjectName: `${r.firstName} ${r.lastName}`,
      contactedAt: r.contactedAt.toISOString(),
      note: r.note,
    });
  }

  // Merge sort by timestamp, most recent first. Cap at 200 total items.
  const timeOf = (i: MeActivityItem): number => {
    if (i.kind === 'soul_capture') return new Date(i.createdAt).getTime();
    return new Date(i.contactedAt).getTime();
  };
  items.sort((a, b) => timeOf(b) - timeOf(a));
  return items.slice(0, 200);
}

// ── My children ───────────────────────────────────────────────────────────
//
// Under-16s cannot sign in — a guardian holds the record on their behalf — and
// `POST /api/members` needs `branch:write`, so until now the only routes a
// child could enter by were the first-time-visitor form and the baby
// naming/dedication forms. An existing member whose children already attend
// had no route at all; their kids were either in the system from before or
// never.
//
// These two functions are that route. They are deliberately narrow:
//
//   * A parent may CREATE a child and is recorded as its guardian. They are
//     the source of the data, so self-asserted guardianship over a record
//     they just made carries no real risk.
//   * A parent may NOT link themselves to a child that already exists. That
//     is the actual attack surface — claiming guardianship of somebody else's
//     child — and it stays with the admins who can verify it.

/** Children the caller is an active guardian of. */
export async function listMyChildren(db: Database, auth: AuthContext) {
  return db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      dateOfBirth: members.dateOfBirth,
      gender: members.gender,
      memberType: members.memberType,
      photoUrl: members.photoUrl,
      homeBranchId: members.homeBranchId,
      relationship: memberGuardians.relationship,
      isPrimaryGuardian: memberGuardians.isPrimary,
      createdAt: members.createdAt,
    })
    .from(memberGuardians)
    .innerJoin(members, eq(memberGuardians.memberId, members.id))
    .where(
      and(
        eq(memberGuardians.guardianMemberId, auth.memberId),
        eq(memberGuardians.isActive, true),
        eq(members.isActive, true),
      ),
    )
    .orderBy(members.dateOfBirth);
}

/**
 * Add a child to the caller's own record.
 *
 * The child is minted through `createMemberShell`, the same path the forms
 * use, so there is one way a child record comes into being rather than two
 * that drift. It lands in the caller's active branch with no usable login.
 */
export async function addMyChild(
  db: Database,
  auth: AuthContext,
  data: {
    firstName: string;
    lastName: string;
    dateOfBirth: string;
    gender?: 'Male' | 'Female';
    relationship?: string;
  },
) {
  // The record is typed `child` and the U16 protections hang off that, so an
  // adult must not be filed as one. Checked server-side: the client's date
  // picker is a convenience, not a guarantee.
  if (!isMinorMember({ dateOfBirth: data.dateOfBirth })) {
    throw new ValidationError(
      `A child record is for someone under ${MINOR_AGE_THRESHOLD}. For an adult, ask your branch admin to add them as a member.`,
    );
  }

  const [guardian] = await db
    .select({
      homeBranchId: members.homeBranchId,
      secondaryBranchId: members.secondaryBranchId,
      isAtSecondaryBranch: members.isAtSecondaryBranch,
    })
    .from(members)
    .where(eq(members.id, auth.memberId))
    .limit(1);
  if (!guardian) throw new NotFoundError('Member not found');

  const branchId =
    guardian.isAtSecondaryBranch && guardian.secondaryBranchId !== null
      ? guardian.secondaryBranchId
      : guardian.homeBranchId;

  // Re-adding the same child is a slip, not an intention — a parent who taps
  // twice should not end up with twins. Matched on name + date of birth among
  // the children this guardian already holds.
  const existing = await listMyChildren(db, auth);
  const duplicate = existing.find(
    (ch) =>
      ch.firstName.trim().toLowerCase() === data.firstName.trim().toLowerCase() &&
      ch.lastName.trim().toLowerCase() === data.lastName.trim().toLowerCase() &&
      ch.dateOfBirth === data.dateOfBirth,
  );
  if (duplicate) {
    throw new ConflictError(`${data.firstName} is already on your record`);
  }

  const childId = await createMemberShell(db, branchId, {
    firstName: data.firstName.trim(),
    lastName: data.lastName.trim(),
    dateOfBirth: data.dateOfBirth,
    gender: data.gender ?? null,
    memberType: 'child',
    guardians: [
      {
        memberId: auth.memberId,
        relationship: data.relationship ?? null,
        isPrimary: true,
      },
    ],
  });

  const [child] = await db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      dateOfBirth: members.dateOfBirth,
      gender: members.gender,
      memberType: members.memberType,
      homeBranchId: members.homeBranchId,
    })
    .from(members)
    .where(eq(members.id, childId))
    .limit(1);

  return child!;
}
