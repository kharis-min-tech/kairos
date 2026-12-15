// ── API request/response types ─────────────────────────────

import type { Grant } from './rbac';
import type {
  SystemRole,
  FormType,
  FormSubmissionStatus,
  MemberType,
  ServiceType,
  ServiceAttendanceStatus,
  NewBelieverStageValue,
} from './enums';
import type {
  Member,
  MemberWithBranch,
  MemberHealthRecord,
  FormSubmission,
  FormSubmissionPayload,
  RotaInstanceWithSummary,
  NewBelieverEnrollmentWithMember,
} from './entities';

// ── Auth ───────────────────────────────────────────────────

export interface SignupRequest {
  // Step 1: Personal info
  firstName: string;
  lastName: string;
  middleName?: string;
  dateOfBirth?: string;
  gender?: 'Male' | 'Female';
  email: string;
  phone?: string;
  // Step 2: Emergency / Ministry
  address?: string;
  city?: string;
  postalCode?: string;
  homeBranchId: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  // Step 3: Password
  password: string;
  // Signup-time acceptance of the current Terms & Conditions and Privacy
  // Notice. Records a consent row per policy at the current published version.
  acceptedPolicies: boolean;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
}

export interface DeleteAccountRequest {
  currentPassword: string;
}

// The export endpoint returns a large, mixed-shape blob intended for download.
// Kept unknown/loose so schema changes in the underlying tables don't force
// this type to churn.
export type MyDataExport = Record<string, unknown> & { exportedAt: string };

// RoleScope narrows authority to a specific entity. Stamped into the JWT
// alongside each grant; the client decodes it for UI affordances.
//
// `church` is the one scope that names no entity, because there is only one
// church. It exists for authority over church-wide surfaces that no branch,
// fellowship or department contains — membership cohorts being the first.
// It still carries an `id` so the union stays uniform and every consumer can
// read `scope.id` without narrowing, but that id is always CHURCH_SCOPE_ID.
export type RoleScope =
  | { kind: 'branch'; id: string }
  | { kind: 'fellowship'; id: string }
  | { kind: 'department'; id: string }
  | { kind: 'church'; id: string };

/**
 * The sentinel `scope_id` every church-scoped grant carries.
 *
 * `member_roles.scope_id` is a NOT NULL uuid and a church scope has nothing to
 * point at, so church grants store the nil UUID. Never dereference it: it is a
 * placeholder, not a foreign key, and no row anywhere carries this id.
 */
export const CHURCH_SCOPE_ID = '00000000-0000-0000-0000-000000000000';

/** The only well-formed church scope. */
export const CHURCH_SCOPE: RoleScope = { kind: 'church', id: CHURCH_SCOPE_ID };

export interface LoginResponse {
  /**
   * Absent when `mfa` is present. The password was right and the session is
   * still not authenticated.
   *
   * Optional rather than a lie: the alternative was returning the pre-MFA
   * token in this field, which would let any client that ignores `mfa` carry
   * on as though it had signed someone in, and discover otherwise on the
   * first 401. Optional makes every call site handle it at compile time.
   */
  tokens?: AuthTokens;
  member: MemberProfile;
  isFirstLogin: boolean;
  /** Set when a second factor is outstanding. See `MfaChallenge`. */
  mfa?: MfaChallenge;
  /**
   * The member is privileged, has no factor, and is inside the grace period
   * before `MFA_REQUIRED_FROM`. They are signed in; the client should nag.
   */
  mfaSetupRecommended?: boolean;
}

export interface RefreshRequest {
  refreshToken: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ResetPasswordRequest {
  token: string;
  newPassword: string;
}

export interface VerifyEmailRequest {
  token: string;
}

// ── OAuth (Better-Auth Phase 1) ────────────────────────────

export type OAuthProviderId = 'google' | 'microsoft' | 'apple';

export interface OAuthConnection {
  provider: OAuthProviderId;
  /** Provider-side email at link time. May be null for Apple hide-my-email. */
  providerEmail: string | null;
  connectedAt: string;
  lastUsedAt: string | null;
}

export interface OAuthConfirmLinkRequest {
  confirmationToken: string;
  password: string;
}

/**
 * Phase 1.5 SSO onboarding — the caller (an SSO-signup member with
 * `mustCompleteProfile === true`) submits the missing profile fields so the
 * server can flip the flag and route them to /pending-approval.
 *
 * `phone` + `homeBranchId` are required; `acceptedPolicies` is required only
 * if the user has not already accepted the current published Terms + Privacy
 * version. Every other field is surfaced on the onboarding form as OPTIONAL —
 * users are far more likely to fill them at first sign-in than to come back
 * later from the profile edit page, so we take what they give us and save it.
 */
export interface CompleteOAuthProfileRequest {
  phone: string;
  homeBranchId: string;
  acceptedPolicies?: boolean;
  firstName?: string;
  lastName?: string;
  middleName?: string;
  gender?: 'Male' | 'Female';
  dateOfBirth?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
}

// ── Auth Context (decoded JWT) ─────────────────────────────

export interface AuthContext {
  memberId: string;
  email: string;
  systemRole: SystemRole;
  /**
   * The branch the caller is AT: their secondary branch while they are
   * visiting it, otherwise their home branch. See `activeBranchIdOf`.
   *
   * This is the branch a read binds when the caller names none, so it is the
   * default, not the limit. What they may reach is `homeBranchId` as well,
   * plus wherever a grant takes them.
   */
  branchId: string;
  /**
   * The branch the caller BELONGS to, which they keep sight of while away.
   *
   * Ruled 13/12/2026: a member visiting another branch keeps their own
   * branch's directories. The case that settled it is a student whose home
   * branch is Bristol and who is at Chatham through term time: they want
   * Chatham's lists while they are there and have not stopped being a Bristol
   * member. Reading a directory is not authority, and a grant-holder already
   * behaved this way, because a grant names its branch and never moves with
   * the holder. Without this field an ordinary member on a visit LOST their
   * own branch, so having a grant kept your home branch and having none lost
   * it, which was backwards.
   *
   * It also makes `isAtSecondaryBranch` far less dangerous: the flag now
   * chooses which branch is DEFAULTED rather than which branch is reachable,
   * so one left ticked after a single Sunday elsewhere is an annoyance rather
   * than a lockout.
   *
   * Equal to `branchId` for the great majority, who are not visiting. Tokens
   * minted before this field existed lack it, and the auth middleware fills
   * it from `branchId`, which is exactly right for everyone not mid-visit.
   */
  homeBranchId: string;
  activeRole?: SystemRole;
  /**
   * Optional scope tying the chosen activeRole to a specific entity. Encoded
   * in the access-token JWT at login/finalize-role/switch-role. Phase 4 will
   * use this to narrow the authority of branch-scoped admins, fellowship
   * leaders and department leads. Absent on legacy tokens.
   */
  scope?: RoleScope;
  /**
   * Branch IDs where the caller holds the Branch System Admin role (via
   * `member_roles` JOIN `roles` WHERE roleName = 'Branch System Admin').
   * Populated at login/refresh. System admins get `[]` — their authority flows
   * from `systemRole === 'admin'`, not this list. Required at the type level:
   * legacy tokens that lack the field are normalised to `[]` by the auth
   * middleware so consumers don't have to defend against `undefined`.
   */
  branchSystemAdminBranchIds: string[];
  /**
   * Branch IDs where the caller holds Branch Data Admin authority (derived
   * from `branch_departments` for the 'Admin' global department where the
   * caller is the lead or deputy). Populated at login/refresh. Legacy tokens
   * are normalised to `[]` by the auth middleware.
   */
  branchDataAdminBranchIds: string[];
  /**
   * Functional role grants (Phase 1 of the RBAC rebuild). Each entry pairs a
   * named role bundle (FellowshipLeader, BranchAdmin, ...) with the scoped
   * entity it applies to. Computed at JWT-validation time by
   * `authMiddleware` via `resolveGrants(db, memberId)`. Old tokens that
   * predate this field are normalised to `[]` so consumers don't have to
   * defend against `undefined`.
   *
   * Until Phase 2 swaps gates over, this field coexists with the legacy
   * `systemRole` / `requireRole(...)` checks and changes no behavior.
   */
  grants: Grant[];
}

// ── Member Profile ─────────────────────────────────────────

export type MemberProfile = Omit<Member, 'createdAt' | 'updatedAt'>;

// ── Pagination ─────────────────────────────────────────────

export interface PaginationParams {
  page?: number;
  limit?: number;
  search?: string;
}

/**
 * Page and size, for any list that pages. Spread into a params type rather
 * than re-declared: the pair drifted into sixteen hand-written copies before
 * this existed.
 */
export interface PageParams {
  page?: number;
  limit?: number;
}

export interface PaginatedResponse<T> {
  data: T[];
  meta: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

// ── API Response ───────────────────────────────────────────

export interface ApiResponse<T = void> {
  success: boolean;
  data?: T;
  message?: string;
}

export interface ApiError {
  success: false;
  message: string;
  code?: string;
}

// ── Branch ─────────────────────────────────────────────────

export interface CreateBranchRequest {
  branchName: string;
  regionId: string;
  branchType?: 'Main' | 'Satellite' | 'Cell' | 'Campus' | 'Online';
  address?: string;
  city?: string;
  postalCode?: string;
  latitude?: number | null;
  longitude?: number | null;
  phone?: string;
  email?: string;
  establishedDate?: string;
  serviceSchedule?: { day: string; time: string; type: string }[];
  selfCheckInEnabled?: boolean;
  selfCheckInOpenMinutesBefore?: number;
  selfCheckInCloseMinutesAfter?: number;
  selfCheckInLateAfterMinutes?: number;
}

export interface UpdateBranchRequest extends Partial<CreateBranchRequest> {}

// ── Member ─────────────────────────────────────────────────

export interface UpdateMemberRequest {
  firstName?: string;
  lastName?: string;
  middleName?: string;
  dateOfBirth?: string;
  gender?: 'Male' | 'Female';
  phone?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  secondaryBranchId?: string | null;
  secondaryAddress?: string;
  secondaryCity?: string;
  secondaryPostalCode?: string;
  profession?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  photoUrl?: string;
}

export interface SwitchActiveBranchResponse {
  tokens: AuthTokens;
  isAtSecondaryBranch: boolean;
  activeBranchId: string;
}

export interface ApproveMemberRequest {
  approved: boolean;
}

export interface AssignRoleRequest {
  roleId: string;
  /**
   * Required for a branch-scoped role, meaningless for a church-scoped one.
   *
   * Optional because a church grant has no branch to name: the server files
   * the row under the member's home branch purely so the column stays NOT
   * NULL, and the grant's reach is the whole church either way. Send it for a
   * branch role or the server refuses the assignment.
   */
  branchId?: string;
  notes?: string;
}

export interface CreateMemberRequest {
  firstName: string;
  lastName: string;
  email: string;
  homeBranchId: string;
  phone?: string;
  gender?: 'Male' | 'Female';
  dateOfBirth?: string;
  middleName?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  secondaryBranchId?: string | null;
  secondaryAddress?: string;
  secondaryCity?: string;
  secondaryPostalCode?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  emergencyContactRelationship?: string;
  // No `systemRole` here, deliberately. It used to be accepted from the
  // request body on POST /api/members, which is gated on `branch:write`
  // rather than on admin — so anyone who could add a member could mint a
  // fully-approved global admin and read its generated password back out of
  // the response. Authority comes from grants in `member_roles` only.
}

export interface CreateMemberResponse {
  member: MemberProfile;
  generatedPassword: string;
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}

export type MemberStatsResponse = MemberDashboardStats;

export interface MemberListParams {
  page?: number;
  limit?: number;
  search?: string;
  branchId?: string;
  approvalStatus?: 'pending' | 'approved' | 'rejected';
  fellowshipId?: string;
  /**
   * Narrow to a single member type. Omit to show Members + Attendees (the
   * default post-approval view). Visitor/child shells never appear here
   * regardless — they have dedicated surfaces.
   */
  memberType?: 'member' | 'attendee';
}

// ── Minor data protection ──────────────────────────────────
// Members surfaced through the list/detail read paths carry two extra flags so
// the web layer can render a redacted state. When a member is a protected minor
// and the viewer lacks safeguarding access, the sensitive fields below are set
// to null and `redacted` is true. Non-minor members always have
// `isMinor: false, redacted: false` and are returned unchanged.

/** Fields that get nulled out when a minor record is redacted. */
export type RedactableMemberField =
  | 'dateOfBirth'
  | 'email'
  | 'phone'
  | 'address'
  | 'city'
  | 'postalCode'
  | 'emergencyContactName'
  | 'emergencyContactPhone'
  | 'emergencyContactRelationship';

/** Minor-protection flags threaded onto every member read response. */
export interface MinorProtectionFlags {
  isMinor: boolean;
  redacted: boolean;
}

/**
 * The fields a directory row carries whoever is asking.
 *
 * `GET /api/members` serves two shapes. A caller holding one of the directory
 * capabilities gets the whole record; a caller holding none — an ordinary
 * member browsing the Community tab — gets only this core. The endpoint used
 * to send every field to every authenticated caller, so a brand-new
 * self-registered member could page their branch's roll complete with email,
 * phone, address and emergency contacts. These are the fields the
 * member-facing surfaces actually display.
 */
export interface MemberDirectoryCore extends MinorProtectionFlags {
  id: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  homeBranchId: string;
  branchName: string;
  memberType: MemberType;
}

/**
 * A member list row carrying minor-protection flags.
 *
 * Everything beyond {@link MemberDirectoryCore} is optional because it is
 * withheld from callers without a directory capability — absent, not null, so
 * a reader cannot mistake "not sent to you" for "not recorded".
 */
export type MemberWithBranchProtected = MemberDirectoryCore &
  Partial<Omit<MemberWithBranch, keyof MemberDirectoryCore>>;

/** A member detail object carrying minor-protection flags. */
export type MemberDetailProtected = MemberWithBranch & MinorProtectionFlags;

// ── Member Health Record ───────────────────────────────────
// Upsert payload for the 1:1 health record. All fields optional/nullable —
// branchId is derived server-side from the member's homeBranchId and consent
// stamping (consentRecordedBy/consentDate) happens server-side.

export interface UpsertHealthRecordRequest {
  medicalConditions?: string | null;
  allergies?: string | null;
  medications?: string | null;
  dietaryNeeds?: string | null;
  additionalNotes?: string | null;
  photoMediaConsent?: boolean | null;
  medicalTreatmentConsent?: boolean | null;
  dataProcessingConsent?: boolean | null;
}

export type HealthRecordResponse = MemberHealthRecord | null;

// ── Safeguarding review ────────────────────────────────────
//
// An active minor the branch cannot reach a responsible adult for.
//
// Two separate things make a child reachable and the queue needs both, because
// they are not interchangeable:
//
//   * A GUARDIAN LINK is an access grant. It names another MEMBER, hands them
//     the child's unredacted record plus read and write on the health record,
//     and puts the child on their own "My children" screen. It needs the adult
//     to have a login, so it cannot describe a parent who worships elsewhere.
//   * An EMERGENCY CONTACT is three plain fields on the child's own record:
//     name, telephone number and relationship. No login, no access, no member
//     record. It is just somebody to ring.
//
// The queue used to measure the guardian link alone, which meant a child whose
// mother attends another church, with her mobile number correctly on file, was
// flagged in red forever and no action a Safeguarding Lead could take would
// ever clear the row. A queue that cannot be worked to zero stops being read.
//
// So a child leaves this queue when EITHER is in place: a live guardian link,
// or a telephone number on the emergency-contact fields. A name with no number
// is not a contact anybody can ring, so it does not clear the row.

export interface UnguardedMinor {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  /**
   * The child's own branch, not the reader's.
   *
   * Here so the screen can gate the attach control on safeguarding WRITE over
   * the branch the child is actually in. The alternative was re-deriving the
   * reader's active branch in the browser from home, secondary and the
   * at-secondary flag, which is a second implementation of a rule the server
   * already owns, in the one place where getting it wrong offers an action the
   * API will refuse.
   */
  homeBranchId: string;
  branchName: string;
  /** 'none' = nobody was ever named. 'inactive' = everyone named is deactivated. */
  guardianStatus: 'none' | 'inactive';
  /** Comma-separated, primary first. A minor may have more than one. */
  guardianNames: string | null;
  /**
   * The name on the child's own emergency-contact fields, when one is recorded.
   *
   * A child with a telephone number on those fields is not in this queue at
   * all, so a value here always means the contact is HALF recorded: there is a
   * name and no way to ring it. That is a different job from finding a
   * guardian, and the screen says so rather than leaving the reader to guess.
   */
  emergencyContactName: string | null;
}

/**
 * One guardian of a member.
 *
 * Deliberately NOT the guardian's telephone number or email.
 *
 * A guardian link is branch-independent by design, so this list can name an
 * adult at a branch the reader holds nothing over. Carrying their contact
 * details here would hand a Safeguarding Lead at one branch the direct line of
 * a member at another, which no grant of theirs allows them to read, through a
 * screen about somebody else entirely. Name, photograph and branch is the same
 * depth any member sees of any other.
 *
 * The number to ring in an emergency lives on the CHILD's own record, in the
 * emergency-contact fields, which are gated on the child's branch where the
 * reader's safeguarding grant actually applies.
 */
export interface MemberGuardianLink {
  id: string;
  memberId: string;
  guardianMemberId: string;
  guardianFirstName: string;
  guardianLastName: string;
  guardianPhotoUrl: string | null;
  guardianBranchName: string;
  /**
   * False when the adult's own member record has been deactivated. The link
   * survives, and is what the queue reports as `guardianStatus: 'inactive'`:
   * somebody was named and is no longer there to ring.
   */
  guardianIsActive: boolean;
  relationship: string | null;
  isPrimary: boolean;
}

/**
 * Attach an existing member as a guardian.
 *
 * `isPrimary` is accepted because the column exists and older data sets it.
 * Nothing in the system reads it to make a decision: no access check, no
 * notification, no email. Its only effect anywhere is the order of names in
 * `UnguardedMinor.guardianNames`. Every active guardian has identical access
 * and is equally contactable, so neither client offers it as a choice.
 */
export interface LinkGuardianRequest {
  guardianMemberId: string;
  relationship?: string;
  isPrimary?: boolean;
}

// Task #4 Phase B: minor surfaced for SG-Lead review (dormant child shell).
export interface DormantMinor {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  createdAt: string;
  lastReviewedAt: string | null;
  lastDecision: 'active' | 'archived' | null;
  lastReviewerName: string | null;
}

/** Branch and page for either safeguarding queue. */
export interface MinorsQueueParams {
  branchId?: string;
  page?: number;
  limit?: number;
}

export type UnguardedMinorListResponse = PaginatedResponse<UnguardedMinor>;
export type DormantMinorListResponse = PaginatedResponse<DormantMinor>;

export interface ReviewMinorRequest {
  decision: 'active' | 'archived';
}

// ── Fellowship ─────────────────────────────────────────────

export interface CreateFellowshipRequest {
  fellowshipName: string;
  branchId: string;
  fellowshipType: string;
  description?: string;
  leaderId?: string;
  coLeaderId?: string;
  meetingSchedule?: string;
  meetingDay?: string;
  meetingTime?: string;
  address?: string;
  city?: string;
  postalCode?: string;
  latitude?: number | null;
  longitude?: number | null;
  country?: string;
}

export interface UpdateFellowshipRequest extends Partial<CreateFellowshipRequest> {}

export interface FellowshipListParams {
  page?: number;
  limit?: number;
  fellowshipType?: string;
  branchId?: string;
  memberId?: string;
}

export interface AddFellowshipMemberRequest {
  memberId: string;
  notes?: string;
}

export interface CreateJoinRequestRequest {
  notes?: string;
}

export interface ReviewJoinRequestRequest {
  status: 'approved' | 'rejected';
  notes?: string;
}

// ── Fellowship Meeting ─────────────────────────────────────

export interface CreateFellowshipMeetingRequest {
  meetingDate: string;
  meetingTitle?: string;
  meetingTopic?: string;
  meetingNotes?: string;
  location?: string;
  durationMinutes?: number;
}

export interface RecordAttendanceRequest {
  records: {
    memberId: string;
    attendanceStatus: 'Present' | 'Absent' | 'Excused' | 'Late';
    notes?: string;
  }[];
}

// ── Fellowship Followups ───────────────────────────────────

export interface ListFellowshipFollowupsParams {
  limit?: number;
  days?: number;
  memberId?: string;
}

export interface CreateFellowshipFollowupRequest {
  contactedAt?: string;
  contactMethod: string;
  contactStatus: string;
  durationMinutes?: number | null;
  notes?: string | null;
  nextFollowUpDate?: string | null;
  assignedToId?: string | null;
  // Visit-shape (0046). New rows should always set `type`; when omitted the
  // server infers 'contact' to keep old clients working.
  type?: 'contact' | 'visit';
  methods?: (
    | 'phone_call'
    | 'text_message'
    | 'whatsapp'
    | 'email'
    | 'in_person'
    | 'virtual'
    | 'other'
  )[];
  contactReached?: boolean;
  interestLevel?: 'interested' | 'not_interested' | 'undecided';
  visitKind?: 'in_person' | 'virtual';
  visitAnnounced?: boolean;
  visitArrivalAt?: string;
  visitDepartureAt?: string;
  visitOutcome?: 'present' | 'not_present' | 'rescheduled';
  companionMemberIds?: string[];
  welfareConcern?: boolean;
  safeguardingConcern?: boolean;
}

export interface UpdateFellowshipFollowupRequest extends Partial<CreateFellowshipFollowupRequest> {}

// ── Department Followups ───────────────────────────────────
//
// Deliberately the same shape as the fellowship pair above, and named anyway.
// The api-client typed `departments.followups.create` as
// `CreateFellowshipFollowupRequest`, which left a reader unable to tell
// whether the two routes really share a contract or whether someone reached
// for the nearest type. They do share it: one form on each platform builds the
// payload and the caller picks the route.
//
// Named separately rather than aliased so the day a department follow-up
// needs a field a fellowship one does not, the change lands here instead of
// widening the fellowship request for both.

export interface CreateDepartmentFollowupRequest extends CreateFellowshipFollowupRequest {}

export interface UpdateDepartmentFollowupRequest extends Partial<CreateDepartmentFollowupRequest> {}

// ── Branch Followups ───────────────────────────────────────
//
// The branch context is the one everybody has: people in no fellowship and no
// department have only this one. There is a create and an update request here
// and deliberately no delete: follow-ups are corrected, never destroyed
// (12/12/2026), and the two group delete routes were removed in the same
// change.

export interface CreateBranchFollowupRequest extends CreateFellowshipFollowupRequest {
  /** The subject. The record is filed under THEIR branch, not the caller's. */
  memberId: string;
}

/**
 * `memberId` is omitted on purpose: re-pointing a record at a different person
 * is not a correction, it is a different record.
 */
export interface UpdateBranchFollowupRequest
  extends Partial<Omit<CreateBranchFollowupRequest, 'memberId'>> {}

// ── Region ─────────────────────────────────────────────────

export interface CreateRegionRequest {
  regionName: string;
  country: string;
}

export interface UpdateRegionRequest extends Partial<CreateRegionRequest> {}

// ── Leadership ─────────────────────────────────────────────

export interface GetLeadershipParams {
  includeHistory?: boolean;
}

export interface AssignLeadershipRequest {
  memberId: string;
  role: 'Main Pastor' | 'Minister';
  startDate?: string;
}

// ── Dashboard / Analytics ──────────────────────────────────

/**
 * Task #33 Phase 2 follow-up: the four real categories the church tracks.
 * Sums to MemberRollBreakdown's parent totalRoll.
 *  - members:   completed the 4-week membership class
 *  - returners: attend regularly, no class yet (memberType='attendee')
 *  - visitors:  occasional attenders (memberType='visitor')
 *  - children:  under-16 (memberType='child')
 */
export interface MemberRollBreakdown {
  members: number;
  returners: number;
  visitors: number;
  children: number;
}

export interface AdminDashboardStats {
  totalBranches: number;
  /** Total active people on the church roll (sum of memberBreakdown). */
  totalRoll: number;
  memberBreakdown: MemberRollBreakdown;
  /** @deprecated read memberBreakdown.members. Kept for back-compat. */
  totalMembers: number;
  totalFellowships: number;
  /**
   * Count of members awaiting admin review. Includes self-signup users
   * (inactive until approved) and non-real-member shells — matches what
   * the /members?approvalStatus=pending list surfaces.
   */
  pendingApprovals: number;
  membersByApproval: { status: string; count: number }[];
  fellowshipsByType: { type: string; count: number }[];
}

export interface BranchDashboardStats {
  /** Total active people in this branch (sum of memberBreakdown). */
  totalRoll: number;
  memberBreakdown: MemberRollBreakdown;
  /** @deprecated read memberBreakdown.members. Kept for back-compat. */
  totalMembers: number;
  totalFellowships: number;
  recentMeetings: number;
  pendingApprovals: number;
  attendanceTrend: { week: string; rate: number }[];
}

export interface MemberDashboardStats {
  fellowshipsJoined: number;
  fellowships: {
    fellowshipId: string;
    fellowshipName: string;
    fellowshipType: string;
  }[];
  branchCount: number;
  branches: {
    branchId: string;
    branchName: string;
    isHome: boolean;
  }[];
  recentAttendance: {
    total: number;
    present: number;
    late: number;
    absent: number;
    rate: number;
  };
}

export interface FellowshipDashboardStats {
  totalBranches: number;
  /** Total active people in scope (sum of memberBreakdown). */
  totalRoll: number;
  memberBreakdown: MemberRollBreakdown;
  /** @deprecated read memberBreakdown.members. Kept for back-compat. */
  totalMembers: number;
  totalFellowships: number;
  attendanceRate: number;
  attendanceBreakdown: {
    present: number;
    late: number;
    absent: number;
    excused: number;
    total: number;
  };
  engagement: 'High' | 'Medium' | 'Low';
}

// ── Reports ────────────────────────────────────────────────

export interface ReportsMemberGrowth {
  month: string;
  newSignups: number;
}

export interface ReportsAttendanceTrend {
  week: string;
  rate: number;
}

export interface ReportsFellowshipActivity {
  fellowshipName: string;
  meetingCount: number;
  avgAttendees: number;
}

// ── Outreach / Evangelism ──────────────────────────────────

export interface CreateProgramRequest {
  branchId?: string; // Required for Admin, auto-set for Pastor
  programName: string;
  programDate: string; // ISO date
  location: string;
  address?: string;
  city?: string;
  description?: string;
  coordinatorId?: string;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
}

export interface UpdateProgramRequest {
  programName?: string;
  location?: string;
  address?: string;
  city?: string;
  description?: string;
  coordinatorId?: string;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
  notes?: string;
  isCompleted?: boolean;
}

export interface ListProgramsParams {
  page?: number;
  limit?: number;
  isCompleted?: 'true' | 'false' | 'all';
  dateFrom?: string;
  dateTo?: string;
  coordinatorId?: string;
  search?: string;
}

export interface RegisterWorkerRequest {
  memberId?: string; // Optional, defaults to current user
  role?: string;
  notes?: string;
}

export interface CaptureSoulRequest {
  outreachId?: string; // Optional for ad-hoc
  firstName: string;
  lastName: string;
  phone?: string;
  email?: string;
  address?: string;
  city?: string;
  gender?: 'Male' | 'Female';
  ageRange?: string;
  notes?: string;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
}

export interface UpdateSoulStatusRequest {
  status: 'New' | 'Following Up' | 'Interested' | 'Not Interested' | 'Converted' | 'Lost Contact';
  convertedToMemberId?: string; // Required if status='Converted'
}

export interface ReassignSoulRequest {
  assignedMemberId: string;
}

export interface LogFollowUpRequest {
  contactMethod?: 'Phone Call' | 'Text Message' | 'Email' | 'WhatsApp' | 'In-Person Visit' | 'Other';
  contactStatus: 'Successful' | 'No Answer' | 'Wrong Number' | 'Call Back Later' | 'Not Interested' | 'Interested';
  durationMinutes?: number;
  notes?: string;
  nextFollowUpDate?: string; // ISO date
}

export interface ListSoulsParams {
  page?: number;
  limit?: number;
  status?: 'New' | 'Following Up' | 'Interested' | 'Not Interested' | 'Converted' | 'Lost Contact';
  assignedMemberId?: string;
  outreachId?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
  overdueOnly?: 'true' | 'false';
  branchId?: string;
  fellowshipId?: string;
  branchDepartmentId?: string;
}

export interface ConversionResult {
  soul: import('./entities').Soul;
  member: import('./entities').Member;
}

export interface ProgramStatistics {
  totalWorkers: number;
  totalSouls: number;
  statusDistribution: Record<string, number>;
  averageFollowUpsPerSoul: number;
  conversionRate: number;
  averageDaysToConversion: number;
}

export interface FollowUpStatistics {
  totalFollowUps: number;
  lastFollowUpDate?: string;
  daysSinceLastFollowUp: number;
  averageDuration: number;
}

// ── New Believers ────────────────────────────────────────
export interface CreateEnrollmentRequest {
  memberId: string;
  branchId: string;
  teacherId?: string;
  mentorId?: string;
  notes?: string;
}

export interface UpdateEnrollmentRequest {
  stage?: string;
  teacherId?: string | null;
  mentorId?: string | null;
  notes?: string | null;
  completedAt?: string | null;
  isActive?: boolean;
  sessionCompletedAt?: Record<string, string> | null;
  sessionFeedback?: Record<string, string> | null;
  joinedDepartmentId?: string | null;
}

/**
 * The pipeline board's page, plus the stage tally it draws its six column
 * headers and its "Joined a Department" tile from.
 *
 * `summary.byStage` counts the whole pipeline the caller is looking at: the
 * same branch, teacher, mentor, staleness and persona scope as the page, but
 * deliberately NOT the `stage` filter, which narrows the one dimension the
 * tally reports. Every stage is present, zeroed when empty.
 */
export interface NewBelieverEnrollmentListResponse {
  data: NewBelieverEnrollmentWithMember[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
  summary: { byStage: Record<NewBelieverStageValue, number> };
}

export interface EnrollmentListParams {
  branchId?: string;
  stage?: string;
  teacherId?: string;
  mentorId?: string;
  stale?: boolean;
  sortBy?: 'date-added' | 'name' | 'last-activity';
  page?: number;
  limit?: number;
}

export const NB_REMOVAL_REASONS = [
  'awol',
  'withdrew',
  'moved_away',
  'stopped_attending',
  'other',
] as const;
export type NBRemovalReason = (typeof NB_REMOVAL_REASONS)[number];

export const NB_REMOVAL_REASON_LABEL: Record<NBRemovalReason, string> = {
  awol: 'Went AWOL',
  withdrew: 'Withdrew',
  moved_away: 'Moved away',
  stopped_attending: 'Stopped attending',
  other: 'Other',
};

export interface RemoveEnrollmentRequest {
  reason: NBRemovalReason;
  notes?: string;
}

export interface MentorFollowupItem {
  id: string;
  enrollmentId: string;
  mentorMemberId: string;
  note: string;
  contactedAt: string;
  createdBy: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  mentorFirstName: string | null;
  mentorLastName: string | null;
}

export interface CreateMentorFollowupRequest {
  note: string;
  contactedAt?: string;
}

export interface NewBelieverHats {
  isNbLeader: boolean;
  hasTeacherRole: boolean;
  taughtEnrollmentIds: string[];
  mentoredEnrollmentIds: string[];
  ownEnrollmentIds: string[];
}

export interface BulkAdvanceEnrollmentsRequest {
  enrollmentIds: string[];
  targetStage: string;
}

export interface BulkAdvanceEnrollmentsResult {
  advanced: number;
  failed: number;
}

export interface CreateNewBelieverSessionRequest {
  branchId: string;
  sessionStage: string;
  sessionDate: string;
  topic?: string;
  location: string;
  teacherId: string;
  notes?: string;
  feedback?: string;
}

export interface UpdateNewBelieverSessionRequest {
  sessionStage?: string;
  topic?: string;
  sessionDate?: string;
  location?: string | null;
  notes?: string;
  feedback?: string;
  teacherId?: string | null;
}

export interface RecordNewBelieverAttendanceRequest {
  records: { enrollmentId: string; attended: boolean; notes?: string }[];
}

export interface SessionListParams extends PageParams {
  branchId?: string;
  upcoming?: boolean;
}

// ── Forms & Data Capture ───────────────────────────────────

export interface SubmitFormRequest {
  /** Set when the altar-call UI search-and-select picked an existing member/attendee. */
  subjectMemberId?: string;
  payload: FormSubmissionPayload | Record<string, unknown>;
  /**
   * GDPR / safeguarding consent — REQUIRED in production. Marked optional on the
   * TypeScript type so existing unit tests that don't construct consent envelopes
   * keep compiling; the Zod schema (submitFormSchema) enforces presence at the
   * route boundary.
   */
  consentGivenAt?: string;
  consentPolicyVersion?: string;
}

export interface FormMemberSearchParams {
  q: string;
  branchId?: string;
}

export interface FormMemberSearchResult {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  memberType: MemberType;
}

export interface ListFormSubmissionsParams extends PageParams {
  branchId?: string;
  formType?: FormType;
  status?: FormSubmissionStatus;
  from?: string;
  to?: string;
}

export interface UpdateFormSubmissionRequest {
  status?: FormSubmissionStatus;
  notes?: string | null;
}

export interface ExportFormSubmissionsParams {
  branchId?: string;
  formType: FormType;
  status?: FormSubmissionStatus;
  from?: string;
  to?: string;
}

export interface DormantAttendee {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  createdAt: string;
  hasEnrollment: boolean;
}

export interface ListDormantAttendeesParams {
  branchId?: string;
  page?: number;
  limit?: number;
}

export interface ArchiveAttendeesRequest {
  memberIds: string[];
}

export interface ArchiveAttendeesResult {
  archived: number;
}

/** #4 Phase A: dormant visitor — no enrollment field because visitors don't
 *  enter the New Believers pipeline by default. */
export interface DormantVisitor {
  id: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  createdAt: string;
}

export interface ListDormantVisitorsParams {
  branchId?: string;
  page?: number;
  limit?: number;
}

// ── Attendance (services) ──────────────────────────────────

export interface CreateServiceRequest {
  branchId?: string;
  serviceDate: string; // ISO datetime
  serviceType: ServiceType;
  serviceTitle?: string;
  topic?: string;
  preacherId?: string;
  expectedAttendance?: number;
}

export type UpdateServiceRequest = Partial<CreateServiceRequest>;

export interface ServiceListParams {
  page?: number;
  limit?: number;
  branchId?: string;
  type?: ServiceType;
  dateFrom?: string;
  dateTo?: string;
}

export interface ServiceSummary {
  id: string;
  branchId: string;
  branchName: string | null;
  serviceDate: string;
  serviceType: ServiceType;
  serviceTitle: string | null;
  topic: string | null;
  preacherId: string | null;
  expectedAttendance: number | null;
  createdBy: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ServiceWithDetail extends ServiceSummary {
  preacherName: string | null;
  recordedCount: number;
  /**
   * Task #33 follow-up: per-service category breakdown of who was recorded
   * present. The four counts always sum to recordedCount.
   */
  categoryBreakdown: MemberRollBreakdown;
}

export interface RosterParams {
  page?: number;
  limit?: number;
  search?: string;
}

export interface RosterEntry {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  status: ServiceAttendanceStatus | null;
}

/**
 * The roll call as a whole, independent of `page` and `search`.
 *
 * Separate from `meta.total`, which is the number of rows the current
 * query MATCHED and so moves when somebody types in the search box. These
 * two are what the desk's running totals are for.
 */
export interface RosterSummary {
  /** Active members of the service's branch. */
  roster: number;
  /** How many of them already have a recorded status for this service. */
  checkedIn: number;
}

export interface RosterResponse extends PaginatedResponse<RosterEntry> {
  summary: RosterSummary;
}

export interface RecordAttendanceExistingEntry {
  memberId: string;
  status: ServiceAttendanceStatus;
  arrivalTime?: string;
}

export interface RecordAttendanceVisitorEntry {
  visitor: { firstName: string; lastName: string; phone?: string };
  status: ServiceAttendanceStatus;
  arrivalTime?: string;
}

export type RecordAttendanceEntry =
  | RecordAttendanceExistingEntry
  | RecordAttendanceVisitorEntry;

export interface RecordServiceAttendanceRequest {
  entries: RecordAttendanceEntry[];
}

export interface RecordAttendanceResult {
  recorded: number;
}

export interface ServiceAttendanceRow {
  serviceId: string;
  memberId: string;
  memberFirstName: string;
  memberLastName: string;
  attendanceStatus: ServiceAttendanceStatus;
  arrivalTime: string | null;
  isFirstTimeVisitor: boolean;
  recordedBy: string;
  recordedAt: string;
}

/**
 * One page of a department's rota window, plus a count that describes the
 * whole window.
 *
 * `summary.cancelled` is what the rota tab's "Show cancelled (N)" toggle
 * reads. Counting it client-side was right only while the window came back
 * whole; paged, it would report the cancellations among the first fifty
 * services under a label that names the window.
 */
export interface RotaInstanceListResponse
  extends PaginatedResponse<RotaInstanceWithSummary> {
  summary: { cancelled: number };
}

/**
 * The status tally for the WHOLE service, not the page on screen.
 *
 * The registers used to count these over whatever rows they had loaded,
 * which was right only while the list was complete. Paged, a client-side
 * tally describes one page under a name that claims to describe the
 * service, so the server computes it.
 */
export interface AttendanceStatusSummary {
  Present: number;
  Late: number;
  Virtual: number;
}

export interface ServiceAttendanceResponse extends PaginatedResponse<ServiceAttendanceRow> {
  summary: AttendanceStatusSummary;
}

// ── Self check-in ─────────────────────────────────────────

export interface SelfCheckInResult {
  serviceId: string;
  memberId: string;
  status: 'Present' | 'Late';
  arrivalTime: string;
  alreadyCheckedIn: boolean;
}

/**
 * Rotating QR token returned to admin-desk clients. Polled every ~30s.
 * Client encodes the QR as `kairos://check-in/{serviceId}/{token}`.
 */
export interface QrTokenPayload {
  token: string;
  /** ms epoch when the current bucket ends — client should re-poll before then. */
  expiresAt: number;
  serviceId: string;
}

/** Body posted by the member scanner to the verify endpoint. */
export interface SelfCheckInQrRequest {
  token: string;
}

/** Per-service check-in candidate the mobile Check-in tab renders. */
export interface SelfCheckInCandidate {
  serviceId: string;
  serviceDate: string;
  serviceType: string;
  serviceTitle: string | null;
  windowOpensAt: string;
  windowClosesAt: string;
  lateAfterAt: string;
  /** `open` = tap to check in. `opens-soon` = show countdown. `closed` = past the window. */
  status: 'open' | 'opens-soon' | 'closed';
  minutesUntilOpen: number | null;
}

export interface AttendanceTrendPoint {
  weekStart: string;
  /** Attendee-weeks: each attendee counted once per week they showed up. */
  attendees: number;
  /**
   * Distinct members who attended at least one service in this week.
   * Overlaid on the weekly line to separate same-regulars (line runs flat
   * even as `attendees` climbs) from real growth (this line climbs too).
   */
  distinctAttendees: number;
  serviceCount: number;
}

export interface AttendanceTrendsParams {
  branchId?: string;
  weeks?: number;
  departmentId?: string;
  fellowshipId?: string;
}

export interface MissingMember {
  memberId: string;
  firstName: string;
  lastName: string;
  /** Total services in the window used to compute the streak. */
  servicesConsidered: number;
  /**
   * Consecutive most-recent services this member missed. Always ≥ 1 for
   * members on this list (streak-of-0 = present at the last service = not
   * missing). Sort descending to surface the most disengaged first.
   */
  missedStreak: number;
}

export interface MissingMembersParams {
  branchId?: string;
  services?: number;
  departmentId?: string;
  fellowshipId?: string;
}

export interface BranchAttendanceRate {
  branchId: string;
  branchName: string;
  /** All active members on the roll (soft-delete denominator). */
  activeMembers: number;
  /**
   * Members who attended at least one service in the engagement window
   * (default 3 months). This is the honest denominator for pastoral rates —
   * people who stopped coming a year ago still sit in `activeMembers` because
   * nobody flipped their soft-delete flag.
   */
  engagedMembers: number;
  distinctAttendees: number;
  /** distinctAttendees ÷ engagedMembers, capped at 1.0. */
  attendanceRate: number;
}

export interface BranchAttendanceParams {
  branchId?: string;
  weeks?: number;
  /**
   * Engagement window in months for the `engagedMembers` denominator.
   * User-configurable via the report page dropdown; default 3.
   */
  engagedWindowMonths?: number;
}

// ── Attendance heatmap (headline v2 visual) ────────────────
// Rows = members in scope, columns = last N services on the branch.
// Cells encode attendance status per service or "absent" if no row exists.

export type AttendanceHeatmapCellStatus = 'present' | 'late' | 'virtual' | 'absent';

export interface AttendanceHeatmapService {
  id: string;
  serviceDate: string;
  serviceType: string;
  serviceTitle: string | null;
}

export interface AttendanceHeatmapMember {
  memberId: string;
  firstName: string;
  lastName: string;
  /** Cell status per service, in the same order as the top-level services array. */
  cells: AttendanceHeatmapCellStatus[];
  /** Services attended (Present/Late/Virtual all count) in the window. */
  attendedCount: number;
  /** Distinct services in the window (denominator for attendancePct). */
  servicesConsidered: number;
  /** attendedCount / servicesConsidered, rounded to 3dp; 0 when window empty. */
  attendancePct: number;
  /** Leading consecutive-absence count from the most recent service. */
  missedStreak: number;
}

export interface AttendanceHeatmap {
  services: AttendanceHeatmapService[];
  members: AttendanceHeatmapMember[];
}

export interface AttendanceHeatmapParams {
  branchId: string;
  weeks?: number;
  departmentId?: string;
  fellowshipId?: string;
  engagedWindowMonths?: number;
  /** When true, filter to members who attended at least once in the engagement window. */
  engagedOnly?: boolean;
}

// ── Frequency buckets ──────────────────────────────────────
// How often engaged members show up. Weekly / biweekly / monthly / occasional /
// dormant — thresholds computed over the engagement window.

export type FrequencyBucketKey =
  | 'weekly'
  | 'biweekly'
  | 'monthly'
  | 'occasional'
  | 'dormant';

export interface FrequencyBucket {
  key: FrequencyBucketKey;
  label: string;
  /** How many engaged members fall into this bucket. */
  members: number;
  /**
   * Human-readable rule used to place a member in this bucket, e.g.
   * "attended ≥75% of services in the window".
   */
  description: string;
}

export interface FrequencyBucketReport {
  windowMonths: number;
  servicesConsidered: number;
  engagedMembers: number;
  buckets: FrequencyBucket[];
}

export interface FrequencyBucketParams {
  branchId?: string;
  engagedWindowMonths?: number;
  departmentId?: string;
  fellowshipId?: string;
}

// ── First-time vs returning per week ───────────────────────

export interface FirstTimeReturningPoint {
  weekStart: string;
  /** Members whose earliest attendance record falls in this week. */
  firstTime: number;
  /** Members who had attended before this week. */
  returning: number;
}

export interface FirstTimeReturningParams {
  branchId?: string;
  weeks?: number;
  departmentId?: string;
  fellowshipId?: string;
}

// Dashboard summary feeding the Mission Control donuts: present/late/virtual
// status split + distinct-attendees ÷ active-members rate.
export interface AttendanceSummary {
  statusBreakdown: {
    present: number;
    late: number;
    virtual: number;
    total: number;
  };
  rate: {
    distinctAttendees: number;
    activeMembers: number;
    rate: number;
  };
}

export interface AttendanceSummaryParams {
  branchId?: string;
  weeks?: number;
  departmentId?: string;
  fellowshipId?: string;
}

export interface CohortDiffRequest {
  presentInServiceIds: string[];
  absentFromServiceIds: string[];
  presentMode: 'any' | 'all';
  absentMode: 'any' | 'all';
  branchId?: string;
}

export interface CohortDiffMember {
  memberId: string;
  firstName: string;
  lastName: string;
}

export interface CohortDiffResult {
  members: CohortDiffMember[];
}

// Department attendance breakdown (Phase 4a).
export interface DepartmentAttendanceMember {
  memberId: string;
  firstName: string;
  lastName: string;
  attendedCount: number;
  lateCount: number;
  totalServices: number;
  rate: number;
  lastAttendedAt: string | null;
}

export interface DepartmentAttendanceReport {
  department: { id: string; name: string; branchName: string };
  windowWeeks: number;
  totalServices: number;
  distinctAttendees: number;
  activeMembers: number;
  rate: number;
  members: DepartmentAttendanceMember[];
  trend: Array<{ weekStart: string; attendees: number }>;
}

// Fellowship attendance combined report (Phase 4b).
export interface FellowshipAttendanceMember {
  memberId: string;
  firstName: string;
  lastName: string;
  serviceAttendedCount: number;
  serviceRate: number;
  meetingAttendedCount: number;
  meetingRate: number;
}

export interface FellowshipAttendanceReport {
  fellowship: { id: string; name: string; branchName: string };
  windowWeeks: number;
  activeMembers: number;
  services: {
    totalServices: number;
    distinctAttendees: number;
    rate: number;
    trend: Array<{ weekStart: string; attendees: number }>;
  };
  meetings: {
    totalMeetings: number;
    distinctAttendees: number;
    rate: number;
    lastMeeting: { id: string; date: string; attended: number; total: number } | null;
  };
  members: FellowshipAttendanceMember[];
}

// Member personal attendance snapshot — drives /me/attendance + dashboard card.
export interface MyAttendanceSnapshot {
  windowWeeks: number;
  servicesInWindow: number;
  attendedCount: number;
  rate: number; // 0..1
  presentOnTimeCount: number;
  lateCount: number;
  virtualCount: number;
  missedCount: number;
  currentStreak: { kind: 'attended' | 'missed'; length: number };
  lastAttendedAt: string | null;
  lastService: { id: string; serviceDate: string; serviceType: string; serviceTitle: string | null } | null;
  history: Array<{ serviceId: string; serviceDate: string; serviceType: string; status: string | null }>;
}

export type { FormSubmission };

// Forms caller capabilities — drives /forms landing + /forms/submissions filter gating.
export interface FormsCapabilities {
  visibleFormTypes: FormType[];
  canSeeAttendees: boolean;
}

// ── /api/me/leadership — caller's leadership footprint ────────
// Echoes the branch-admin authority lists from AuthContext and adds the
// fellowship/department entities the caller leads or co-leads, so the web
// layer can render "what I'm responsible for" at a glance.

export interface MeLeadershipFellowship {
  id: string;
  fellowshipName: string;
  branchId: string;
}

export interface MeLeadershipDepartment {
  id: string;
  departmentName: string;
  branchId: string;
}

export interface MeLeadershipResponse {
  branchSystemAdminBranchIds: string[];
  branchDataAdminBranchIds: string[];
  leadFellowships: MeLeadershipFellowship[];
  coLeadFellowships: MeLeadershipFellowship[];
  leadDepartments: MeLeadershipDepartment[];
  deputyDepartments: MeLeadershipDepartment[];
}

// ── Unified inbox — approvals + follow-ups ────────────────
//
// Cross-domain feeds that walk the caller's scope grants and roll up every
// pending decision (approvals) or open task (follow-ups) into a single list
// the mobile app can render behind /approvals and /follow-ups. Every row
// discriminates on `kind` so callers can render + route per type.

export type MeApprovalItem =
  | {
      kind: 'member_signup';
      id: string;
      subjectMemberId: string;
      subjectName: string;
      branchName: string | null;
      createdAt: string;
    }
  | {
      kind: 'fellowship_join';
      id: string;
      subjectMemberId: string;
      subjectName: string;
      fellowshipId: string;
      fellowshipName: string;
      createdAt: string;
    }
  | {
      kind: 'department_join';
      id: string;
      subjectMemberId: string;
      subjectName: string;
      branchDeptId: string;
      departmentName: string;
      status: string;
      createdAt: string;
    };

export type MeFollowupItem =
  | {
      kind: 'soul';
      id: string;
      subjectName: string;
      status: string;
      createdAt: string;
    }
  | {
      kind: 'fellowship_followup';
      id: string;
      memberId: string;
      subjectName: string;
      fellowshipId: string;
      fellowshipName: string;
      nextFollowUpDate: string;
      notes: string | null;
    }
  | {
      kind: 'department_followup';
      id: string;
      memberId: string;
      subjectName: string;
      branchDeptId: string;
      departmentName: string;
      nextFollowUpDate: string;
      notes: string | null;
    }
  | {
      kind: 'mentor_enrollment';
      /** Enrollment id — mentors are surfaced per enrollment, not per note. */
      id: string;
      memberId: string;
      subjectName: string;
      /** ISO string; null when the mentor has not logged any followup yet. */
      lastContactedAt: string | null;
    }
  | {
      /**
       * Somebody the caller has been assigned to follow up.
       *
       * Unlike every other kind here, this item is not produced by a
       * follow-up row: it is produced by the ASSIGNMENT, so a person who has
       * never been contacted still appears. That is the point — the queue
       * exists so people in no group do not go missing.
       *
       * It carries `phone` and `email` because an active assignment widens the
       * directory for that one person: everybody else in the branch still
       * shows name, photo and branch. The assignee has to be able to ring
       * them.
       */
      kind: 'assigned_member';
      /** The assignment id, not a follow-up id. */
      id: string;
      memberId: string;
      subjectName: string;
      photoUrl: string | null;
      phone: string | null;
      email: string | null;
      /** Which relationship the assignment was made under. */
      contextKind: 'branch' | 'fellowship' | 'department';
      /** The container's name, or null for a branch-context assignment. */
      contextName: string | null;
      assignedAt: string;
      /** ISO string; null when nobody has logged a follow-up on them yet. */
      lastContactedAt: string | null;
    };

// ── Follow-up history (0046) ────────────────────────────────
//
// Unified per-member follow-up timeline surfaced on the member profile.
// Reads member_followups. Visit-shape fields are all optional so contact-only
// rows serialise cleanly with nulls.
//
// `source` is the follow-up's declared context. A 'branch' row is a pastoral
// follow-up made outside any group — the context people in no fellowship and
// no department have, and the one a pastor uses deliberately — so it carries
// no scope id or name.

export interface MemberFollowupHistoryItem {
  id: string;
  source: 'fellowship' | 'department' | 'branch';
  scopeId: string | null;
  scopeName: string | null;
  memberId: string;
  recordedById: string;
  recordedByFirstName: string;
  recordedByLastName: string;
  contactedAt: string;
  notes: string | null;
  contactMethod: string;
  contactStatus: string;
  type: 'contact' | 'visit';
  methods: string[] | null;
  contactReached: boolean | null;
  interestLevel: 'interested' | 'not_interested' | 'undecided' | null;
  visitKind: 'in_person' | 'virtual' | null;
  visitAnnounced: boolean | null;
  visitArrivalAt: string | null;
  visitDepartureAt: string | null;
  visitOutcome: 'present' | 'not_present' | 'rescheduled' | null;
  companionMemberIds: string[] | null;
  welfareConcern: boolean;
  safeguardingConcern: boolean;
  nextFollowUpDate: string | null;
}

// Welfare + safeguarding inbox item — same shape as the history item plus the
// subject member's name so leaders can triage without an extra fetch.
export interface ConcernInboxItem extends MemberFollowupHistoryItem {
  memberFirstName: string;
  memberLastName: string;
}

/**
 * The log side of the followups screen — every touchpoint the caller has
 * personally recorded, most-recent first. Complements MeFollowupItem which is
 * the inbox (things needing attention). Distinct entries per followup, unlike
 * the mentor_enrollment kind in MeFollowupItem which collapses to one per
 * enrollment.
 */
export type MeActivityItem =
  | {
      kind: 'soul_capture';
      id: string;
      subjectName: string;
      status: string;
      createdAt: string;
    }
  | {
      kind: 'fellowship_followup';
      id: string;
      memberId: string;
      subjectName: string;
      fellowshipId: string;
      fellowshipName: string;
      contactedAt: string;
      notes: string | null;
    }
  | {
      kind: 'department_followup';
      id: string;
      memberId: string;
      subjectName: string;
      branchDeptId: string;
      departmentName: string;
      contactedAt: string;
      notes: string | null;
    }
  | {
      kind: 'mentor_followup';
      id: string;
      enrollmentId: string;
      memberId: string;
      subjectName: string;
      contactedAt: string;
      note: string;
    };

// ── Branch role management — Branch System Admin assignments ─

export interface BranchRoleAssignment {
  id: string;
  memberId: string;
  member: {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
  };
  roleName: string;
  assignedDate: string;
  isActive: boolean;
}

export interface AssignBranchRoleRequest {
  memberId: string;
}

// ─────────────────────────────────────────────────────────────────────────
// Home / control centre (GET /api/me/home)
//
// One payload serving both the mobile home screen and the web control
// centre. The four blocks are the same on both platforms; `altitude`
// decides which appear and in what order. Mobile expresses priority by
// vertical order, web by position and size — same blocks, same contents.
//
// Items carry IDS, never routes. The two clients have different route trees
// (mobile `/rollcall/[fellowshipId]/[meetingId]`, web reaches the same
// register from the fellowship detail page), so each client maps `kind` +
// `refs` onto its own navigation.
//
// `altitude` is derived from capabilities only, never from systemRole as a
// permission carrier. See resolveHomeAltitude in apps/api/src/lib/leader-scope.ts.
// ─────────────────────────────────────────────────────────────────────────

/** Which lens the home surface renders at. `church` inverts section order. */
export type HomeAltitude = 'church' | 'branch' | 'group' | 'personal';

/** Entity ids a client needs to build its own route for an item. */
export interface HomeRefs {
  serviceId?: string;
  fellowshipId?: string;
  meetingId?: string;
  departmentId?: string;
  branchId?: string;
  memberId?: string;
  cohortId?: string;
  rotaInstanceId?: string;
}

/**
 * Something happening on a timeline. Informational — a tap navigates, but
 * the item itself is not a task the caller owes anyone.
 */
export interface HomeAgendaItem {
  kind: 'service' | 'rota' | 'fellowship_meeting' | 'membership_session';
  id: string;
  title: string;
  subtitle: string | null;
  /** ISO timestamp. */
  at: string;
  refs: HomeRefs;
}

/**
 * Something waiting on the caller. Always actionable. `count` is 1 for a
 * single item and >1 when the row collapses a group ("3 member approvals").
 */
export interface HomeTaskItem {
  kind:
    | 'member_approval'
    | 'fellowship_join'
    | 'department_join'
    | 'followup_due'
    | 'register_missing'
    | 'welfare_concern'
    | 'safeguarding_concern'
    | 'membership_interest'
    | 'rota_swap'
    | 'first_timer_followup';
  id: string;
  title: string;
  subtitle: string | null;
  count: number;
  /** `high` sorts first and renders with the warning treatment. */
  urgency: 'normal' | 'high';
  refs: HomeRefs;
}

export interface HomePulseMetric {
  key: string;
  label: string;
  value: number;
  /** Pre-formatted comparison, e.g. "−4% vs 4wk". Null when not computed. */
  delta: string | null;
}

export type HomeWarningKind =
  | 'attendance_unrecorded'
  | 'members_drifting'
  | 'branches_behind'
  | 'branch_without_pastor';

export interface HomePulseWarning {
  kind: HomeWarningKind;
  text: string;
  refs: HomeRefs;
}

/**
 * Live numbers. Present from `branch` altitude upward, null below it — a
 * group leader gets the same information group-shaped in `groups`, which
 * carries `lastPresent` / `lastTotal` per fellowship or department.
 */
export interface HomePulse {
  scope: 'church' | 'branch';
  scopeLabel: string;
  metrics: HomePulseMetric[];
  warnings: HomePulseWarning[];
}

/**
 * The tail block. A fellowship or department for a leader, a branch for a
 * system admin — `headcount` is members or congregation accordingly, and
 * `lastPresent`/`lastTotal` the most recent register or service turnout.
 */
export interface HomeGroupSummary {
  kind: 'fellowship' | 'department' | 'branch';
  id: string;
  name: string;
  headcount: number;
  lastPresent: number | null;
  lastTotal: number | null;
}

/**
 * Something that has already happened, newest first — the counterpart to the
 * agenda's what's next. Scoped by altitude: church sees every branch, branch
 * sees its own, a group leader sees only their groups, and a plain member
 * gets none (there is no community feed at personal altitude).
 */
export interface HomeActivityItem {
  kind:
    | 'member_joined'
    | 'soul_captured'
    | 'form_submitted'
    | 'membership_graduated'
    | 'fellowship_met';
  id: string;
  title: string;
  subtitle: string | null;
  at: string;
  refs: HomeRefs;
}

/** Shown only when a member has no group, no class and a thin profile. */
export interface HomeGettingStartedItem {
  key: 'join_fellowship' | 'membership_interest' | 'complete_profile';
  title: string;
}

export interface MeHomeResponse {
  altitude: HomeAltitude;
  today: HomeAgendaItem[];
  thisWeek: HomeAgendaItem[];
  needsYou: HomeTaskItem[];
  pulse: HomePulse | null;
  groups: HomeGroupSummary[];
  /** True when the caller is the Main Pastor of their branch (an identity on
   *  `branch_leadership`, independent of any RBAC grant they hold). */
  viewerIsBranchMainPastor: boolean;
  recentActivity: HomeActivityItem[];
  gettingStarted: HomeGettingStartedItem[];
  /** Consecutive weeks present at a service. Null above group altitude. */
  streakWeeks: number | null;
}

// ── Follow-up queues (GET /api/followups/queues/*) ─────────
//
// Two cohorts, deliberately two queues rather than one "needs follow-up"
// list: a first-timer is a welcome motion on a clock of hours to days, a
// member in no group is a retention motion on a clock of weeks.

export interface FollowupQueueRow {
  memberId: string;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  memberType: string;
  branchName: string | null;
  /** When they first appeared. */
  since: string | null;
  /** Who brought them, where the first-timer form recorded it. */
  invitedByName: string | null;
}

// ── Follow-up assignments ──────────────────────────────────
//
// Being assigned a person is what confers the right to follow them up (ruled
// 09/12/2026). Before this, a group's lead and deputy could act and nobody
// else could, so a 50-person ushers department had two people for 50.
//
// The context is explicit on every shape here rather than implied by a route,
// because an assignment made in one relationship must not grant reach in
// another: a fellowship leader checking on somebody pastorally and a
// department lead checking on their serving are two different jobs.

export type FollowupAssignmentContextKind = 'branch' | 'fellowship' | 'department';

/** Who holds one member, as the assigner's queue shows it. */
export interface FollowupAssignmentSummary {
  id: string;
  memberId: string;
  assignedToId: string;
  assignedToFirstName: string | null;
  assignedToLastName: string | null;
  assignedAt: string;
  /**
   * When it stops, for a campaign that runs a few days. Null, the common case,
   * means it runs until somebody ends it.
   */
  expiresAt: string | null;
  notes: string | null;
}

/**
 * One row of the assigner's queue: somebody the context is responsible for,
 * and who is holding them.
 *
 * `isUnassigned` is named rather than left for the client to derive, because
 * "nobody holds this person" is the thing the screen exists to show and it has
 * to mean the same on web and on mobile.
 */
export interface FollowupAssignmentQueueRow {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  assignments: FollowupAssignmentSummary[];
  isUnassigned: boolean;
}

/**
 * Somebody who may be given follow-up work in a context. For a group this is
 * the group's own roster; for the branch queue it is the branch's Follow-Up
 * Team, which is a different set from the queue itself, so a client cannot
 * derive it from `FollowupAssignmentQueueRow`.
 */
export interface FollowupAssignmentCandidate {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
}

export interface AssignFollowupRequest {
  contextKind: FollowupAssignmentContextKind;
  fellowshipId?: string | null;
  departmentId?: string | null;
  /** Branch context only. Absent means the caller's own branch. */
  branchId?: string | null;
  /** The subject: who is being followed up. */
  memberId: string;
  /** The follower-upper. Their assignment is what lets them log and read. */
  assignedToId: string;
  notes?: string | null;
  /**
   * When the assignment stops, ISO. For the mass campaigns that run a few days.
   *
   * Absent means it runs until somebody ends it, which is every assignment the
   * Follow-Up Team makes week to week. Must be in the future: the server
   * refuses a date already past, because such a row would grant nothing from
   * the moment it was written.
   */
  expiresAt?: string | null;
}

export interface FollowupAssignmentQueueParams {
  contextKind: FollowupAssignmentContextKind;
  fellowshipId?: string;
  departmentId?: string;
  branchId?: string;
}

/**
 * An assignment row as stored. Ended, never deleted: who was responsible for
 * whom is the same kind of record as a follow-up itself.
 */
export interface FollowupAssignment {
  id: string;
  branchId: string;
  contextKind: FollowupAssignmentContextKind;
  fellowshipId: string | null;
  departmentId: string | null;
  memberId: string;
  assignedToId: string;
  assignedById: string;
  assignedAt: string;
  expiresAt: string | null;
  isActive: boolean;
  endedAt: string | null;
  endedReason:
    | 'unassigned'
    | 'joined_group'
    | 'left_group'
    | 'assignee_left'
    | 'subject_inactive'
    // Written only by the nightly sweep, never by a client.
    | 'expired'
    | null;
  endedById: string | null;
  notes: string | null;
}

export interface DueFollowupRow {
  id: string;
  memberId: string;
  firstName: string;
  lastName: string;
  contextKind: string;
  nextFollowUpDate: string | null;
  assignedToId: string | null;
}

/**
 * A sign-in that has proved a password but not yet a second factor.
 *
 * `token` is NOT an access token. `authMiddleware` refuses it for every
 * `/api/*` route except the MFA endpoints, so holding one grants nothing but
 * the right to finish signing in. It is short-lived for the same reason.
 *
 * `stage` says which half is outstanding:
 *   - `challenge` — a factor exists; produce a code from it.
 *   - `enrolment` — none exists and one is now required; set one up first.
 */
export interface MfaChallenge {
  token: string;
  stage: 'challenge' | 'enrolment';
}

/**
 * The `kind` claim on a pre-MFA token.
 *
 * Defined here rather than in the API because three packages need to agree on
 * it: the API signs it, `authMiddleware` refuses it, and the web and mobile
 * sign-in screens read it to recognise one. It was an API-local constant and
 * the clients were about to hand-copy the string, which is how two of them
 * end up disagreeing.
 */
export const MFA_TOKEN_KIND = 'mfa-pending';

/**
 * Does this string even claim to be a pre-MFA token?
 *
 * **This is a shape check, not authentication.** It reads an unverified JWT
 * payload, which anyone can write. Only the server's signature check decides
 * whether a token is real, and nothing here grants anything.
 *
 * It exists because the OAuth callback receives this value in the URL
 * fragment, where anyone can put anything, and a bare truthiness test on it
 * let any non-empty string send a member into the second-factor flow. CodeQL
 * flags that shape as `js/user-controlled-bypass`, and it is a fair
 * complaint: rubbish in the fragment should fall through to the ordinary
 * error path, not strand someone on a screen holding a token the server will
 * refuse.
 *
 * Expiry is deliberately NOT checked. An expired token should still reach the
 * server, so the member is told "please sign in again" by the only party that
 * actually knows, rather than being guessed at here and sent away with a
 * message about their provider.
 */
export function looksLikeMfaToken(raw: string | null | undefined): raw is string {
  if (!raw) return false;

  const parts = raw.split('.');
  if (parts.length !== 3) return false;
  // One character class, anchored, no nesting: linear, so no backtracking
  // blow-up on a long fragment. (A previous regex in this codebase was not.)
  if (!parts.every((part) => /^[A-Za-z0-9_-]+$/.test(part))) return false;

  try {
    const payload: unknown = JSON.parse(
      atob(parts[1]!.replace(/-/g, '+').replace(/_/g, '/')),
    );
    return (
      typeof payload === 'object' &&
      payload !== null &&
      (payload as Record<string, unknown>)['kind'] === MFA_TOKEN_KIND
    );
  } catch {
    return false;
  }
}

/**
 * Where a member stands with their second factor. `GET /api/auth/mfa/status`.
 *
 * `enrolled` and `required` are independent on purpose, and the pair is what
 * the settings card reads:
 *   - required and not enrolled  → the nag, and after the cutover a lock-out
 *   - enrolled and not required  → a member who turned it on voluntarily
 *   - neither                    → an ordinary member; offer it, don't push
 */
export interface MfaStatus {
  /** A confirmed factor exists. Only this counts as having MFA. */
  enrolled: boolean;
  /** A QR code was generated and never proved. Not a factor. */
  pendingEnrolment: boolean;
  /** This member is privileged, so a factor is expected of them. */
  required: boolean;
  backupCodesRemaining: number;
}

/**
 * `POST /api/auth/mfa/enrol`. The secret in two forms, because an authenticator
 * on the same device as the browser cannot scan the screen it is drawn on.
 */
export interface MfaEnrolmentStart {
  /** For the "enter a setup key instead" path. */
  secretBase32: string;
  /** `otpauth://totp/...`, which is what the QR encodes. */
  enrolmentUri: string;
}

/** Shown once, never retrievable. Both `/confirm` and `/backup-codes` return it. */
export interface MfaBackupCodes {
  backupCodes: string[];
}

/**
 * `POST /api/auth/mfa/confirm`.
 *
 * Carries a session only when the caller was mid-sign-in: confirming IS
 * proving a factor, so someone the cutover forced into enrolment is signed in
 * by the same call rather than sent back to type a second code.
 */
export interface MfaConfirmResponse extends MfaBackupCodes {
  tokens?: AuthTokens;
  member?: MemberProfile;
  mfaSetupRecommended?: boolean;
}

/**
 * `POST /api/auth/mfa/verify`. The pre-MFA token plus a code, exchanged for a
 * real session.
 *
 * `tokens` is optional for the same reason it is on `LoginResponse`: the
 * server's session shape is one type, and a client that assumes a session is
 * always there finds out on the first 401 instead of at compile time.
 */
export interface MfaVerifyResponse {
  tokens?: AuthTokens;
  member: MemberProfile;
  mfaSetupRecommended?: boolean;
  /** Which kind of code was accepted, so the UI can warn after a backup code. */
  mfaMethod: 'totp' | 'backup-code';
  backupCodesRemaining: number;
}

/** A TOTP code or a formatted backup code. The server decides which it is. */
export interface MfaCodeRequest {
  code: string;
}

/** `/disable` and `/backup-codes` both re-ask for the password. */
export interface MfaPasswordRequest {
  currentPassword: string;
}

// ── Onboarding backfill ────────────────────────────────────
//
// Recording membership-class and New Believers completions that happened
// before the branch was on Kairos. Deliberately NOT the ongoing path: a cohort
// that graduates in Kairos certifies its members through `graduateEnrollments`,
// and a New Believer advanced to `completed` is stamped by `updateEnrollment`.
// This exists for the one-time load, where there are no cohort rows to hang
// the history on.

export type BackfillClass = 'new-believers' | 'membership';

export interface BackfillCandidate {
  memberId: string;
  firstName: string;
  lastName: string;
  email: string | null;
  // Both classes on every row, so the admin can see what someone already has
  // in the other column. The two records are independent and the UI must not
  // imply that completing one implies the other.
  membershipCompleted: boolean;
  membershipCompletedAt: string | null;
  newBelieversCompleted: boolean;
  newBelieversCompletedAt: string | null;
  /** Whether this row already has the record for the class being backfilled. */
  alreadyRecorded: boolean;
}

export interface BackfillCandidatePage {
  items: BackfillCandidate[];
  total: number;
  page: number;
  limit: number;
}

export interface BackfillMatchCandidate {
  memberId: string;
  name: string;
  email: string | null;
  alreadyRecorded: boolean;
}

export interface BackfillMatchResult {
  matched: BackfillMatchCandidate[];
  alreadyRecorded: BackfillMatchCandidate[];
  notFound: string[];
  /**
   * Lines that resolved to more than one member of the branch. Never guessed
   * between: attaching a church record to the wrong person of the same name is
   * worse than asking.
   */
  ambiguous: Array<{ line: string; candidates: BackfillMatchCandidate[] }>;
}

export interface BackfillRecordResult {
  recorded: number;
  /** Already had the record; left exactly as it was, date included. */
  skipped: string[];
  /** Sent but not found in the target branch, or not active. */
  unknown: string[];
}
