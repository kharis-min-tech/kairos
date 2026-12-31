// ── Entity interfaces ─────────────────────────────────────
// Match Drizzle schema column names (camelCase TS, snake_case SQL)

import type {
  BranchType,
  Gender,
  LeadershipRole,
  AttendanceStatus,
  FellowshipType,
  MemberApprovalStatus,
  SystemRole,
  SoulStatus,
  ContactMethod,
  ContactStatus,
  DepartmentJoinRequestStatus,
  UniformGenderTarget,
  RotaRecurrence,
  RotaInstanceStatus,
  RotaAssignmentStatus,
  RotaSwapRequestStatus,
  MemberType,
  FormType,
  FormSubmissionStatus,
  ServiceType,
  ServiceAttendanceStatus,
} from './enums';

// `RoleScope` lives in api.ts, which imports from this file. A type-only
// import is erased at compile time, so the cycle never exists at runtime and
// the alternative, hand-copying the four scope kinds, is the thing the RBAC
// notes warn about: `matchesCapability` had three copies before the church
// scope arrived and two of them were wrong.
import type { RoleScope } from './api';

// ── Base ───────────────────────────────────────────────────

interface BaseEntity {
  id: string; // UUID
  createdAt: Date;
  updatedAt: Date;
}

// ── Region ─────────────────────────────────────────────────

export interface Region extends BaseEntity {
  regionName: string;
  country: string;
  /** Populated by GET /api/branches/regions to gate edit/delete in the UI.
   *  Other consumers can ignore it. */
  branchCount?: number;
}

// ── Branch ─────────────────────────────────────────────────

export interface ServiceSchedule {
  day: string;
  time: string;
  type: string;
}

export interface Branch extends BaseEntity {
  branchName: string;
  regionId: string;
  branchType: BranchType;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  email: string | null;
  establishedDate: string | null; // ISO date string
  isActive: boolean;
  serviceSchedule?: ServiceSchedule[];
  selfCheckInEnabled: boolean;
  selfCheckInOpenMinutesBefore: number;
  selfCheckInCloseMinutesAfter: number;
  selfCheckInLateAfterMinutes: number;
}

export interface BranchWithRegion extends Branch {
  regionName: string;
}

/**
 * A branch reduced to a pin: what the fellowship map needs and nothing else.
 *
 * Separate from `BranchWithRegion` because `GET /api/branches/locations` is
 * church-wide where `GET /api/branches` is grant-filtered, so the two must
 * not be interchangeable at a call site. `latitude` and `longitude` are
 * non-nullable here: the endpoint drops rows that have no coordinates.
 */
export interface BranchLocation {
  id: string;
  branchName: string;
  branchType: BranchType;
  city: string | null;
  regionName: string;
  country: string;
  latitude: number;
  longitude: number;
}

// ── Member ─────────────────────────────────────────────────

export interface Member extends BaseEntity {
  firstName: string;
  lastName: string;
  middleName: string | null;
  dateOfBirth: string | null; // ISO date string
  gender: Gender | null;
  email: string;
  phone: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  homeBranchId: string;
  secondaryBranchId: string | null;
  isAtSecondaryBranch: boolean;
  secondaryAddress: string | null;
  secondaryCity: string | null;
  secondaryPostalCode: string | null;
  membershipDate: string; // ISO date string
  isActive: boolean;
  photoUrl: string | null;
  emergencyContactName: string | null;
  emergencyContactPhone: string | null;
  emergencyContactRelationship: string | null;
  approvalStatus: MemberApprovalStatus;
  systemRole: SystemRole;
  // RBAC Phase 4a: display-only title (e.g. 'Pastor', 'Reverend', 'Elder')
  // preserved across the systemRole collapse. Null for members who don't
  // hold a ceremonial title.
  honorific: string | null;
  // Collected once on the Kingdom Service application and kept here rather
  // than inside that request's row, so it stays queryable church-wide.
  profession: string | null;
  memberType: MemberType;
  // Task #33 P1: whether the member completed the 4-week membership class,
  // and when. The flag is the signal and the timestamp is only the date:
  // migration 0073 split them so the onboarding backfill could record a
  // Member whose branch knows they did the class and not when. A client that
  // asks "is this a Member?" reads `membershipClassCompleted`; one that
  // prints the date reads `membershipClassCompletedAt` and must handle null
  // on a confirmed Member. See docs/domain-model.md §0.
  membershipClassCompleted: boolean;
  membershipClassCompletedAt: string | null;
  emailVerified: boolean;
  mustChangePassword: boolean;
  // Phase 1.5 Better-Auth: TRUE while an OAuth-signup member still needs to
  // fill phone, home branch, and T&C consent via the onboarding profile
  // screen. Dashboard guards redirect to /profile?onboarding=1 until the
  // POST /api/auth/complete-oauth-profile endpoint clears it. Password
  // signups always come back FALSE.
  mustCompleteProfile: boolean;
}

export interface MemberWithBranch extends Member {
  branchName: string;
}

// ── Branch Leadership ──────────────────────────────────────

export interface BranchLeadership extends BaseEntity {
  branchId: string;
  memberId: string;
  role: LeadershipRole;
  startDate: string; // ISO date string
  endDate: string | null;
  isCurrent: boolean;
}

export interface BranchLeadershipWithMember extends BranchLeadership {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
}

// ── Role ───────────────────────────────────────────────────

export interface Role extends BaseEntity {
  roleName: string;
  description: string | null;
  isActive: boolean;
}

// ── Member Role ────────────────────────────────────────────

export interface MemberRole extends BaseEntity {
  memberId: string;
  roleId: string;
  /**
   * The branch the row is FILED under, which is not the same thing as the
   * authority's reach.
   *
   * For a branch-scoped grant the two coincide. For a church-scoped grant
   * (Safeguarding Head, Membership Admin, Gift Aid Admin) this is only a
   * query handle, "whose grants are in branch B", and the reach is the whole
   * church. Read `scopeKind` to tell which, and never present this column as
   * the answer to "where does this role apply?".
   *
   * This interface lagged the table for three scopes' worth of migrations,
   * which is how two UIs came to render `branchName` as the scope of a
   * church-wide role.
   */
  branchId: string;
  scopeKind: RoleScope['kind'];
  /**
   * The entity the grant names. `CHURCH_SCOPE_ID` (the nil UUID) when
   * `scopeKind` is `'church'`: a church scope names no entity, so this is a
   * sentinel and must never be dereferenced.
   */
  scopeId: string;
  assignedDate: string; // ISO date string
  endDate: string | null;
  isActive: boolean;
  notes: string | null;
}

export interface MemberRoleWithDetails extends MemberRole {
  roleName: string;
  branchName: string;
}

/**
 * One row of the assignable-roles catalogue (`GET /api/members/roles`).
 *
 * `scopeKind` is what lets a client ask the branch question only when the
 * branch question has an answer. Without it both member-detail screens showed
 * a mandatory branch picker for a church-wide role, so the admin had to name
 * a branch that the grant would then ignore.
 */
export interface RoleCatalogEntry {
  id: string;
  roleName: string;
  description: string | null;
  scopeKind: RoleScope['kind'];
}

// ── Fellowship ─────────────────────────────────────────────

export interface Fellowship extends BaseEntity {
  fellowshipName: string;
  branchId: string;
  fellowshipType: FellowshipType;
  description: string | null;
  leaderId: string | null;
  coLeaderId: string | null;
  meetingSchedule: string | null;
  meetingDay: string | null;
  meetingTime: string | null;
  address: string | null;
  city: string | null;
  postalCode: string | null;
  latitude: number | null;
  longitude: number | null;
  country: string | null;
  isActive: boolean;
}

export interface FellowshipWithBranch extends Fellowship {
  branchName: string;
  leaderFirstName?: string | null;
  leaderLastName?: string | null;
  memberCount?: number;
  /** Only on the single-fellowship response, not on list rows. */
  rosterAccess?: RosterAccess;
}

/**
 * How much of a group's roster the caller may see. Travels on the DETAIL
 * response beside the member count, so a client can tell "this group is empty"
 * from "you may not see who is in it" — the roster endpoint returns `[]` for
 * both, which is how a department whose list badge read "4 members" came to
 * say "No members recorded yet" on the next screen.
 */
export type RosterAccess = 'full' | 'peer' | 'none';

// ── Fellowship Member ──────────────────────────────────────

export interface FellowshipMember extends BaseEntity {
  fellowshipId: string;
  memberId: string;
  joinDate: string; // ISO date string
  leaveDate: string | null;
  isActive: boolean;
  notes: string | null;
}

/**
 * A roster row. The fields a caller receives depend on what they are to the
 * fellowship, so everything beyond "who is this" is OPTIONAL rather than
 * guaranteed — see `ROSTER_CORE_FIELDS` in apps/api/src/fellowships/service.ts.
 *
 *   full (branch read / this fellowship's leader) → every field
 *   peer (an active member)                       → the core only
 *
 * Withheld fields are absent, not null, so a reader cannot confuse "not sent
 * to you" with "not recorded". Declaring them optional here is what makes the
 * client handle that instead of trusting a `joinDate` that may not have come.
 */
export interface FellowshipMemberWithDetails
  extends Pick<FellowshipMember, 'id' | 'fellowshipId' | 'memberId' | 'isActive'>,
    Partial<Omit<FellowshipMember, 'id' | 'fellowshipId' | 'memberId' | 'isActive'>> {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
  /**
   * Active New Believers enrollment stage for this member in the fellowship's branch.
   * Absent for a peer: someone's position in a discipleship pipeline is not
   * their fellow members' business.
   */
  nbStage?: string | null;
}

// ── Fellowship Meeting ─────────────────────────────────────

export interface FellowshipMeeting extends BaseEntity {
  fellowshipId: string;
  meetingDate: Date;
  meetingTitle: string | null;
  meetingTopic: string | null;
  meetingNotes: string | null;
  location: string | null;
  durationMinutes: number | null;
  createdBy: string | null;
}

// ── Fellowship Meeting Attendance ──────────────────────────

export interface FellowshipMeetingAttendance {
  meetingId: string;
  memberId: string;
  attendanceStatus: AttendanceStatus;
  arrivalTime: Date | null;
  notes: string | null;
  recordedAt: Date;
  recordedBy: string | null;
}

// ── Fellowship Join Request ────────────────────────────────

export interface FellowshipJoinRequest extends BaseEntity {
  fellowshipId: string;
  memberId: string;
  status: 'pending' | 'approved' | 'rejected';
  notes: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
}

/** The applicant's own view: which fellowship, at which branch. */
/**
 * A child on the caller's own record. Under-16s have no login; the guardian
 * holds the record, so this is the shape a parent sees and manages.
 */
export interface MyChild {
  id: string;
  firstName: string;
  lastName: string;
  dateOfBirth: string | null;
  gender: string | null;
  memberType: MemberType;
  photoUrl?: string | null;
  homeBranchId: string;
  /** Mother, Father, Guardian … as the parent described it. Null if unsaid. */
  relationship: string | null;
  isPrimaryGuardian: boolean;
  createdAt: Date;
}

export interface AddMyChildRequest {
  firstName: string;
  lastName: string;
  /** YYYY-MM-DD. Required — every U16 protection keys off the age. */
  dateOfBirth: string;
  gender?: 'Male' | 'Female';
  relationship?: 'Mother' | 'Father' | 'Grandparent' | 'Guardian' | 'Carer' | 'Other';
}

export interface MyFellowshipJoinRequest extends FellowshipJoinRequest {
  fellowshipName: string;
  branchId: string;
  branchName: string;
}

export interface FellowshipJoinRequestWithMember extends FellowshipJoinRequest {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
}

// ── Fellowship Followup ────────────────────────────────────

// 0046 visit-shape: split follow-ups into contact + visit types, each with
// their own set of populated fields. Legacy contactMethod/contactStatus stay
// populated for back-compat with old readers.
export type FollowupType = 'contact' | 'visit';
export type FollowupMethod =
  | 'phone_call'
  | 'text_message'
  | 'whatsapp'
  | 'email'
  | 'in_person'
  | 'virtual'
  | 'other';
export type InterestLevel = 'interested' | 'not_interested' | 'undecided';
export type VisitKind = 'in_person' | 'virtual';
export type VisitOutcome = 'present' | 'not_present' | 'rescheduled';

export interface FellowshipFollowup extends BaseEntity {
  fellowshipId: string;
  memberId: string;
  recordedById: string;
  assignedToId: string | null;
  contactedAt: Date;
  contactMethod: ContactMethod;
  contactStatus: ContactStatus;
  durationMinutes: number | null;
  notes: string | null;
  nextFollowUpDate: string | null; // ISO date string
  // Visit-shape (0046)
  type: FollowupType;
  methods: FollowupMethod[] | null;
  contactReached: boolean | null;
  interestLevel: InterestLevel | null;
  visitKind: VisitKind | null;
  visitAnnounced: boolean | null;
  visitArrivalAt: string | null; // ISO timestamp
  visitDepartureAt: string | null;
  visitOutcome: VisitOutcome | null;
  companionMemberIds: string[] | null;
  welfareConcern: boolean;
  safeguardingConcern: boolean;
}

export interface FellowshipFollowupWithDetails extends FellowshipFollowup {
  memberFirstName: string;
  memberLastName: string;
  recordedByFirstName: string;
  recordedByLastName: string;
  assignedToFirstName?: string | null;
  assignedToLastName?: string | null;
  daysSinceFollowup?: number;
  isOverdue?: boolean;
}

// ── Outreach Program ───────────────────────────────────────

export interface OutreachProgram extends BaseEntity {
  branchId: string;
  programName: string;
  programDate: string; // ISO date string
  location: string;
  address: string | null;
  city: string | null;
  description: string | null;
  coordinatorId: string | null;
  coordinatorName?: string | null;
  createdBy?: string | null;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
  totalSoulsReached: number;
  notes: string | null;
  isCompleted: boolean;
  isOpenToAllBranches?: boolean;
}

export interface OutreachProgramWithDetails extends OutreachProgram {
  branchName: string;
  coordinatorFirstName?: string | null;
  coordinatorLastName?: string | null;
  createdByName?: string | null;
  // For members
  isRegistered?: boolean;
  // For leaders/pastors/admin
  participantCount?: number;
  totalMembers?: number;
}

// ── Soul ───────────────────────────────────────────────────

export interface Soul extends BaseEntity {
  outreachId: string | null;
  firstName: string;
  lastName: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  city: string | null;
  gender: Gender | null;
  ageRange: string | null;
  assignedMemberId: string | null;
  convertedToMemberId: string | null;
  fellowshipId?: string | null;
  branchDepartmentId?: string | null;
  status: SoulStatus;
  notes: string | null;
}

export interface SoulWithDetails extends Soul {
  outreachProgramName?: string | null;
  assignedMemberFirstName?: string | null;
  assignedMemberLastName?: string | null;
  convertedMemberFirstName?: string | null;
  convertedMemberLastName?: string | null;
  daysSinceLastFollowUp?: number;
  isOverdue?: boolean;
}

// ── Follow Up ──────────────────────────────────────────────

export interface FollowUp extends BaseEntity {
  soulId: string;
  memberId: string;
  followUpDate: Date;
  contactMethod: ContactMethod | null;
  contactStatus: ContactStatus;
  durationMinutes: number | null;
  notes: string | null;
  nextFollowUpDate: string | null; // ISO date string
}

export interface FollowUpWithDetails extends FollowUp {
  memberFirstName: string;
  memberLastName: string;
  soulFirstName: string;
  soulLastName: string;
}

// ── Outreach Participant ───────────────────────────────────

export interface OutreachParticipant {
  outreachId: string;
  memberId: string;
  role: string | null;
  notes: string | null;
  createdAt: Date;
}

export interface OutreachParticipantWithMember extends OutreachParticipant {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
}

// ── New Believers ────────────────────────────────────────
export interface NewBelieverEnrollment {
  id: string;
  memberId: string;
  branchId: string;
  teacherId?: string | null;
  stage: string;
  enrolledAt: string;
  completedAt?: string | null;
  sessionCompletedAt?: Record<string, string> | null;
  sessionFeedback?: Record<string, string> | null;
  joinedDepartmentId?: string | null;
  notes?: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface NewBelieverEnrollmentWithMember extends NewBelieverEnrollment {
  memberFirstName: string;
  memberLastName: string;
  teacherFirstName?: string | null;
  teacherLastName?: string | null;
  mentorId?: string | null;
  mentorFirstName?: string | null;
  mentorLastName?: string | null;
}

export interface NewBelieverAttendanceLogItem {
  sessionId: string;
  sessionDate: string;
  sessionStage: string;
  topic?: string | null;
  attended: boolean;
  notes?: string | null;
  recordedAt?: string | null;
}

/**
 * Return shape of `GET /api/new-believers/enrollments/:id`. Extends the list
 * row with the per-enrollment attendance history the server joins in — used
 * by the mobile enrollment detail to gate "Mark session complete" when no
 * attendance row exists for the current stage.
 */
export type NewBelieverEnrollmentDetail = NewBelieverEnrollmentWithMember & {
  attendanceHistory?: NewBelieverAttendanceLogItem[];
};

export interface NewBelieverSession {
  id: string;
  branchId: string;
  teacherId?: string | null;
  teacherFirstName?: string | null;
  teacherLastName?: string | null;
  sessionStage: string;
  sessionDate: string;
  topic: string;
  location?: string | null;
  notes?: string | null;
  feedback?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface NewBelieverAttendance {
  sessionId: string;
  enrollmentId: string;
  attended: boolean;
  notes?: string | null;
  recordedAt: string;
}

export interface NewBelieverAttendanceWithMember extends NewBelieverAttendance {
  memberFirstName: string;
  memberLastName: string;
}

// ── New Believers — programme-health insights ─────────────

export interface NewBelieverAttendanceTrendPoint {
  sessionId: string;
  sessionDate: string;
  sessionStage: string;
  topic: string | null;
  attended: number;
  eligible: number;
  attendanceRate: number;
}

export type NewBelieverStageFunnel = Record<
  'enrolled' | 'session-1' | 'session-2' | 'session-3' | 'session-4' | 'completed' | 'integrated',
  number
>;

export interface NewBelieverHealthSummary {
  attendanceTrend: NewBelieverAttendanceTrendPoint[];
  stageFunnel: NewBelieverStageFunnel;
  stale: { count: number; thresholdDays: number };
  summary: { avgAttendanceRate: number | null; activeEnrollments: number };
}
// ── Departments (global catalogue) ─────────────────────────

export interface Department extends BaseEntity {
  departmentName: string;
  description: string | null;
  iconKey: string | null;
  isActive: boolean;
}

// ── Branch Department (per-branch instance) ────────────────

export interface BranchDepartment extends BaseEntity {
  branchId: string;
  departmentId: string;
  leadMemberId: string;
  deputyMemberId: string | null;
  description: string | null;
  startDate: string; // ISO date string
  endDate: string | null;
  isActive: boolean;
  probationDays: number;
}

export interface BranchDepartmentWithDetails extends BranchDepartment {
  departmentName: string;
  iconKey: string | null;
  branchName: string;
  leadFirstName: string;
  leadLastName: string;
  leadPhotoUrl?: string | null;
  deputyFirstName?: string | null;
  deputyLastName?: string | null;
  deputyPhotoUrl?: string | null;
  memberCount?: number;
  pendingJoinRequestCount?: number;
  /** Only on the single-department response, not on list rows. */
  rosterAccess?: RosterAccess;
}

// ── Department Member ──────────────────────────────────────

export interface DepartmentMember extends BaseEntity {
  branchDepartmentId: string;
  memberId: string;
  joinDate: string; // ISO date string
  leaveDate: string | null;
  isActive: boolean;
  notes: string | null;
  membershipStatus: 'probation' | 'active';
  probationEndDate: string | null;
}

/**
 * A roster row. As with the fellowship twin, everything beyond "who is this" is
 * OPTIONAL, because a peer teammate receives only the core —
 * `ROSTER_CORE_FIELDS` in apps/api/src/departments/service.ts.
 *
 * `notes` in particular is written only by a holder of `department:write`, so
 * it is leadership commentary about a member and never reaches a peer.
 */
export interface DepartmentMemberWithDetails
  extends Pick<DepartmentMember, 'id' | 'branchDepartmentId' | 'memberId' | 'isActive'>,
    Partial<Omit<DepartmentMember, 'id' | 'branchDepartmentId' | 'memberId' | 'isActive'>> {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
  memberEmail?: string | null;
  memberPhone?: string | null;
  /**
   * Active New Believers enrollment stage for this member in the department's branch.
   * Absent for a peer.
   */
  nbStage?: string | null;
}

// ── Department Join Request ────────────────────────────────

export interface DepartmentJoinRequest extends BaseEntity {
  branchDepartmentId: string;
  memberId: string;
  status: DepartmentJoinRequestStatus;
  notes: string | null;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewNotes: string | null;
  interviewScheduledAt: Date | null;
  interviewFormat: 'in_person' | 'virtual' | null;
  interviewLocation: string | null;
  interviewerOneId: string | null;
  interviewerTwoId: string | null;
  interviewOutcome: 'pass' | 'fail' | 'pending' | null;
  interviewNotes: string | null;
  offeredAt: Date | null;
  offerExpiresAt: Date | null;
  offerMessage: string | null;
  offerRespondedAt: Date | null;
  offerResponse: 'accepted' | 'declined' | null;
  probationDays: number | null;
  probationStartDate: string | null;
  probationEndDate: string | null;
  probationOutcome: 'passed' | 'failed' | 'pending' | null;
  probationNotes: string | null;
}

export interface DepartmentJoinRequestWithMember extends DepartmentJoinRequest {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
  memberEmail?: string | null;
  memberPhone?: string | null;
  interviewerOneFirstName?: string | null;
  interviewerOneLastName?: string | null;
  interviewerTwoFirstName?: string | null;
  interviewerTwoLastName?: string | null;
}

export interface MyDepartmentJoinRequest extends DepartmentJoinRequest {
  branchId: string;
  branchName: string;
  departmentId: string;
  departmentName: string;
  iconKey: string | null;
}

// ── Department Followup ────────────────────────────────────

export interface DepartmentFollowup extends BaseEntity {
  branchDepartmentId: string;
  memberId: string;
  recordedById: string;
  assignedToId: string | null;
  contactedAt: Date;
  contactMethod: ContactMethod;
  contactStatus: ContactStatus;
  durationMinutes: number | null;
  notes: string | null;
  nextFollowUpDate: string | null; // ISO date string
  // Visit-shape (0046). See FellowshipFollowup for the field-by-field rationale.
  type: FollowupType;
  methods: FollowupMethod[] | null;
  contactReached: boolean | null;
  interestLevel: InterestLevel | null;
  visitKind: VisitKind | null;
  visitAnnounced: boolean | null;
  visitArrivalAt: string | null;
  visitDepartureAt: string | null;
  visitOutcome: VisitOutcome | null;
  companionMemberIds: string[] | null;
  welfareConcern: boolean;
  safeguardingConcern: boolean;
}

export interface DepartmentFollowupWithDetails extends DepartmentFollowup {
  memberFirstName: string;
  memberLastName: string;
  recordedByFirstName: string;
  recordedByLastName: string;
  assignedToFirstName?: string | null;
  assignedToLastName?: string | null;
  daysSinceFollowup?: number;
  isOverdue?: boolean;
}

export interface OverdueFollowupRow {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
  email: string | null;
  lastContactedAt: string | null;
  daysSinceFollowup: number | null;
  isOverdue: boolean;
}

// ── Department Uniform Outfit ──────────────────────────────

export interface DepartmentUniformOutfit extends BaseEntity {
  branchDepartmentId: string;
  name: string;
  imageUrl: string;
  genderTarget: UniformGenderTarget;
  notes: string | null;
  isActive: boolean;
  uploadedById: string | null;
}

// ── Department Uniform Schedule ────────────────────────────

export interface DepartmentUniformSchedule extends BaseEntity {
  branchDepartmentId: string;
  outfitId: string;
  serviceDate: string; // ISO date string
  genderTarget: UniformGenderTarget;
  notes: string | null;
}

export interface DepartmentUniformScheduleWithOutfit extends DepartmentUniformSchedule {
  outfitName: string;
  outfitImageUrl: string;
  affectsCount: number;
}

// ── Rota Template ──────────────────────────────────────────

export interface RotaTemplate extends BaseEntity {
  branchDepartmentId: string;
  name: string;
  recurrence: RotaRecurrence;
  weekday: number; // 0=Sunday … 6=Saturday
  defaultStartTime: string | null; // HH:mm:ss
  notes: string | null;
  isActive: boolean;
}

export interface RotaTemplateWithSummary extends RotaTemplate {
  slotCount: number;
  positionCount: number;
  poolCount: number;
  lastGeneratedAt: string | null; // ISO date string
}

// ── Rota Template Slot ─────────────────────────────────────

export interface RotaTemplateSlot extends BaseEntity {
  templateId: string;
  roleName: string;
  positionsRequired: number;
  sortOrder: number | null;
  notes: string | null;
}

// ── Rota Pool Member ───────────────────────────────────────

export interface RotaPoolMember extends BaseEntity {
  templateId: string;
  memberId: string;
  preferredRoleName: string | null;
  lastScheduledAt: string | null; // ISO date string
  isActive: boolean;
  notes: string | null;
}

export interface RotaPoolMemberWithDetails extends RotaPoolMember {
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
}

// ── Rota Instance ──────────────────────────────────────────

export interface RotaInstance extends BaseEntity {
  templateId: string;
  serviceDate: string; // ISO date string
  status: RotaInstanceStatus;
  publishedAt: Date | null;
  notes: string | null;
}
export interface RotaInstanceAssignedMember {
  memberId: string;
  firstName: string;
  lastName: string;
  photoUrl: string | null;
}

export interface RotaInstanceWithSummary extends RotaInstance {
  templateName: string | null;
  templateStartTime: string | null; // HH:mm:ss
  totalSlots: number;
  filledSlots: number;
  openSlots: number;
  assignedMembers: RotaInstanceAssignedMember[];
}
// ── Rota Assignment ────────────────────────────────────────

export interface RotaAssignment extends BaseEntity {
  instanceId: string;
  slotId: string;
  memberId: string | null;
  status: RotaAssignmentStatus;
  notes: string | null;
  respondedAt: Date | null;
}

export interface RotaAssignmentWithDetails extends RotaAssignment {
  roleName: string;
  sortOrder: number | null;
  memberFirstName?: string | null;
  memberLastName?: string | null;
  memberPhotoUrl?: string | null;
}

// ── Rota Swap Request ──────────────────────────────────────

export interface RotaSwapRequest extends BaseEntity {
  assignmentId: string;
  requesterId: string;
  proposedMemberId: string | null;
  reason: string | null;
  status: RotaSwapRequestStatus;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  reviewNotes: string | null;
}

export interface RotaSwapRequestWithDetails extends RotaSwapRequest {
  serviceDate: string;
  roleName: string;
  requesterFirstName: string;
  requesterLastName: string;
  proposedFirstName?: string | null;
  proposedLastName?: string | null;
}

// ── Forms & Data Capture ───────────────────────────────────

export interface AltarCallPayload {
  todaysDate: string; // ISO date string
  firstName: string;
  lastName: string;
  phone: string;
}

export interface BaptismPayload {
  firstName: string;
  lastName: string;
  phone: string;
}

export type TestimonyCategory =
  | 'Business'
  | 'Career/Job'
  | 'Deliverance'
  | 'Education'
  | 'Financial'
  | 'Health/Healing'
  | 'Marriage/Family'
  | 'Salvation'
  | 'Unusual Favour'
  | 'Other';

export interface TestimonyPayload {
  firstName: string;
  lastName: string;
  phone: string;
  todaysDate: string; // ISO date string
  dateOfTestimony: string; // ISO date string
  category: TestimonyCategory;
  details: string;
  shareAnonymously: boolean;
  happyToShareSunday: boolean;
  /**
   * Retired 2026-10-07. The form no longer asks for an attestation — the
   * privacy notice every form already requires covers consent, and the old
   * sentence asserted two different things at once (that the testimony is
   * true, and that Kharis may make contact). Submissions captured before
   * that still carry it, so this stays readable and stays optional.
   */
  acknowledged?: boolean;
}

export interface BabyNamingPayload {
  babyFullName: string;
  dateOfBirth: string; // ISO date string
  gender?: 'Male' | 'Female';
  fathersName: string;
  mothersName: string;
  parentContactPhone: string;
  parentContactEmail?: string;
  /** Optional, and often not a member — see the godparents section. */
  godparentOneName?: string;
  godparentOneMemberId?: string;
  godparentTwoName?: string;
  godparentTwoMemberId?: string;
  /** Month names, lower case, from the ceremony month list. */
  preferredMonthFirstChoice?: string;
  preferredMonthSecondChoice?: string;
  preferredCeremonyDate?: string; // ISO date string
  additionalNotes?: string;
}

export interface BabyDedicationPayload {
  babyFullName: string;
  dateOfBirth: string; // ISO date string
  gender?: 'Male' | 'Female';
  fathersName: string;
  mothersName: string;
  /**
   * Retired 2026-10-07. Derived from the parent member references instead —
   * see the note on the dedication form's parents section. Dedications
   * captured before that still carry it.
   */
  parentsAreMembers?: boolean;
  parentContactPhone: string;
  parentContactEmail?: string;
  /** Optional, and often not a member — see the godparents section. */
  godparentOneName?: string;
  godparentOneMemberId?: string;
  godparentTwoName?: string;
  godparentTwoMemberId?: string;
  /** Month names, lower case, from the ceremony month list. */
  preferredMonthFirstChoice?: string;
  preferredMonthSecondChoice?: string;
  preferredDedicationDate?: string; // ISO date string
  additionalNotes?: string;
}

export type SignatureDocumentType =
  | 'Letter from Solicitor'
  | 'Letter from School or University'
  | 'Marriage'
  | 'Other';

export interface SignatureRequestPayload {
  firstName: string;
  lastName: string;
  phone: string;
  documentType: SignatureDocumentType;
  /** Asked because `members` carries no join date — see the form definition. */
  timeInKharis: string;
  reason: string;
}

export interface MarriagePackPayload {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  /** Set when the intended spouse was picked from the directory. */
  spouseMemberId?: string;
  /** Set instead when they were only named. Exactly one of the two. */
  spouseName?: string;
  spousePhone: string;
  spouseEmail?: string;
}

export interface KGroupHostPayload {
  firstName: string;
  lastName: string;
  phone: string;
  email?: string;
  /** The venue, not a copy of the profile — this is where a group would meet. */
  address: string;
  city: string;
  postalCode: string;
  capacity: string;
  notes?: string;
}

export type FormSubmissionPayload =
  | AltarCallPayload
  | BaptismPayload
  | TestimonyPayload
  | BabyNamingPayload
  | BabyDedicationPayload
  | SignatureRequestPayload
  | MarriagePackPayload
  | KGroupHostPayload;

export interface FormSubmission extends BaseEntity {
  formType: FormType;
  branchId: string;
  /** Joined from branches.branchName on listSubmissions + getSubmission (Phase 4). */
  branchName?: string;
  submittedBy: string;
  subjectMemberId: string | null;
  payload: FormSubmissionPayload;
  status: FormSubmissionStatus;
  linkedEntityType: string | null;
  linkedEntityId: string | null;
  notes: string | null;
  /** GDPR consent envelope persisted on every submission since 2026-06-v1 (Phase 2). */
  consentGivenAt?: string | null;
  consentBy?: string | null;
  consentPolicyVersion?: string | null;
  /** True when the submission named a guardian member and no guardian link was
   *  written — either the subject already existed (a guardian link may only be
   *  self-asserted over a record the same submission created; see
   *  apps/api/src/me/service.ts:1004-1017) or the named member did not resolve
   *  in the branch. The claim is kept in the payload; the link needs an admin
   *  to confirm it. Optional — only the first-time-visitor form ever sets it. */
  guardianLinkPending?: boolean;
}

// ── Member Health Record ───────────────────────────────────
// Sensitive, 1:1 with a member. Consent flags are nullable: null = not yet
// recorded, distinct from an explicit true/false answer.

export interface MemberHealthRecord extends BaseEntity {
  memberId: string;
  branchId: string;
  medicalConditions: string | null;
  allergies: string | null;
  medications: string | null;
  dietaryNeeds: string | null;
  additionalNotes: string | null;
  photoMediaConsent: boolean | null;
  medicalTreatmentConsent: boolean | null;
  dataProcessingConsent: boolean | null;
  consentRecordedBy: string | null;
  consentDate: string | null; // ISO date string
  isActive: boolean;
}

// ── Service & Service Attendance ───────────────────────────
// Service-level attendance (Sunday / Midweek / Special), distinct from
// fellowship-meeting attendance. serviceDate is a timestamp so two services on
// the same day (e.g. 9am + 11am) are distinguishable.

export interface Service extends BaseEntity {
  branchId: string;
  serviceDate: Date;
  serviceType: ServiceType;
  serviceTitle: string | null;
  topic: string | null;
  preacherId: string | null;
  expectedAttendance: number | null;
  createdBy: string;
  isActive: boolean;
}

// Present-only model: a row exists only for attendees. No 'Absent' status.
// Composite PK (serviceId, memberId), no surrogate id, no createdAt — so it
// does not extend BaseEntity.
export interface ServiceAttendance {
  serviceId: string;
  memberId: string;
  attendanceStatus: ServiceAttendanceStatus;
  arrivalTime: Date | null;
  isFirstTimeVisitor: boolean;
  recordedBy: string;
  recordedAt: Date;
  updatedAt: Date;
}
