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

export const NotificationCategory = {
  Security: 'security',
  Workflow: 'workflow',
  Lifecycle: 'lifecycle',
  Forms: 'forms',
  Rota: 'rota',
  Uniform: 'uniform',
  DeptRecruitment: 'dept_recruitment',
  /**
   * Welfare and safeguarding concerns raised on a follow-up.
   *
   * Its own category rather than a corner of `lifecycle`, for two reasons that
   * both have to hold: a concern must arrive immediately, and the recipient
   * must not be able to switch it off. `lifecycle` defaults to the daily
   * digest and is user-disableable, so a safeguarding concern routed there
   * could sit unseen until morning or never arrive at all. `security` has the
   * right delivery but the wrong label: the preferences page describes it as
   * sign-in and password alerts, and a child-protection alert does not belong
   * under that sentence.
   *
   * Named for the branch inbox it points at, `/concerns`, which holds both
   * kinds. Welfare and safeguarding share a category because they share an
   * inbox and a duty; the two event types below keep them distinguishable.
   */
  Concerns: 'concerns',
} as const;
export type NotificationCategory = (typeof NotificationCategory)[keyof typeof NotificationCategory];

export const NOTIFICATION_CATEGORIES: readonly NotificationCategory[] = [
  NotificationCategory.Security,
  NotificationCategory.Workflow,
  NotificationCategory.Lifecycle,
  NotificationCategory.Forms,
  NotificationCategory.Rota,
  NotificationCategory.Uniform,
  NotificationCategory.DeptRecruitment,
  NotificationCategory.Concerns,
];

/**
 * Categories a member may not switch off or defer to the daily digest.
 *
 * Two kinds of message sit here. `security` is about the reader's own account,
 * where an attacker silencing the alert is the whole point of silencing it.
 * `concerns` is about somebody else's safety, where the reader holds a duty
 * rather than a preference: a Safeguarding Lead who has muted safeguarding is
 * not a Safeguarding Lead.
 *
 * This is the one list. `loadPreferences`, `listEffectivePreferences`,
 * `upsertPreference` and the settings page all read it, because the previous
 * shape hard-coded `=== Security` in four places and adding a second locked
 * category meant finding all four.
 */
export const NOTIFICATION_ALWAYS_ON_CATEGORIES: readonly NotificationCategory[] = [
  NotificationCategory.Security,
  NotificationCategory.Concerns,
];

export function isAlwaysOnCategory(category: NotificationCategory): boolean {
  return NOTIFICATION_ALWAYS_ON_CATEGORIES.includes(category);
}

export const NotificationCadence = {
  Immediate: 'immediate',
  DigestDaily: 'digest_daily',
} as const;
export type NotificationCadence = (typeof NotificationCadence)[keyof typeof NotificationCadence];

/**
 * Default cadence per category. Applied when no row exists in
 * notification_preferences for (member, category). Security/rota/uniform/
 * dept_recruitment are immediate; the rest digest daily to limit inbox noise.
 */
export const NOTIFICATION_DEFAULT_CADENCE: Record<NotificationCategory, NotificationCadence> = {
  security: 'immediate',
  workflow: 'digest_daily',
  lifecycle: 'digest_daily',
  forms: 'digest_daily',
  rota: 'immediate',
  uniform: 'immediate',
  dept_recruitment: 'immediate',
  concerns: 'immediate',
};

/**
 * User-facing labels for the preferences page.
 */
export const NOTIFICATION_CATEGORY_LABEL: Record<NotificationCategory, string> = {
  security: 'Security',
  workflow: 'Workflow',
  lifecycle: 'Lifecycle',
  forms: 'Forms',
  rota: 'Rota',
  uniform: 'Uniform',
  dept_recruitment: 'Department recruitment',
  concerns: 'Welfare and safeguarding',
};

export const NOTIFICATION_CATEGORY_DESCRIPTION: Record<NotificationCategory, string> = {
  security: 'Sign-in alerts, password changes, email changes, role grants. Always on.',
  workflow: 'Join requests, soul assignments, new-believer stage moves, recruitment progress.',
  lifecycle: 'Members confirmed, visitors promoted, children aged out, members archived.',
  forms: 'Form submissions awaiting your review, status changes on records you own.',
  rota: 'Rota confirmations, swap requests, day-before reminders.',
  uniform: 'Uniform set or updated for a department you lead.',
  dept_recruitment: 'Interview scheduled, offer extended, probation milestones.',
  concerns: 'A welfare or safeguarding concern was raised at your branch. Always on.',
};

/**
 * Event-type strings used by the dispatcher. The category prefix is the
 * authoritative routing signal — the suffix identifies the specific event.
 *
 * Phase 1 wires the `security.*` triggers only. Other categories arrive in
 * later phases.
 */
export const NotificationEventType = {
  // ── Security ──
  SecurityPasswordResetRequested: 'security.password_reset_requested',
  SecurityPasswordChanged: 'security.password_changed',
  SecurityRoleGranted: 'security.role_granted',
  SecurityRoleRevoked: 'security.role_revoked',
  SecuritySigninNewDevice: 'security.signin_new_device',
  SecurityOAuthProviderLinked: 'security.oauth_provider_linked',
  SecurityEmailChangeRequested: 'security.email_change_requested',
  SecurityEmailChangeConfirmed: 'security.email_change_confirmed',
  SecurityEmailChangedAlert: 'security.email_changed_alert',
  SecurityProfileUpdatedByAdmin: 'security.profile_updated_by_admin',
  SecurityMfaReset: 'security.mfa_reset',
  // ── Workflow ──
  WorkflowFellowshipJoinRequestReceived: 'workflow.fellowship_join_request_received',
  WorkflowFellowshipJoinRequestDecided: 'workflow.fellowship_join_request_decided',
  WorkflowDepartmentJoinRequestReceived: 'workflow.department_join_request_received',
  WorkflowDepartmentJoinRequestDecided: 'workflow.department_join_request_decided',
  WorkflowSoulAssigned: 'workflow.soul_assigned',
  WorkflowSoulStatusChanged: 'workflow.soul_status_changed',
  WorkflowNewBelieverStageMoved: 'workflow.new_believer_stage_moved',
  WorkflowNewBelieverRemoved: 'workflow.new_believer_removed',
  WorkflowMembershipInterestExpressed: 'workflow.membership_interest_expressed',
  WorkflowMembershipCohortAdmitted: 'workflow.membership_cohort_admitted',
  WorkflowMembershipCohortGraduated: 'workflow.membership_cohort_graduated',
  WorkflowMembershipInterestEnded: 'workflow.membership_interest_ended',
  /**
   * Somebody you were following up has moved on: they joined a group, or they
   * left the one the assignment was made in. Workflow rather than Lifecycle
   * because it is a change to the recipient's own list of work, which is what
   * the workflow category is: the digest default is right, and the recipient
   * may switch it off, because an ended assignment is not urgent.
   */
  WorkflowFollowupAssignmentEnded: 'workflow.followup_assignment_ended',
  // ── Lifecycle ──
  LifecycleVisitorPromoted: 'lifecycle.visitor_promoted',
  LifecycleChildAgedOut: 'lifecycle.child_aged_out',
  LifecycleMemberConfirmed: 'lifecycle.member_confirmed',
  // ── Forms ──
  FormsSubmissionReceived: 'forms.submission_received',
  // ── Rota ──
  RotaAssignmentConfirmed: 'rota.assignment_confirmed',
  RotaSwapRequested: 'rota.swap_requested',
  // ── Uniform ──
  UniformScheduleSet: 'uniform.schedule_set',
  // ── Concerns ──
  ConcernsWelfareRaised: 'concerns.welfare_raised',
  ConcernsSafeguardingRaised: 'concerns.safeguarding_raised',
} as const;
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
