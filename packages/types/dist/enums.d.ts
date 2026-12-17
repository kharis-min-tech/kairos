export declare const BranchType: {
    readonly Main: "Main";
    readonly Satellite: "Satellite";
    readonly Cell: "Cell";
    readonly Campus: "Campus";
    readonly Online: "Online";
};
export type BranchType = (typeof BranchType)[keyof typeof BranchType];
export declare const Gender: {
    readonly Male: "Male";
    readonly Female: "Female";
};
export type Gender = (typeof Gender)[keyof typeof Gender];
export declare const LeadershipRole: {
    readonly MainPastor: "Main Pastor";
    readonly Elder: "Elder";
};
export type LeadershipRole = (typeof LeadershipRole)[keyof typeof LeadershipRole];
export declare const AttendanceStatus: {
    readonly Present: "Present";
    readonly Absent: "Absent";
    readonly Excused: "Excused";
    readonly Late: "Late";
};
export type AttendanceStatus = (typeof AttendanceStatus)[keyof typeof AttendanceStatus];
export declare const FellowshipType: {
    readonly KGroups: "K-Groups";
    readonly KharisExpress: "Kharis Express";
    readonly NewBreeds: "New Breeds";
    readonly KharisOnCampus: "Kharis on Campus";
    readonly KharisOnCampusColleges: "Kharis on Campus Colleges";
};
export type FellowshipType = (typeof FellowshipType)[keyof typeof FellowshipType];
export declare const MemberApprovalStatus: {
    readonly Pending: "pending";
    readonly Approved: "approved";
    readonly Rejected: "rejected";
};
export type MemberApprovalStatus = (typeof MemberApprovalStatus)[keyof typeof MemberApprovalStatus];
export declare const SystemRole: {
    readonly Admin: "admin";
    readonly Member: "member";
};
export type SystemRole = (typeof SystemRole)[keyof typeof SystemRole];
export declare const SoulStatus: {
    readonly New: "New";
    readonly FollowingUp: "Following Up";
    readonly Interested: "Interested";
    readonly NotInterested: "Not Interested";
    readonly Converted: "Converted";
    readonly LostContact: "Lost Contact";
};
export type SoulStatus = (typeof SoulStatus)[keyof typeof SoulStatus];
export declare const ContactMethod: {
    readonly PhoneCall: "Phone Call";
    readonly TextMessage: "Text Message";
    readonly Email: "Email";
    readonly WhatsApp: "WhatsApp";
    readonly InPersonVisit: "In-Person Visit";
    readonly Other: "Other";
};
export type ContactMethod = (typeof ContactMethod)[keyof typeof ContactMethod];
export declare const ContactStatus: {
    readonly Successful: "Successful";
    readonly NoAnswer: "No Answer";
    readonly WrongNumber: "Wrong Number";
    readonly CallBackLater: "Call Back Later";
    readonly NotInterested: "Not Interested";
    readonly Interested: "Interested";
};
export type ContactStatus = (typeof ContactStatus)[keyof typeof ContactStatus];
export declare const NewBelieverStage: {
    readonly Enrolled: "enrolled";
    readonly Session1: "session-1";
    readonly Session2: "session-2";
    readonly Session3: "session-3";
    readonly Session4: "session-4";
    readonly Completed: "completed";
    readonly Integrated: "integrated";
};
export type NewBelieverStageValue = (typeof NewBelieverStage)[keyof typeof NewBelieverStage];
export declare const NEW_BELIEVER_STAGES: NewBelieverStageValue[];
export declare const DepartmentJoinRequestStatus: {
    readonly Applied: "applied";
    readonly InterviewScheduled: "interview_scheduled";
    readonly Interviewed: "interviewed";
    readonly Offered: "offered";
    readonly Probation: "probation";
    readonly Active: "active";
    readonly Rejected: "rejected";
    readonly Withdrawn: "withdrawn";
    readonly ProbationFailed: "probation_failed";
};
export type DepartmentJoinRequestStatus = (typeof DepartmentJoinRequestStatus)[keyof typeof DepartmentJoinRequestStatus];
export declare const DepartmentInterviewFormat: {
    readonly InPerson: "in_person";
    readonly Virtual: "virtual";
};
export type DepartmentInterviewFormat = (typeof DepartmentInterviewFormat)[keyof typeof DepartmentInterviewFormat];
export declare const DepartmentInterviewOutcome: {
    readonly Pass: "pass";
    readonly Fail: "fail";
    readonly Pending: "pending";
};
export type DepartmentInterviewOutcome = (typeof DepartmentInterviewOutcome)[keyof typeof DepartmentInterviewOutcome];
export declare const DepartmentOfferResponse: {
    readonly Accepted: "accepted";
    readonly Declined: "declined";
};
export type DepartmentOfferResponse = (typeof DepartmentOfferResponse)[keyof typeof DepartmentOfferResponse];
export declare const DepartmentProbationOutcome: {
    readonly Passed: "passed";
    readonly Failed: "failed";
    readonly Pending: "pending";
};
export type DepartmentProbationOutcome = (typeof DepartmentProbationOutcome)[keyof typeof DepartmentProbationOutcome];
export declare const UniformGenderTarget: {
    readonly Male: "Male";
    readonly Female: "Female";
    readonly Unisex: "Unisex";
};
export type UniformGenderTarget = (typeof UniformGenderTarget)[keyof typeof UniformGenderTarget];
export declare const RotaRecurrence: {
    readonly Weekly: "Weekly";
};
export type RotaRecurrence = (typeof RotaRecurrence)[keyof typeof RotaRecurrence];
export declare const RotaInstanceStatus: {
    readonly Draft: "Draft";
    readonly Published: "Published";
    readonly Completed: "Completed";
    readonly Cancelled: "Cancelled";
};
export type RotaInstanceStatus = (typeof RotaInstanceStatus)[keyof typeof RotaInstanceStatus];
export declare const RotaAssignmentStatus: {
    readonly Assigned: "Assigned";
    readonly Confirmed: "Confirmed";
    readonly Declined: "Declined";
    readonly Swapped: "Swapped";
    readonly Open: "Open";
};
export type RotaAssignmentStatus = (typeof RotaAssignmentStatus)[keyof typeof RotaAssignmentStatus];
export declare const RotaSwapRequestStatus: {
    readonly Pending: "pending";
    readonly Approved: "approved";
    readonly Rejected: "rejected";
    readonly Cancelled: "cancelled";
};
export type RotaSwapRequestStatus = (typeof RotaSwapRequestStatus)[keyof typeof RotaSwapRequestStatus];
export declare const MemberType: {
    readonly Member: "member";
    readonly Attendee: "attendee";
    readonly Visitor: "visitor";
    readonly Child: "child";
};
export type MemberType = (typeof MemberType)[keyof typeof MemberType];
export declare const FormType: {
    readonly AltarCall: "altar_call";
    readonly Baptism: "baptism";
    readonly Testimony: "testimony";
    readonly BabyNaming: "baby_naming";
    readonly BabyDedication: "baby_dedication";
    readonly FirstTimeVisitor: "first_time_visitor";
};
export type FormType = (typeof FormType)[keyof typeof FormType];
export declare const FormSubmissionStatus: {
    readonly New: "new";
    readonly Reviewed: "reviewed";
    readonly Converted: "converted";
    readonly Dismissed: "dismissed";
};
export type FormSubmissionStatus = (typeof FormSubmissionStatus)[keyof typeof FormSubmissionStatus];
export declare const ServiceType: {
    readonly Sunday: "Sunday";
    readonly Midweek: "Midweek";
    readonly Special: "Special";
};
export type ServiceType = (typeof ServiceType)[keyof typeof ServiceType];
export declare const ServiceAttendanceStatus: {
    readonly Present: "Present";
    readonly Late: "Late";
    readonly Virtual: "Virtual";
};
export type ServiceAttendanceStatus = (typeof ServiceAttendanceStatus)[keyof typeof ServiceAttendanceStatus];
//# sourceMappingURL=enums.d.ts.map