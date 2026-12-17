/**
 * Audit log taxonomy — actions + outcomes captured in the audit_log table.
 *
 * Phase 2 wires sign-in success/failure, password change, role grant/revoke.
 * Phase 3 adds the email-change actions.
 */
export declare const AuditAction: {
    readonly SigninSuccess: "signin_success";
    readonly SigninFailure: "signin_failure";
    readonly PasswordChange: "password_change";
    readonly EmailChangeRequested: "email_change_requested";
    readonly EmailChangeConfirmed: "email_change_confirmed";
    readonly EmailChangeReverted: "email_change_reverted";
    readonly RoleGranted: "role_granted";
    readonly RoleRevoked: "role_revoked";
};
export type AuditAction = (typeof AuditAction)[keyof typeof AuditAction];
export declare const AUDIT_ACTIONS: readonly AuditAction[];
export declare const AuditOutcome: {
    readonly Success: "success";
    readonly Failure: "failure";
};
export type AuditOutcome = (typeof AuditOutcome)[keyof typeof AuditOutcome];
/**
 * Human-readable labels for /profile/settings/security.
 */
export declare const AUDIT_ACTION_LABEL: Record<AuditAction, string>;
export interface AuditLogRow {
    id: string;
    action: AuditAction;
    outcome: AuditOutcome;
    ip: string | null;
    userAgent: string | null;
    country: string | null;
    metadata: Record<string, unknown> | null;
    createdAt: string;
}
export interface ListMyAuditLogResponse {
    entries: AuditLogRow[];
}
//# sourceMappingURL=audit.d.ts.map