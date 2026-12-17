/**
 * Notification taxonomy — categories + per-category defaults + event types.
 *
 * Categories are the user-facing groupings on /settings/notifications.
 * Cadences control whether matching events fire immediately or are queued
 * for the daily digest cron.
 *
 * The `security` category is always treated as enabled regardless of any
 * stored preference — the API/UI prevents users from disabling it.
 */
export declare const NotificationCategory: {
    readonly Security: "security";
    readonly Workflow: "workflow";
    readonly Lifecycle: "lifecycle";
    readonly Forms: "forms";
    readonly Rota: "rota";
    readonly Uniform: "uniform";
    readonly DeptRecruitment: "dept_recruitment";
};
export type NotificationCategory = (typeof NotificationCategory)[keyof typeof NotificationCategory];
export declare const NOTIFICATION_CATEGORIES: readonly NotificationCategory[];
export declare const NotificationCadence: {
    readonly Immediate: "immediate";
    readonly DigestDaily: "digest_daily";
};
export type NotificationCadence = (typeof NotificationCadence)[keyof typeof NotificationCadence];
/**
 * Default cadence per category. Applied when no row exists in
 * notification_preferences for (member, category). Security/rota/uniform/
 * dept_recruitment are immediate; the rest digest daily to limit inbox noise.
 */
export declare const NOTIFICATION_DEFAULT_CADENCE: Record<NotificationCategory, NotificationCadence>;
/**
 * User-facing labels for the preferences page.
 */
export declare const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, string>;
export declare const NOTIFICATION_CATEGORY_DESCRIPTION: Record<NotificationCategory, string>;
/**
 * Event-type strings used by the dispatcher. The category prefix is the
 * authoritative routing signal — the suffix identifies the specific event.
 *
 * Phase 1 wires the `security.*` triggers only. Other categories arrive in
 * later phases.
 */
export declare const NotificationEventType: {
    readonly SecurityPasswordResetRequested: "security.password_reset_requested";
    readonly SecurityPasswordChanged: "security.password_changed";
    readonly SecurityRoleGranted: "security.role_granted";
    readonly SecurityRoleRevoked: "security.role_revoked";
    readonly SecuritySigninNewDevice: "security.signin_new_device";
    readonly SecurityEmailChangeRequested: "security.email_change_requested";
    readonly SecurityEmailChangeConfirmed: "security.email_change_confirmed";
    readonly SecurityEmailChangedAlert: "security.email_changed_alert";
    readonly SecurityProfileUpdatedByAdmin: "security.profile_updated_by_admin";
    readonly WorkflowFellowshipJoinRequestReceived: "workflow.fellowship_join_request_received";
    readonly WorkflowFellowshipJoinRequestDecided: "workflow.fellowship_join_request_decided";
    readonly WorkflowDepartmentJoinRequestReceived: "workflow.department_join_request_received";
    readonly WorkflowDepartmentJoinRequestDecided: "workflow.department_join_request_decided";
    readonly WorkflowSoulAssigned: "workflow.soul_assigned";
    readonly WorkflowSoulStatusChanged: "workflow.soul_status_changed";
    readonly WorkflowNewBelieverStageMoved: "workflow.new_believer_stage_moved";
    readonly WorkflowNewBelieverRemoved: "workflow.new_believer_removed";
    readonly LifecycleVisitorPromoted: "lifecycle.visitor_promoted";
    readonly LifecycleChildAgedOut: "lifecycle.child_aged_out";
    readonly LifecycleMemberConfirmed: "lifecycle.member_confirmed";
    readonly FormsSubmissionReceived: "forms.submission_received";
    readonly RotaAssignmentConfirmed: "rota.assignment_confirmed";
    readonly RotaSwapRequested: "rota.swap_requested";
    readonly UniformScheduleSet: "uniform.schedule_set";
};
export type NotificationEventType = (typeof NotificationEventType)[keyof typeof NotificationEventType];
export interface NotificationPreferencePayload {
    category: NotificationCategory;
    enabled: boolean;
    cadence: NotificationCadence;
}
export interface ListNotificationPreferencesResponse {
    preferences: NotificationPreferencePayload[];
}
export interface UpdateNotificationPreferenceRequest {
    category: NotificationCategory;
    enabled: boolean;
    cadence: NotificationCadence;
}
//# sourceMappingURL=notifications.d.ts.map