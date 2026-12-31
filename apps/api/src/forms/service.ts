import { eq, and, or, ilike, sql, desc, inArray, count } from 'drizzle-orm';
import type { Database } from '@kairos/database';
import { authHasCapability } from '../lib/grants';
import {
  formSubmissions,
  members,
  newBelieverEnrollments,
  branchDepartments,
  departments,
  departmentMembers,
  branches,
} from '@kairos/database';
import type { AuthContext, FormType } from '@kairos/types';
import { FormType as FormTypeEnum, isMinorMember } from '@kairos/types';
import {
  NotFoundError,
  ForbiddenError,
  ValidationError,
  ConflictError,
  paginatedResponse,
} from '@kairos/utils';
import { createEnrollmentInternal } from '../new-believers/service';
import { createMemberShell, linkGuardians, type GuardianLink } from '../lib/member-shell';
import { ADMIN_DEPARTMENT } from '../lib/department-names';
import { dispatchNotification } from '../notifications/service';
import { resolveBranchAuthority } from '../notifications/recipients';
import { NotificationEventType, AuditAction, AuditOutcome } from '@kairos/types';
import { recordAuditEvent, type RequestContext } from '../audit/service';

const FORM_TYPE_LABELS: Record<string, string> = {
  first_time_visitor: 'first-time visitor',
  baptism: 'baptism request',
  testimony: 'testimony',
  baby_naming: 'baby naming',
  baby_dedication: 'baby dedication',
  altar_call: 'altar call',
  signature_request: 'signature request',
  marriage_pack: 'marriage pack request',
  kgroup_host: 'K-group host offer',
};

function formSubmissionPortalUrl(submissionId: string): string {
  const base = process.env['FRONTEND_URL'] ?? 'http://localhost:3002';
  return `${base}/forms/submissions/${submissionId}`;
}

async function dispatchFormSubmissionReceived(
  db: Database,
  auth: AuthContext,
  formType: string,
  branchId: string,
  row: { id: string; subjectMemberId: string | null },
) {
  const formLabel = FORM_TYPE_LABELS[formType] ?? formType;
  const branchAuth = await resolveBranchAuthority(db, branchId);
  const recipients = branchAuth.filter((id) => id !== auth.memberId);
  if (recipients.length === 0) return;

  const [submitter] = await db
    .select({ firstName: members.firstName, lastName: members.lastName })
    .from(members)
    .where(eq(members.id, auth.memberId));
  const submittedByName = submitter
    ? `${submitter.firstName} ${submitter.lastName ?? ''}`.trim()
    : null;

  let subjectName = 'a new visitor';
  if (row.subjectMemberId) {
    const [subject] = await db
      .select({ firstName: members.firstName, lastName: members.lastName })
      .from(members)
      .where(eq(members.id, row.subjectMemberId));
    if (subject) {
      subjectName = `${subject.firstName} ${subject.lastName ?? ''}`.trim();
    }
  }

  await dispatchNotification(db, {
    eventType: NotificationEventType.FormsSubmissionReceived,
    recipientMemberIds: recipients,
    branchId,
    subjectType: 'form_submission',
    subjectId: row.id,
    payload: {
      formLabel,
      subjectName,
      submittedByName,
      portalUrl: formSubmissionPortalUrl(row.id),
    },
  });
}
import {
  payloadSchemaByFormType,
  isVisitorUnder16,
  type ListSubmissionsQuery,
  type ListMySubmissionsQuery,
  type UpdateSubmissionInput,
  type ExportSubmissionsQuery,
  type MemberSearchQuery,
  type ArchiveAttendeesInput,
  type FirstTimeVisitorPayload,
  type BaptismPayload,
  type SignatureRequestPayload,
  type MarriagePackPayload,
  type KGroupHostPayload,
  type TestimonyPayload,
  type BabyPayload,
} from './schemas';

// ── Constants ──────────────────────────────────────────────

/** Attendee shells older than this with no engagement are eligible for manual archive. */
export const DORMANT_ATTENDEE_DAYS = 30;

/** Visitor shells older than this with no engagement are eligible for manual archive.
 *  Same threshold as attendees because both cohorts are cleaned up by the same
 *  Admin-dept surface; if the visitor stuck around they'd have been promoted to
 *  attendee by the Phase D cron already. */
export const DORMANT_VISITOR_DAYS = 30;

const MEMBER_SEARCH_LIMIT = 10;

// ── Helpers ────────────────────────────────────────────────

/** Admin/pastor bypass; everyone else must match their own branch. */
/**
 * This used to have no grant path at all: a platform admin passed, and
 * everyone else was pinned to `auth.branchId`. Cross-branch reach therefore
 * came entirely from the scope-less checks above it, which is why a Branch
 * Data Admin for one branch could read forms for every branch — the gate that
 * should have caught it had never heard of grants.
 *
 * The admin early-return is gone because `matchesCapability` short-circuits on
 * `systemRole === 'admin'` itself, so there is now one path rather than two.
 */
function enforceBranchScope(auth: AuthContext, branchId?: string) {
  if (!branchId || branchId === auth.branchId) return;
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return;
  throw new ForbiddenError('You can only access forms data for your branch');
}

// ── Persona-scope helpers (Phase 1: per-form visibility matrix) ──

/** Whether the caller is an active member of the seeded "Admin" branch_department in branchId. */
async function isInAdminDepartment(
  db: Database,
  memberId: string,
  branchId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: departmentMembers.id })
    .from(departmentMembers)
    .innerJoin(branchDepartments, eq(departmentMembers.branchDepartmentId, branchDepartments.id))
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(departmentMembers.memberId, memberId),
        eq(departmentMembers.isActive, true),
        eq(branchDepartments.branchId, branchId),
        eq(branchDepartments.isActive, true),
        eq(departments.departmentName, ADMIN_DEPARTMENT),
      ),
    )
    .limit(1);
  return !!row;
}

/** Whether the caller is the lead or deputy of the seeded "Admin" branch_department in branchId. */
async function isAdminDeptLeader(
  db: Database,
  memberId: string,
  branchId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: branchDepartments.id })
    .from(branchDepartments)
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(branchDepartments.branchId, branchId),
        eq(branchDepartments.isActive, true),
        eq(departments.departmentName, ADMIN_DEPARTMENT),
        or(
          eq(branchDepartments.leadMemberId, memberId),
          eq(branchDepartments.deputyMemberId, memberId),
        ),
      ),
    )
    .limit(1);
  return !!row;
}

/** Whether the caller is the lead or deputy of the seeded "New Believers" branch_department in branchId. */
async function isNewBelieversDeptLeader(
  db: Database,
  memberId: string,
  branchId: string,
): Promise<boolean> {
  const [row] = await db
    .select({ id: branchDepartments.id })
    .from(branchDepartments)
    .innerJoin(departments, eq(branchDepartments.departmentId, departments.id))
    .where(
      and(
        eq(branchDepartments.branchId, branchId),
        eq(branchDepartments.isActive, true),
        eq(departments.departmentName, 'New Believers'),
        or(
          eq(branchDepartments.leadMemberId, memberId),
          eq(branchDepartments.deputyMemberId, memberId),
        ),
      ),
    )
    .limit(1);
  return !!row;
}

/** Form types reviewable by the "front-desk + discipleship" cluster. */
const FRONT_DESK_FORMS: FormType[] = [
  FormTypeEnum.AltarCall,
  FormTypeEnum.FirstTimeVisitor,
  FormTypeEnum.Baptism,
  // Logistics rather than pastoral care: somebody offering a room.
  FormTypeEnum.KGroupHost,
];

/** Form types reviewable only by Admin-dept leader, pastor, or admin. */
const PASTOR_ONLY_FORMS: FormType[] = [
  FormTypeEnum.BabyNaming,
  FormTypeEnum.BabyDedication,
  FormTypeEnum.Testimony,
  // A marriage enquiry should not sit in a front-desk queue, and signing a
  // document on the church's behalf is a pastor's call, not an office task.
  FormTypeEnum.MarriagePack,
  FormTypeEnum.SignatureRequest,
];

const ALL_FORM_TYPES: FormType[] = [...FRONT_DESK_FORMS, ...PASTOR_ONLY_FORMS];

/**
 * Returns the set of form types the caller can READ in `branchId`.
 *
 *   - admin: all types in any branch (caller passes the target branchId via the query)
 *   - pastor: all types in their own branch
 *   - admin-dept leader/deputy in branchId: all types (branch-superuser for forms)
 *   - admin-dept member in branchId: FRONT_DESK_FORMS only
 *   - NB-dept lead/deputy in branchId: FRONT_DESK_FORMS only
 *   - everyone else: empty
 */
async function getVisibleFormTypes(
  db: Database,
  auth: AuthContext,
  branchId: string,
): Promise<FormType[]> {
  if (auth.systemRole === 'admin') return ALL_FORM_TYPES;
  // RBAC Phase 4b: branch-tier admins (BSA/BDA) — only their own branch.
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) {
    return ALL_FORM_TYPES;
  }
  // Anything else: must match caller's branch
  if (!auth.branchId || branchId !== auth.branchId) return [];
  if (await isAdminDeptLeader(db, auth.memberId, branchId)) return ALL_FORM_TYPES;
  if (await isInAdminDepartment(db, auth.memberId, branchId)) return [...FRONT_DESK_FORMS];
  if (await isNewBelieversDeptLeader(db, auth.memberId, branchId)) return [...FRONT_DESK_FORMS];
  return [];
}

/** Attendees (dormant-shell cleanup) → admin-dept leader + pastor + admin only. */
async function canSeeAttendees(
  db: Database,
  auth: AuthContext,
  branchId: string,
): Promise<boolean> {
  if (auth.systemRole === 'admin') return true;
  if (authHasCapability(auth, 'branch:read', { kind: 'branch', id: branchId })) return true;
  if (!auth.branchId || branchId !== auth.branchId) return false;
  return isAdminDeptLeader(db, auth.memberId, branchId);
}

/**
 * The branch a forms read targets: the one asked for, else the caller's own,
 * and the scope check runs against whichever it resolved to.
 *
 * The one site in the sweep with a genuinely optional target, so the policy is
 * worth stating. Absent means "mine" — not "any branch", which is what the
 * scope-less check amounted to, and not "throw", because an unscoped forms
 * read is the ordinary case. Resolving absent to the caller's single grant
 * would be worse than either: it would silently re-point every unscoped forms
 * read at a branch the caller is not standing in.
 */
function resolveScopedBranchId(auth: AuthContext, branchId?: string): string {
  const target = branchId ?? auth.branchId;
  enforceBranchScope(auth, target);
  return target;
}

/**
 * Shared subject-resolution pattern used by every matching form. Captures the
 * common ladder that altar_call and first_time_visitor independently grew:
 *
 *   1. explicit `explicitSubjectMemberId` → verify it's a member in this branch
 *      (NotFound if missing, Forbidden if cross-branch); return its id.
 *   2. else if `phone` is present → exact match against an ACTIVE in-branch
 *      member; return its id.
 *   3. else apply `onNoMatch`:
 *        - `{ mode: 'mint', memberType, ... }` runs the GLOBAL-phone ConflictError
 *          guard (the phone unique index is cross-branch) then mints a shell and
 *          returns the new id.
 *        - `{ mode: 'linkOnly' }` returns null (match-or-nothing; never mints).
 *
 * The query ORDER here (explicit-subject OR (in-branch phone → global phone))
 * mirrors the original inline blocks exactly so the mocked-Drizzle select
 * sequences in the existing tests stay valid.
 */
type OnNoMatch =
  | {
      mode: 'mint';
      memberType: 'attendee' | 'visitor' | 'child';
      middleName?: string | null;
      dateOfBirth?: string | null;
      gender?: 'Male' | 'Female' | null;
      email?: string;
      guardians?: GuardianLink[];
    }
  | { mode: 'linkOnly' };

async function resolveOrMintSubject(
  db: Database,
  _auth: AuthContext,
  branchId: string,
  opts: {
    explicitSubjectMemberId?: string;
    firstName: string;
    lastName: string;
    phone?: string | null;
    onNoMatch: OnNoMatch;
  },
): Promise<string | null> {
  // (1) explicit selection — verify it exists and is in the caller's branch
  if (opts.explicitSubjectMemberId) {
    const [subject] = await db
      .select({ id: members.id, branchId: members.homeBranchId })
      .from(members)
      .where(eq(members.id, opts.explicitSubjectMemberId))
      .limit(1);
    if (!subject) throw new NotFoundError('Member');
    if (subject.branchId !== branchId) {
      throw new ForbiddenError('You can only link to members in your branch');
    }
    return subject.id;
  }

  const phone = opts.phone?.trim();

  // (2) phone safety-net — active member in branch with exact phone match
  if (phone && phone.length > 0) {
    const [byPhone] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.homeBranchId, branchId),
          eq(members.isActive, true),
          eq(members.phone, phone),
        ),
      )
      .limit(1);
    if (byPhone) return byPhone.id;
  }

  // (3) no match — apply the caller's policy
  if (opts.onNoMatch.mode === 'linkOnly') return null;

  // mint mode: the phone unique index (idx_members_phone_active) is GLOBAL across
  // branches, so before minting a shell, check whether an active member elsewhere
  // already owns this phone — otherwise the INSERT would hit the constraint as a
  // raw 500. Only meaningful when a phone is actually supplied.
  if (phone && phone.length > 0) {
    const [phoneOwner] = await db
      .select({ id: members.id })
      .from(members)
      .where(and(eq(members.isActive, true), eq(members.phone, phone)))
      .limit(1);
    if (phoneOwner) {
      throw new ConflictError(
        'A member with this phone number already exists in another branch. Link them via search, or use different contact details.',
      );
    }
  }

  return createMemberShell(db, branchId, {
    firstName: opts.firstName,
    lastName: opts.lastName,
    phone: phone && phone.length > 0 ? phone : null,
    email: opts.onNoMatch.email,
    middleName: opts.onNoMatch.middleName ?? null,
    dateOfBirth: opts.onNoMatch.dateOfBirth ?? null,
    gender: opts.onNoMatch.gender ?? null,
    memberType: opts.onNoMatch.memberType,
    guardians: opts.onNoMatch.guardians ?? [],
  });
}

/** Find the linked member's active enrollment, or create one via the shared helper.
 *  Returns the enrollment id. Idempotent — never duplicates. */
async function ensureEnrollment(
  db: Database,
  memberId: string,
  branchId: string,
): Promise<string> {
  const [existing] = await db
    .select({ id: newBelieverEnrollments.id })
    .from(newBelieverEnrollments)
    .where(
      and(
        eq(newBelieverEnrollments.memberId, memberId),
        eq(newBelieverEnrollments.branchId, branchId),
        eq(newBelieverEnrollments.isActive, true),
      ),
    )
    .limit(1);

  if (existing) return existing.id;

  // The altar-call flow is open to any member and already branch-scoped at the submission
  // boundary, so it calls the gate-free enrollment core directly rather than the
  // admin/pastor-gated public createEnrollment.
  const enrollment = await createEnrollmentInternal(db, { memberId, branchId });
  return enrollment.id;
}

// ── Submit ─────────────────────────────────────────────────

/**
 * Phase 2 consent envelope. The Zod `submitFormSchema` enforces these as REQUIRED
 * fields at the route boundary — production callers always send them. The service
 * accepts them as optional only so that the existing unit tests (which submit
 * raw bodies without consent) keep compiling; a missing envelope at runtime falls
 * back to "consent at the moment of submission, current policy version".
 */
interface ConsentEnvelope {
  consentGivenAt?: string;
  consentPolicyVersion?: string;
}

const DEFAULT_CONSENT_POLICY_VERSION = '2026-06-v1';

/** Builds the 3 consent columns to merge into every form_submissions insert. */
function consentFields(auth: AuthContext, body: ConsentEnvelope) {
  return {
    consentGivenAt: body.consentGivenAt ? new Date(body.consentGivenAt) : new Date(),
    consentBy: auth.memberId,
    consentPolicyVersion: body.consentPolicyVersion ?? DEFAULT_CONSENT_POLICY_VERSION,
  };
}

export async function submitForm(
  db: Database,
  auth: AuthContext,
  formType: string,
  body: {
    subjectMemberId?: string;
    branchId?: string;
    payload: Record<string, unknown>;
    consentGivenAt?: string;
    consentPolicyVersion?: string;
  },
) {
  const schema = payloadSchemaByFormType[formType as keyof typeof payloadSchemaByFormType];
  if (!schema) throw new NotFoundError('Form type');

  const parsed = schema.safeParse(body.payload);
  if (!parsed.success) {
    // Prefix the failing field so the message is actionable ("phone: Required")
    // rather than a bare "Required". Preserves Zod's own message (incl. the
    // helpful enum lists) and just names the offending field.
    const issue = parsed.error.errors[0];
    const field = issue?.path.join('.');
    throw new ValidationError(
      field ? `${field}: ${issue!.message}` : (issue?.message ?? 'Invalid form payload'),
    );
  }
  const payload = parsed.data;

  // A caller may capture for another branch via `body.branchId`, but only one
  // they can actually read. Anyone else is pinned to their own branch and the
  // body value is ignored rather than refused — this is a capture path, and
  // silently recording the submission where the person actually is beats
  // failing a visitor's form over a field the client filled in.
  //
  // The capability is checked against the branch ASKED FOR. Scope-less, it
  // asked "do you administer anything", so one branch's admin could file a
  // submission against any branch in the church.
  const requested = body.branchId;
  const branchId =
    requested && authHasCapability(auth, 'branch:read', { kind: 'branch', id: requested })
      ? requested
      : auth.branchId;
  enforceBranchScope(auth, branchId);

  const row = await submitFormByType(db, auth, branchId, formType, body, payload);
  await dispatchFormSubmissionReceived(db, auth, formType, branchId, row);
  return row;
}

async function submitFormByType(
  db: Database,
  auth: AuthContext,
  branchId: string,
  formType: string,
  body: {
    subjectMemberId?: string;
    branchId?: string;
    payload: Record<string, unknown>;
    consentGivenAt?: string;
    consentPolicyVersion?: string;
  },
  payload: Record<string, unknown>,
) {
  // Per-form matching policies. Each resolves a subject via the shared
  // `resolveOrMintSubject` ladder, varying only in the no-match policy.
  if (formType === 'first_time_visitor') {
    return submitFirstTimeVisitor(db, auth, branchId, body, payload as FirstTimeVisitorPayload);
  }
  if (formType === 'baptism') {
    return submitBaptism(db, auth, branchId, body, payload as BaptismPayload);
  }
  if (formType === 'testimony') {
    return submitTestimony(db, auth, branchId, body, payload as TestimonyPayload);
  }
  if (formType === 'baby_naming' || formType === 'baby_dedication') {
    return submitBabyForm(db, auth, branchId, formType, body, payload as BabyPayload);
  }

  if (formType === 'signature_request') {
    return submitSignatureRequest(db, auth, branchId, body, payload as SignatureRequestPayload);
  }
  if (formType === 'marriage_pack') {
    return submitMarriagePack(db, auth, branchId, body, payload as MarriagePackPayload);
  }
  if (formType === 'kgroup_host') {
    return submitKGroupHost(db, auth, branchId, body, payload as KGroupHostPayload);
  }

  if (formType === 'altar_call') {
    // ── altar_call: match-or-mint an attendee, then ensure enrollment ──
    const ac = payload as { firstName: string; lastName: string; phone: string };
    const subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
      explicitSubjectMemberId: body.subjectMemberId,
      firstName: ac.firstName,
      lastName: ac.lastName,
      phone: ac.phone,
      onNoMatch: { mode: 'mint', memberType: 'attendee' },
    });
    // mint mode always yields an id (match, or a freshly minted shell).
    const enrollmentId = await ensureEnrollment(db, subjectMemberId!, branchId);
    const [row] = await db
      .insert(formSubmissions)
      .values({
        formType,
        branchId,
        submittedBy: auth.memberId,
        subjectMemberId,
        payload,
        status: 'converted',
        linkedEntityType: 'new_believer_enrollment',
        linkedEntityId: enrollmentId,
        ...consentFields(auth, body),
      })
      .returning();
    return row!;
  }

  // Generic fallback — store-only for any future form without a matching policy.
  const [row] = await db
    .insert(formSubmissions)
    .values({
      formType,
      branchId,
      submittedBy: auth.memberId,
      subjectMemberId: null,
      payload,
      status: 'new',
      linkedEntityType: null,
      linkedEntityId: null,
      ...consentFields(auth, body),
    })
    .returning();
  return row!;
}

// ── First-time visitor: create-or-link shell + child shells ──
// `FirstTimeVisitorPayload` is derived from the Zod schema (z.infer) in schemas.ts
// so the service can't drift from validation.

/**
 * First-time-visitor submission. Mirrors the altar_call shell pattern (match an
 * existing member by name+phone, else mint a shell) but WITHOUT new-believer
 * enrollment — there is no decision-for-Christ branch here. The subject shell is
 * a `child` when the visitor is under 16, else a `visitor`. Each entry in the
 * `children` array becomes a `child` shell linked to the subject
 * through `member_guardians`. Interest/source live in the payload only (no auto join in
 * v1). Status stays `new` — never auto-converted.
 */
/**
 * How the first-time-visitor subject was resolved. `'linked'` (an explicit id)
 * and `'matched'` (the phone safety-net) are both PRE-EXISTING members;
 * `'minted'` means this submission created the record. Only `'minted'` may
 * receive a guardian link — see (d-ii) in `submitFirstTimeVisitor`.
 */
type SubjectOrigin = 'linked' | 'matched' | 'minted';

async function submitFirstTimeVisitor(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: FirstTimeVisitorPayload,
) {
  const under16 = isVisitorUnder16(payload as Record<string, unknown>);
  let subjectMemberId: string | null = null;
  // Where the subject came from. 'linked' and 'matched' are both PRE-EXISTING
  // members; only 'minted' was created by this submission. The guardian write
  // at (d-ii) keys off this and nothing else.
  let subjectOrigin: SubjectOrigin | null = null;
  // The stored age facts for a pre-existing subject, read off the row the
  // lookup already fetched (see Check D below). Null for a minted subject,
  // which has no stored record to consult — it IS the record.
  let storedSubject: { memberType: string | null; dateOfBirth: string | null } | null = null;

  if (body.subjectMemberId) {
    // (a) explicit selection — must exist and be in the caller's branch
    const [subject] = await db
      .select({
        id: members.id,
        branchId: members.homeBranchId,
        // Widened for Check D rather than re-queried: the row is already here.
        memberType: members.memberType,
        dateOfBirth: members.dateOfBirth,
      })
      .from(members)
      .where(eq(members.id, body.subjectMemberId))
      .limit(1);
    if (!subject) throw new NotFoundError('Member');
    if (subject.branchId !== branchId) {
      throw new ForbiddenError('You can only link to members in your branch');
    }
    subjectMemberId = subject.id;
    subjectOrigin = 'linked';
    storedSubject = { memberType: subject.memberType, dateOfBirth: subject.dateOfBirth };
  } else if (payload.phone && payload.phone.trim().length > 0) {
    // (b) phone safety-net — active member in branch with exact phone match.
    //     This resolves a pre-existing member too, on the phone number alone,
    //     so it is just as much a guardian-attachment vector as (a): any gate
    //     keyed only on body.subjectMemberId would leave the hole open.
    const [byPhone] = await db
      .select({
        id: members.id,
        // Widened for Check D rather than re-queried, as in (a).
        memberType: members.memberType,
        dateOfBirth: members.dateOfBirth,
      })
      .from(members)
      .where(
        and(
          eq(members.homeBranchId, branchId),
          eq(members.isActive, true),
          eq(members.phone, payload.phone),
        ),
      )
      .limit(1);

    if (byPhone) {
      subjectMemberId = byPhone.id;
      subjectOrigin = 'matched';
      storedSubject = { memberType: byPhone.memberType, dateOfBirth: byPhone.dateOfBirth };
    } else {
      // (c) phone unique index is GLOBAL — bail with a Conflict before the INSERT
      //     would hit the constraint as a raw 500.
      const [phoneOwner] = await db
        .select({ id: members.id })
        .from(members)
        .where(and(eq(members.isActive, true), eq(members.phone, payload.phone)))
        .limit(1);
      if (phoneOwner) {
        throw new ConflictError(
          'A member with this phone number already exists in another branch. Link them via search, or use different contact details.',
        );
      }
    }
  }

  // Check D — a pre-existing subject's age comes from the stored record, never
  // from the payload. The payload's answer about somebody else's age is a third
  // party's assertion; where it contradicts the record, refuse instead of
  // acting on either. An under-16 claim over a stored adult is the
  // adult-targeting variant of the guardian-attachment attack, and it is worth
  // refusing outright because a guardian link over an adult grants read AND
  // write on their health record.
  //
  // The inverse mismatch (payload says 16+, stored row is a minor) is harmless:
  // no guardian write happens either way, so it is accepted as submitted.
  // A greeter correctly linking an existing child gets isMinorMember === true
  // here and sails through.
  if (storedSubject && under16 && !isMinorMember(storedSubject)) {
    throw new ValidationError(
      'The person you linked is recorded as 16 or over. Unlink them to record a new under-16 visitor, or ask an admin to correct their date of birth.',
    );
  }

  // (d) no match — mint the visitor/child shell
  if (!subjectMemberId) {
    subjectMemberId = await createMemberShell(db, branchId, {
      firstName: payload.firstName,
      lastName: payload.lastName,
      middleName: payload.middleName ?? null,
      dateOfBirth: payload.dateOfBirth ?? null,
      gender: payload.gender ?? null,
      phone: payload.phone ?? null,
      email: payload.email,
      memberType: under16 ? 'child' : 'visitor',
    });
    subjectOrigin = 'minted';
  }

  // (d-ii) link the under-16 subject to the guardian the form insisted on —
  // but ONLY when this submission created the subject.
  //
  // The schema refuses the submission without a guardian for an under-16
  // visitor, and that answer needs somewhere to live: anything that later asks
  // "who is responsible for this child" — the safeguarding review page,
  // minor-record access — would otherwise say nobody.
  //
  // Gated on `subjectOrigin === 'minted'` because a guardian link is itself the
  // access-control decision for a child's record: being a linked guardian is
  // what grants the unredacted member row and read/write on the health record
  // (apps/api/src/members/service.ts:130). This route is open to any
  // authenticated member — correctly, since ordinary members legitimately
  // submit this form — so writing a link against a subject the submission did
  // not create would let any member claim another family's child.
  //
  // That is the rule /api/me/children already states in the codebase's own
  // words, at apps/api/src/me/service.ts:1004-1017: a parent MAY create a
  // child and be recorded as its guardian, because they are the source of the
  // data and self-asserted guardianship over a record they just made carries
  // no real risk; a parent may NOT link themselves to a child that already
  // exists, because that is the actual attack surface and it stays with the
  // admins who can verify it. This block was the only path in the API that
  // wrote a guardian row against a pre-existing member.
  //
  // A pre-existing subject is still ACCEPTED — the submission is a legitimate
  // front-desk capture and only the guardian mutation is refused. The
  // submitted guardian fields stay in the payload verbatim and the row carries
  // `guardianLinkPending`, so a human can confirm the claim. Holding
  // unverified claims is what the triage queue is for.
  let guardianLinked = false;
  if (subjectOrigin === 'minted' && under16 && payload.guardianMemberId) {
    const [guardian] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.id, payload.guardianMemberId),
          eq(members.homeBranchId, branchId),
          eq(members.isActive, true),
        ),
      )
      .limit(1);
    // A typed guardian name (the pick-or-type fallback) resolves to no member
    // and stays in the payload only — there is nobody to link to.
    if (guardian) {
      await linkGuardians(db, subjectMemberId, [{ memberId: guardian.id, isPrimary: true }]);
      guardianLinked = true;
    }
  }

  // A guardian MEMBER was named and no link was written → a human has to look
  // at it. Two ways to get here: the subject pre-existed (refused above), or
  // the subject was minted but the named member did not resolve in this branch
  // — a stale or cross-branch pick that would otherwise vanish silently.
  //
  // A typed-only guardianName is deliberately NOT pending: pick-or-type exists
  // because a visiting child's guardian is often not in the directory, so an
  // unresolvable name is the designed normal case, and there is no member to
  // confirm a link against.
  const guardianLinkPending = under16 && !!payload.guardianMemberId && !guardianLinked;

  // (e) mint a child shell per entry, linked to the subject as its guardian
  const childMemberIds: string[] = [];
  if (payload.broughtChildren === true && payload.children) {
    for (const child of payload.children) {
      const childId = await createMemberShell(db, branchId, {
        firstName: child.firstName,
        lastName: child.lastName,
        dateOfBirth: child.dateOfBirth ?? null,
        gender: child.gender ?? null,
        memberType: 'child',
        guardians: subjectMemberId
          ? [{ memberId: subjectMemberId, isPrimary: true }]
          : [],
      });
      childMemberIds.push(childId);
    }
  }

  // (f) record the submission — linked but NOT converted. Minted child ids are
  //     persisted on the payload so the triage drawer can surface them; the
  //     guardian links live in member_guardians. The submitted guardian fields
  //     ride along untouched: a withheld link is still a claim worth keeping.
  const enrichedPayload = {
    ...payload,
    childMemberIds,
    ...(guardianLinkPending ? { guardianLinkPending: true } : {}),
  };

  const [row] = await db
    .insert(formSubmissions)
    .values({
      formType: 'first_time_visitor',
      branchId,
      submittedBy: auth.memberId,
      subjectMemberId,
      payload: enrichedPayload,
      // 'new' already means "a human must look at this" — a pending guardian
      // link needs no separate status.
      status: 'new',
      linkedEntityType: 'member',
      linkedEntityId: subjectMemberId,
      ...consentFields(auth, body),
    })
    .returning();
  // Surfaced on the response so the client can explain what was and was not
  // recorded. The sentence itself belongs to FORM_DEFINITIONS, not the API.
  return { ...row!, guardianLinkPending };
}

// ── Baptism / testimony / baby: shared insert ──────────────

/** Insert a non-converting submission, deriving the linked-entity columns from
 *  whether a subject was resolved. Used by the link/match forms. */
async function insertFormSubmission(
  db: Database,
  auth: AuthContext,
  body: ConsentEnvelope,
  data: {
    formType: string;
    branchId: string;
    submittedBy: string;
    subjectMemberId: string | null;
    payload: unknown;
  },
) {
  const [row] = await db
    .insert(formSubmissions)
    .values({
      formType: data.formType,
      branchId: data.branchId,
      submittedBy: data.submittedBy,
      subjectMemberId: data.subjectMemberId,
      payload: data.payload,
      status: 'new',
      linkedEntityType: data.subjectMemberId ? 'member' : null,
      linkedEntityId: data.subjectMemberId,
      ...consentFields(auth, body),
    })
    .returning();
  return row!;
}

/** Split a single full-name string into first/last for a child shell. The first
 *  whitespace-token is the first name, the remainder the last name (a lone token
 *  fills both). Clamped to the members.firstName/lastName varchar(100) limit. */
function splitFullName(full: string): { firstName: string; lastName: string } {
  const trimmed = full.trim();
  const parts = trimmed.split(/\s+/);
  const first = parts[0] ?? trimmed;
  const last = parts.length > 1 ? parts.slice(1).join(' ') : (parts[0] ?? trimmed);
  return { firstName: first.slice(0, 100), lastName: last.slice(0, 100) };
}

// ── Baptism: match an existing member, else mint an attendee shell ──
async function submitBaptism(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: BaptismPayload,
) {
  const subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
    explicitSubjectMemberId: body.subjectMemberId,
    firstName: payload.firstName,
    lastName: payload.lastName,
    phone: payload.phone,
    onNoMatch: { mode: 'mint', memberType: 'attendee' },
  });
  return insertFormSubmission(db, auth, body, {
    formType: 'baptism',
    branchId,
    submittedBy: auth.memberId,
    subjectMemberId,
    payload,
  });
}

// ── Signature request: link only, NEVER mint. The church is vouching for
//    somebody; a shell record minted from the request itself would be the
//    church vouching for a person it has no record of. An unmatched request
//    still files, with no subject, and the reviewer decides. ──
async function submitSignatureRequest(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: SignatureRequestPayload,
) {
  const subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
    explicitSubjectMemberId: body.subjectMemberId,
    firstName: payload.firstName,
    lastName: payload.lastName,
    phone: payload.phone,
    onNoMatch: { mode: 'linkOnly' },
  });
  return insertFormSubmission(db, auth, body, {
    formType: 'signature_request',
    branchId,
    submittedBy: auth.memberId,
    subjectMemberId,
    payload,
  });
}

// ── Marriage pack: match or mint, like baptism. An enquiry from somebody
//    the directory does not hold yet is still an enquiry worth keeping. ──
async function submitMarriagePack(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: MarriagePackPayload,
) {
  const subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
    explicitSubjectMemberId: body.subjectMemberId,
    firstName: payload.firstName,
    lastName: payload.lastName,
    phone: payload.phone,
    onNoMatch: { mode: 'mint', memberType: 'attendee' },
  });
  return insertFormSubmission(db, auth, body, {
    formType: 'marriage_pack',
    branchId,
    submittedBy: auth.memberId,
    subjectMemberId,
    payload,
  });
}

// ── K-group host: match or mint. Somebody offering a room is somebody the
//    church wants on file whether or not they were already. ──
async function submitKGroupHost(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: KGroupHostPayload,
) {
  const subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
    explicitSubjectMemberId: body.subjectMemberId,
    firstName: payload.firstName,
    lastName: payload.lastName,
    phone: payload.phone,
    onNoMatch: { mode: 'mint', memberType: 'attendee' },
  });
  return insertFormSubmission(db, auth, body, {
    formType: 'kgroup_host',
    branchId,
    submittedBy: auth.memberId,
    subjectMemberId,
    payload,
  });
}

// ── Testimony: link to an existing member only; never mint. Skip matching
//    entirely when the giver opts to share anonymously. ──
async function submitTestimony(
  db: Database,
  auth: AuthContext,
  branchId: string,
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: TestimonyPayload,
) {
  let subjectMemberId: string | null = null;
  if (!payload.shareAnonymously) {
    subjectMemberId = await resolveOrMintSubject(db, auth, branchId, {
      explicitSubjectMemberId: body.subjectMemberId,
      firstName: payload.firstName,
      lastName: payload.lastName,
      phone: payload.phone,
      onNoMatch: { mode: 'linkOnly' },
    });
  }
  return insertFormSubmission(db, auth, body, {
    formType: 'testimony',
    branchId,
    submittedBy: auth.memberId,
    subjectMemberId,
    payload,
  });
}

// ── Baby naming / dedication: the subject is the baby, minted as a `child`
//    shell. An existing parent (explicit pick from the typeahead, else an
//    in-branch member matching parentContactPhone) is linked as the baby's
//    guardian. The parent is never minted — fathersName/mothersName don't split
//    cleanly into first/last, and the agreed policy is link-only for the parent.
async function submitBabyForm(
  db: Database,
  auth: AuthContext,
  branchId: string,
  formType: 'baby_naming' | 'baby_dedication',
  body: { subjectMemberId?: string } & ConsentEnvelope,
  payload: BabyPayload,
) {
  // Both parents become guardians, each labelled. The form asks for father and
  // mother separately and now captures them as real member references on both
  // platforms, so recording one and discarding the other — which is all a
  // single guardian column could do — threw away information we had asked for.
  const guardians: GuardianLink[] = [];

  if (body.subjectMemberId) {
    const [parent] = await db
      .select({ id: members.id, branchId: members.homeBranchId })
      .from(members)
      .where(eq(members.id, body.subjectMemberId))
      .limit(1);
    if (!parent) throw new NotFoundError('Member');
    if (parent.branchId !== branchId) {
      throw new ForbiddenError('You can only link to members in your branch');
    }
    // The person the submitter searched for is who to contact first.
    guardians.push({ memberId: parent.id, isPrimary: true });
  }

  // The two parent references. Validated against the branch like any other
  // cross-member link; a reference that does not resolve in this branch is
  // skipped rather than fatal, because the rest of the submission is still
  // worth keeping and the name is preserved in the payload either way.
  const parentRefs: Array<{ id: string | undefined; relationship: string }> = [
    { id: payload.fatherMemberId, relationship: 'Father' },
    { id: payload.motherMemberId, relationship: 'Mother' },
  ];
  for (const ref of parentRefs) {
    if (!ref.id) continue;
    const [m] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(eq(members.id, ref.id), eq(members.homeBranchId, branchId), eq(members.isActive, true)),
      )
      .limit(1);
    if (m) guardians.push({ memberId: m.id, relationship: ref.relationship });
  }

  // Phone match is the last resort — an explicit reference beats guessing from
  // a contact number, so this only runs when nobody was named at all.
  if (guardians.length === 0 && payload.parentContactPhone?.trim()) {
    const [byPhone] = await db
      .select({ id: members.id })
      .from(members)
      .where(
        and(
          eq(members.homeBranchId, branchId),
          eq(members.isActive, true),
          eq(members.phone, payload.parentContactPhone.trim()),
        ),
      )
      .limit(1);
    if (byPhone) guardians.push({ memberId: byPhone.id, isPrimary: true });
  }

  const { firstName, lastName } = splitFullName(payload.babyFullName);
  const babyMemberId = await createMemberShell(db, branchId, {
    firstName,
    lastName,
    phone: null,
    dateOfBirth: payload.dateOfBirth ?? null,
    gender: payload.gender ?? null,
    memberType: 'child',
    guardians,
  });

  // The baby is the subject; the adults responsible for it live in
  // member_guardians. The ids are echoed onto the payload so the triage drawer
  // can show who was linked without a second query.
  const enrichedPayload = {
    ...payload,
    babyMemberId,
    ...(guardians.length > 0
      ? { matchedGuardianMemberIds: guardians.map((g) => g.memberId) }
      : {}),
  };

  const [row] = await db
    .insert(formSubmissions)
    .values({
      formType,
      branchId,
      submittedBy: auth.memberId,
      subjectMemberId: babyMemberId,
      payload: enrichedPayload,
      status: 'new',
      linkedEntityType: 'member',
      linkedEntityId: babyMemberId,
      ...consentFields(auth, body),
    })
    .returning();
  return row!;
}

// ── Member typeahead search ────────────────────────────────

export async function searchMembers(
  db: Database,
  auth: AuthContext,
  query: MemberSearchQuery,
) {
  const branchId = resolveScopedBranchId(auth, query.branchId);
  const term = `%${query.q}%`;

  return db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      phone: members.phone,
      memberType: members.memberType,
    })
    .from(members)
    .where(
      and(
        eq(members.homeBranchId, branchId),
        eq(members.isActive, true),
        or(
          ilike(members.firstName, term),
          ilike(members.lastName, term),
          ilike(sql`${members.firstName} || ' ' || ${members.lastName}`, term),
          ilike(members.phone, term),
        ),
      ),
    )
    .orderBy(members.lastName, members.firstName)
    .limit(MEMBER_SEARCH_LIMIT);
}

// ── Caller capabilities (drives /forms UI gating) ─────────

/**
 * Returns what form-review surfaces the caller can use in their own branch.
 * Admin sees all types regardless of branch; others see the per-form matrix
 * scoped to `auth.branchId`.
 */
export async function getMyFormsCapabilities(db: Database, auth: AuthContext) {
  const branchId = auth.branchId;
  if (!branchId && auth.systemRole !== 'admin') {
    return { visibleFormTypes: [] as FormType[], canSeeAttendees: false };
  }
  const targetBranchId = branchId ?? '';
  // Admin without a branchId is the cross-branch superuser — visible set is all.
  const visibleFormTypes = auth.systemRole === 'admin'
    ? ALL_FORM_TYPES
    : await getVisibleFormTypes(db, auth, targetBranchId);
  const canSeeAttendeesResult = auth.systemRole === 'admin'
    ? true
    : await canSeeAttendees(db, auth, targetBranchId);
  return { visibleFormTypes, canSeeAttendees: canSeeAttendeesResult };
}

// ── Submissions: list / get / update ───────────────────────

/**
 * List submissions filed by the caller. Unlike listSubmissions (leader-scoped
 * review surface), this returns anything the caller submitted regardless of
 * branch or form-type visibility rules — it's their own paper trail.
 */
/**
 * The select both submission lists share, in one place so the row type can be
 * derived from the query rather than written out beside it. `listSubmissions`
 * has two early exits that return an empty page without querying, and an
 * empty literal typed separately from the rows makes the function return a
 * union: a caller then reads `.data` and gets `never[] | SubmissionRow[]`.
 */
function selectSubmissionRows(db: Database) {
  return db
    .select({
      id: formSubmissions.id,
      formType: formSubmissions.formType,
      branchId: formSubmissions.branchId,
      branchName: branches.branchName,
      submittedBy: formSubmissions.submittedBy,
      subjectMemberId: formSubmissions.subjectMemberId,
      payload: formSubmissions.payload,
      status: formSubmissions.status,
      linkedEntityType: formSubmissions.linkedEntityType,
      linkedEntityId: formSubmissions.linkedEntityId,
      notes: formSubmissions.notes,
      createdAt: formSubmissions.createdAt,
      updatedAt: formSubmissions.updatedAt,
    })
    .from(formSubmissions)
    .innerJoin(branches, eq(formSubmissions.branchId, branches.id));
}

/** One page of either submission list. */
type SubmissionRow = Awaited<ReturnType<typeof selectSubmissionRows>>[number];

export async function listMySubmissions(
  db: Database,
  auth: AuthContext,
  query: ListMySubmissionsQuery,
) {
  const offset = (query.page - 1) * query.limit;
  const where = eq(formSubmissions.submittedBy, auth.memberId);

  const [rows, [total]] = await Promise.all([
    selectSubmissionRows(db)
      .where(where)
      .orderBy(desc(formSubmissions.createdAt))
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(formSubmissions).where(where),
  ]);

  return paginatedResponse(rows, total!.value, query.page, query.limit);
}

function submissionFilters(branchId: string, query: ListSubmissionsQuery | ExportSubmissionsQuery) {
  const conditions = [eq(formSubmissions.branchId, branchId)];
  if (query.formType) conditions.push(eq(formSubmissions.formType, query.formType));
  if (query.status) conditions.push(eq(formSubmissions.status, query.status));
  if (query.from) conditions.push(sql`${formSubmissions.createdAt} >= ${query.from}`);
  if (query.to) conditions.push(sql`${formSubmissions.createdAt} <= ${query.to}`);
  return conditions;
}

export async function listSubmissions(
  db: Database,
  auth: AuthContext,
  query: ListSubmissionsQuery,
) {
  const branchId = resolveScopedBranchId(auth, query.branchId);
  const offset = (query.page - 1) * query.limit;
  /** Both early exits leave before the query runs and still owe a real page. */
  const emptyPage = () => paginatedResponse<SubmissionRow>([], 0, query.page, query.limit);

  const visible = await getVisibleFormTypes(db, auth, branchId);
  if (visible.length === 0) return emptyPage();

  // If the caller filtered by formType, enforce that it's within their visible set.
  if (query.formType && !visible.includes(query.formType as FormType)) {
    return emptyPage();
  }

  const conditions = submissionFilters(branchId, query);
  // Hard-restrict to the caller's visible set (in addition to any explicit formType filter).
  conditions.push(inArray(formSubmissions.formType, visible));
  const where = and(...conditions);

  const [rows, [total]] = await Promise.all([
    selectSubmissionRows(db)
      .where(where)
      .orderBy(desc(formSubmissions.createdAt))
      .limit(query.limit)
      .offset(offset),
    db.select({ value: count() }).from(formSubmissions).where(where),
  ]);

  return paginatedResponse(rows, total!.value, query.page, query.limit);
}

export async function getSubmission(db: Database, auth: AuthContext, id: string) {
  const [row] = await db
    .select({
      id: formSubmissions.id,
      formType: formSubmissions.formType,
      branchId: formSubmissions.branchId,
      branchName: branches.branchName,
      submittedBy: formSubmissions.submittedBy,
      subjectMemberId: formSubmissions.subjectMemberId,
      payload: formSubmissions.payload,
      status: formSubmissions.status,
      linkedEntityType: formSubmissions.linkedEntityType,
      linkedEntityId: formSubmissions.linkedEntityId,
      notes: formSubmissions.notes,
      consentGivenAt: formSubmissions.consentGivenAt,
      consentBy: formSubmissions.consentBy,
      consentPolicyVersion: formSubmissions.consentPolicyVersion,
      createdAt: formSubmissions.createdAt,
      updatedAt: formSubmissions.updatedAt,
    })
    .from(formSubmissions)
    .innerJoin(branches, eq(formSubmissions.branchId, branches.id))
    .where(eq(formSubmissions.id, id))
    .limit(1);
  if (!row) throw new NotFoundError('Form submission');

  // Your own submission is yours to read back, whatever tier the form sits in.
  // The visibility tiers below decide who may REVIEW other people's
  // submissions; they were never meant to stop somebody seeing what they
  // themselves filled in. Without this, a member could list their own
  // submissions and then be refused every one of them, which is why neither
  // client had a detail screen to open.
  //
  // Checked before the branch scope on purpose: a member who has since moved
  // branches still submitted it.
  if (row.submittedBy && row.submittedBy === auth.memberId) return row;

  enforceBranchScope(auth, row.branchId);

  const visible = await getVisibleFormTypes(db, auth, row.branchId);
  if (!visible.includes(row.formType as FormType)) {
    throw new ForbiddenError('You do not have access to this form submission');
  }
  return row;
}

export async function updateSubmission(
  db: Database,
  auth: AuthContext,
  id: string,
  data: UpdateSubmissionInput,
) {
  const [existing] = await db
    .select({ branchId: formSubmissions.branchId, formType: formSubmissions.formType })
    .from(formSubmissions)
    .where(eq(formSubmissions.id, id))
    .limit(1);
  if (!existing) throw new NotFoundError('Form submission');
  enforceBranchScope(auth, existing.branchId);

  const visible = await getVisibleFormTypes(db, auth, existing.branchId);
  if (!visible.includes(existing.formType as FormType)) {
    throw new ForbiddenError('You do not have access to this form submission');
  }

  const updateValues: Record<string, unknown> = { updatedAt: sql`NOW()` };
  if (data.status !== undefined) updateValues.status = data.status;
  if (data.notes !== undefined) updateValues.notes = data.notes;

  const [updated] = await db
    .update(formSubmissions)
    .set(updateValues)
    .where(eq(formSubmissions.id, id))
    .returning();
  return updated!;
}

// ── CSV export (per-formType column projection) ────────────

/** Payload columns projected per formType — keeps CSV columns well-defined. */
const EXPORT_COLUMNS: Record<string, string[]> = {
  altar_call: ['todaysDate', 'firstName', 'lastName', 'phone'],
  baptism: ['firstName', 'lastName', 'phone'],
  testimony: [
    'firstName',
    'lastName',
    'phone',
    'todaysDate',
    'dateOfTestimony',
    'category',
    'details',
    'shareAnonymously',
    'happyToShareSunday',
    // Retired from the form, kept in the projection: testimonies captured
    // before 2026-10-07 answered it, and an export that drops the column
    // loses that answer. Blank on everything newer.
    'acknowledged',
  ],
  baby_naming: [
    'babyFullName',
    'dateOfBirth',
    'gender',
    'fathersName',
    'mothersName',
    'parentContactPhone',
    'parentContactEmail',
    'godparentOneName',
    'godparentTwoName',
    'preferredMonthFirstChoice',
    'preferredMonthSecondChoice',
    'preferredCeremonyDate',
    'additionalNotes',
  ],
  baby_dedication: [
    'babyFullName',
    'dateOfBirth',
    'gender',
    'fathersName',
    'mothersName',
    'parentContactPhone',
    // Derived below from the parent member references, which is where the
    // answer actually lives now — the checkbox that used to store it is gone.
    'parentsAreMembers',
    'parentContactEmail',
    'godparentOneName',
    'godparentTwoName',
    'preferredMonthFirstChoice',
    'preferredMonthSecondChoice',
    'preferredDedicationDate',
    'additionalNotes',
  ],
  first_time_visitor: [
    'firstName',
    'lastName',
    'dateOfBirth',
    'gender',
    'email',
    'phone',
    'isUnder16',
    'guardianName',
    'guardianPhone',
    'broughtChildren',
    'childrenCount',
    'interest',
    'howDidYouHear',
    'invitedBy',
  ],
  signature_request: ['firstName', 'lastName', 'phone', 'documentType', 'timeInKharis', 'reason'],
  marriage_pack: [
    'firstName',
    'lastName',
    'phone',
    'email',
    // Both halves of the spouse reference. Listing only the name would leave
    // the column blank for every couple where the spouse WAS in the
    // directory, which is the case the reference exists to capture.
    'spouseName',
    'spouseMemberId',
    'spousePhone',
    'spouseEmail',
  ],
  kgroup_host: [
    'firstName',
    'lastName',
    'phone',
    'email',
    'address',
    'city',
    'postalCode',
    'capacity',
    'notes',
  ],
};

function escapeCSV(value: unknown): string {
  const s = value === null || value === undefined ? '' : String(value);
  return s.includes(',') || s.includes('"') || s.includes('\n')
    ? `"${s.replace(/"/g, '""')}"`
    : s;
}

export async function exportSubmissionsToCSV(
  db: Database,
  auth: AuthContext,
  query: ExportSubmissionsQuery,
  ctx?: RequestContext,
): Promise<string> {
  const branchId = resolveScopedBranchId(auth, query.branchId);
  const visible = await getVisibleFormTypes(db, auth, branchId);
  if (!visible.includes(query.formType as FormType)) {
    throw new ForbiddenError('You do not have access to export this form type');
  }

  const payloadColumns = EXPORT_COLUMNS[query.formType] ?? [];

  const rows = await db
    .select({
      id: formSubmissions.id,
      formType: formSubmissions.formType,
      status: formSubmissions.status,
      createdAt: formSubmissions.createdAt,
      payload: formSubmissions.payload,
    })
    .from(formSubmissions)
    .where(and(...submissionFilters(branchId, query)))
    .orderBy(desc(formSubmissions.createdAt));

  const headers = ['id', 'formType', 'status', 'createdAt', ...payloadColumns];
  const lines = [headers.join(',')];

  for (const row of rows as Array<{
    id: string;
    formType: string;
    status: string;
    createdAt: Date | string;
    payload: Record<string, unknown>;
  }>) {
    const createdAt =
      row.createdAt instanceof Date ? row.createdAt.toISOString() : String(row.createdAt);
    const base = [row.id, row.formType, row.status, createdAt];
    // Honor testimony anonymity — match the review drawer, which redacts the
    // submitter's identity when shareAnonymously is set.
    const anonymise =
      row.formType === 'testimony' && row.payload?.shareAnonymously === true;
    const REDACTED = new Set(['firstName', 'lastName', 'phone']);
    const projected = payloadColumns.map((col) => {
      if (anonymise && REDACTED.has(col)) return '(anonymous)';
      // Derived column — the children array is flattened to a count rather
      // than dumped as JSON, keeping the CSV readable.
      if (col === 'childrenCount') {
        const kids = row.payload?.children;
        return Array.isArray(kids) ? kids.length : 0;
      }
      // Derived column — a parent is a member if they were filed as a member
      // reference rather than a typed name. Dedications captured before the
      // checkbox was removed fall back to what they stored, because the web
      // form of that era recorded names only and has no reference to read.
      if (col === 'parentsAreMembers') {
        const hasRef = !!row.payload?.fatherMemberId || !!row.payload?.motherMemberId;
        if (hasRef) return true;
        return row.payload?.parentsAreMembers ?? false;
      }
      return row.payload?.[col];
    });
    lines.push([...base, ...projected].map(escapeCSV).join(','));
  }

  // The second of the two bulk-export paths, and it had the same gap the
  // member export did: a leader could pull every submission of a form type and
  // leave no trace in `audit_log`. Form submissions carry first-timer contact
  // details, baby-dedication records naming children and their parents, and
  // testimonies — so scoping a leak of this file matters as much as the
  // directory.
  //
  // Awaited, not deferred: the Postgres client is per-request inside an
  // AsyncLocalStorage scope, so a `ctx.waitUntil` write loses the row.
  //
  // Counts and names the slice, never the submissions themselves — the same
  // rule as the member export, for the same reason.
  await recordAuditEvent(db, {
    actorMemberId: auth.memberId,
    action: AuditAction.SubmissionsExported,
    outcome: AuditOutcome.Success,
    targetType: 'form_submissions',
    metadata: {
      rowCount: rows.length,
      formType: query.formType,
      ...(branchId ? { branchId } : { scope: 'all_branches' }),
      format: 'csv',
    },
    ...(ctx && { ctx }),
  });

  return lines.join('\n');
}

/**
 * Rows per page for both dormant lists. Fifty rather than the twenty most
 * list endpoints use: these are review queues worked through in a sitting,
 * and each row is one line, so a smaller page would mean more paging for no
 * gain. The route caps an explicit `limit` at 100.
 */
const DORMANT_PAGE_SIZE = 50;

// ── Dormant attendee lifecycle ─────────────────────────────

/**
 * Dormant attendees, one page at a time.
 *
 * This had no LIMIT at all, and each row carries a correlated subquery
 * counting that member's enrolments, so the cost was every dormant attendee
 * in the branch multiplied by an extra query each. Nothing bounded either
 * side. It grows with the church and is never pruned, because going dormant
 * is what puts somebody on this list.
 *
 * `meta.total` is the load-bearing part rather than a nicety: the screen has
 * a "Select all" feeding an archive action, so without a total it cannot tell
 * an admin that the fifty rows in front of them are not all of them.
 */
export async function listDormantAttendees(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; page?: number; limit?: number },
) {
  const branchId = resolveScopedBranchId(auth, query.branchId);
  if (!(await canSeeAttendees(db, auth, branchId))) {
    throw new ForbiddenError('Only the Admin-dept leader, pastor, or admin can view attendees');
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? DORMANT_PAGE_SIZE;
  const offset = (page - 1) * limit;

  const where = and(
    eq(members.homeBranchId, branchId),
    eq(members.memberType, 'attendee'),
    eq(members.isActive, true),
    sql`${members.createdAt} < NOW() - INTERVAL '${sql.raw(String(DORMANT_ATTENDEE_DAYS))} days'`,
  );

  const [rows, [total]] = await Promise.all([
    db
    .select({
      id: members.id,
      firstName: members.firstName,
      lastName: members.lastName,
      phone: members.phone,
      createdAt: members.createdAt,
      enrollmentCount: sql<number>`(
        SELECT COUNT(*) FROM new_believer_enrollments e
        WHERE e.member_id = ${members.id} AND e.is_active = true
      )`,
    })
    .from(members)
    .where(where)
    .orderBy(members.createdAt)
    .limit(limit)
    .offset(offset),
    db.select({ value: count() }).from(members).where(where),
  ]);

  const data = (rows as Array<{
    id: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    createdAt: Date | string;
    enrollmentCount: number | string;
  }>).map((r) => ({
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
    hasEnrollment: Number(r.enrollmentCount ?? 0) > 0,
  }));

  return paginatedResponse(data, total!.value, page, limit);
}

// ── Dormant visitor lifecycle ──────────────────────────────
//
// Mirrors the attendee dormant flow but keyed on memberType='visitor'.
// Visitors that engage (attend services regularly) are promoted to attendee
// by the Phase D cron; what's left in this list is stale first-time-visitor
// shells with no follow-up engagement.

/** Paged the same way as the attendee list, and for the same reasons. */
export async function listDormantVisitors(
  db: Database,
  auth: AuthContext,
  query: { branchId?: string; page?: number; limit?: number },
) {
  const branchId = resolveScopedBranchId(auth, query.branchId);
  if (!(await canSeeAttendees(db, auth, branchId))) {
    throw new ForbiddenError('Only the Admin-dept leader, pastor, or admin can view visitors');
  }

  const page = query.page ?? 1;
  const limit = query.limit ?? DORMANT_PAGE_SIZE;
  const offset = (page - 1) * limit;

  const where = and(
    eq(members.homeBranchId, branchId),
    eq(members.memberType, 'visitor'),
    eq(members.isActive, true),
    sql`${members.createdAt} < NOW() - INTERVAL '${sql.raw(String(DORMANT_VISITOR_DAYS))} days'`,
  );

  const [rows, [total]] = await Promise.all([
    db
      .select({
        id: members.id,
        firstName: members.firstName,
        lastName: members.lastName,
        phone: members.phone,
        createdAt: members.createdAt,
      })
      .from(members)
      .where(where)
      .orderBy(members.createdAt)
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(members).where(where),
  ]);

  const data = (rows as Array<{
    id: string;
    firstName: string;
    lastName: string;
    phone: string | null;
    createdAt: Date | string;
  }>).map((r) => ({
    id: r.id,
    firstName: r.firstName,
    lastName: r.lastName,
    phone: r.phone,
    createdAt: r.createdAt instanceof Date ? r.createdAt.toISOString() : String(r.createdAt),
  }));

  return paginatedResponse(data, total!.value, page, limit);
}

export async function archiveVisitors(
  db: Database,
  auth: AuthContext,
  data: ArchiveAttendeesInput,
) {
  const rows = await db
    .select({
      id: members.id,
      memberType: members.memberType,
      homeBranchId: members.homeBranchId,
    })
    .from(members)
    .where(inArray(members.id, data.memberIds));

  const found = new Set((rows as Array<{ id: string }>).map((r) => r.id));
  for (const id of data.memberIds) {
    if (!found.has(id)) throw new NotFoundError('Member');
  }

  for (const row of rows as Array<{ id: string; memberType: string; homeBranchId: string }>) {
    if (row.memberType !== 'visitor') {
      throw new ForbiddenError('Only visitor members can be archived through this endpoint');
    }
    enforceBranchScope(auth, row.homeBranchId);
    if (!(await canSeeAttendees(db, auth, row.homeBranchId))) {
      throw new ForbiddenError('Only the Admin-dept leader, pastor, or admin can archive visitors');
    }
  }

  await db
    .update(members)
    .set({ isActive: false, updatedAt: sql`NOW()` })
    .where(inArray(members.id, data.memberIds));

  return { archived: data.memberIds.length };
}

export async function archiveAttendees(
  db: Database,
  auth: AuthContext,
  data: ArchiveAttendeesInput,
) {
  const rows = await db
    .select({
      id: members.id,
      memberType: members.memberType,
      homeBranchId: members.homeBranchId,
    })
    .from(members)
    .where(inArray(members.id, data.memberIds));

  const found = new Set((rows as Array<{ id: string }>).map((r) => r.id));
  for (const id of data.memberIds) {
    if (!found.has(id)) throw new NotFoundError('Member');
  }

  for (const row of rows as Array<{ id: string; memberType: string; homeBranchId: string }>) {
    if (row.memberType !== 'attendee') {
      throw new ForbiddenError('Only attendee members can be archived');
    }
    enforceBranchScope(auth, row.homeBranchId);
    if (!(await canSeeAttendees(db, auth, row.homeBranchId))) {
      throw new ForbiddenError('Only the Admin-dept leader, pastor, or admin can archive attendees');
    }
  }

  await db
    .update(members)
    .set({ isActive: false, updatedAt: sql`NOW()` })
    .where(inArray(members.id, data.memberIds));

  return { archived: data.memberIds.length };
}
