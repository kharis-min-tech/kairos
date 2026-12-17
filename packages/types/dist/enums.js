// ── Enums ──────────────────────────────────────────────────
// Mirrors database CHECK constraints as TypeScript const enums
export const BranchType = {
    Main: 'Main',
    Satellite: 'Satellite',
    Cell: 'Cell',
    Campus: 'Campus',
    Online: 'Online',
};
export const Gender = {
    Male: 'Male',
    Female: 'Female',
};
export const LeadershipRole = {
    MainPastor: 'Main Pastor',
    Elder: 'Elder',
};
export const AttendanceStatus = {
    Present: 'Present',
    Absent: 'Absent',
    Excused: 'Excused',
    Late: 'Late',
};
export const FellowshipType = {
    KGroups: 'K-Groups',
    KharisExpress: 'Kharis Express',
    NewBreeds: 'New Breeds',
    KharisOnCampus: 'Kharis on Campus',
    KharisOnCampusColleges: 'Kharis on Campus Colleges',
};
export const MemberApprovalStatus = {
    Pending: 'pending',
    Approved: 'approved',
    Rejected: 'rejected',
};
// ── Auth / System Roles ────────────────────────────────────
// RBAC Phase 4c: SystemRole collapsed to the break-glass binary. Former
// 'pastor' / 'leader' / 'elder' values are now honorific titles (see
// members.honorific column) plus whatever grants the member explicitly
// holds in member_roles.
export const SystemRole = {
    Admin: 'admin',
    Member: 'member',
};
// ── Outreach / Evangelism ──────────────────────────────────
export const SoulStatus = {
    New: 'New',
    FollowingUp: 'Following Up',
    Interested: 'Interested',
    NotInterested: 'Not Interested',
    Converted: 'Converted',
    LostContact: 'Lost Contact',
};
export const ContactMethod = {
    PhoneCall: 'Phone Call',
    TextMessage: 'Text Message',
    Email: 'Email',
    WhatsApp: 'WhatsApp',
    InPersonVisit: 'In-Person Visit',
    Other: 'Other',
};
export const ContactStatus = {
    Successful: 'Successful',
    NoAnswer: 'No Answer',
    WrongNumber: 'Wrong Number',
    CallBackLater: 'Call Back Later',
    NotInterested: 'Not Interested',
    Interested: 'Interested',
};
// ── New Believers ────────────────────────────────────────
export const NewBelieverStage = {
    Enrolled: 'enrolled',
    Session1: 'session-1',
    Session2: 'session-2',
    Session3: 'session-3',
    Session4: 'session-4',
    Completed: 'completed',
    Integrated: 'integrated',
};
export const NEW_BELIEVER_STAGES = Object.values(NewBelieverStage);
// ── Departments ────────────────────────────────────────────
export const DepartmentJoinRequestStatus = {
    Applied: 'applied',
    InterviewScheduled: 'interview_scheduled',
    Interviewed: 'interviewed',
    Offered: 'offered',
    Probation: 'probation',
    Active: 'active',
    Rejected: 'rejected',
    Withdrawn: 'withdrawn',
    ProbationFailed: 'probation_failed',
};
export const DepartmentInterviewFormat = {
    InPerson: 'in_person',
    Virtual: 'virtual',
};
export const DepartmentInterviewOutcome = {
    Pass: 'pass',
    Fail: 'fail',
    Pending: 'pending',
};
export const DepartmentOfferResponse = {
    Accepted: 'accepted',
    Declined: 'declined',
};
export const DepartmentProbationOutcome = {
    Passed: 'passed',
    Failed: 'failed',
    Pending: 'pending',
};
export const UniformGenderTarget = {
    Male: 'Male',
    Female: 'Female',
    Unisex: 'Unisex',
};
// ── Rota ───────────────────────────────────────────────────
export const RotaRecurrence = {
    Weekly: 'Weekly',
};
export const RotaInstanceStatus = {
    Draft: 'Draft',
    Published: 'Published',
    Completed: 'Completed',
    Cancelled: 'Cancelled',
};
export const RotaAssignmentStatus = {
    Assigned: 'Assigned',
    Confirmed: 'Confirmed',
    Declined: 'Declined',
    Swapped: 'Swapped',
    Open: 'Open',
};
export const RotaSwapRequestStatus = {
    Pending: 'pending',
    Approved: 'approved',
    Rejected: 'rejected',
    Cancelled: 'cancelled',
};
// ── Members ────────────────────────────────────────────────
export const MemberType = {
    // 4-week membership class completed. The real Member signal lives in
    // members.membershipClassCompletedAt — `Member` here is the matching
    // provenance/display tag, kept in sync server-side.
    Member: 'member',
    // Attached to the church without (yet) completing the class. Self-signups
    // and soul-capture rows both land here. Replaces the old 'prospect' tag,
    // which read as sales-funnel language for what is actually a faithful
    // regular / department server / inquirer.
    Attendee: 'attendee',
    Visitor: 'visitor',
    Child: 'child',
};
// ── Forms & Data Capture ───────────────────────────────────
export const FormType = {
    AltarCall: 'altar_call',
    Baptism: 'baptism',
    Testimony: 'testimony',
    BabyNaming: 'baby_naming',
    BabyDedication: 'baby_dedication',
    FirstTimeVisitor: 'first_time_visitor',
};
export const FormSubmissionStatus = {
    New: 'new',
    Reviewed: 'reviewed',
    Converted: 'converted',
    Dismissed: 'dismissed',
};
// ── Service Attendance ─────────────────────────────────────
export const ServiceType = {
    Sunday: 'Sunday',
    Midweek: 'Midweek',
    Special: 'Special',
};
// Present-only model: a row exists only for attendees, so there is no 'Absent'.
export const ServiceAttendanceStatus = {
    Present: 'Present',
    Late: 'Late',
    Virtual: 'Virtual',
};
//# sourceMappingURL=enums.js.map