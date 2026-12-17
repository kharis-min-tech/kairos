/**
 * Mailer secrets are bound once per Worker cold start (via `bindMailerEnv`)
 * or fall back to `process.env` for the Node dev server. The `bindMailerEnv`
 * pattern mirrors `bindDbEnv` in `apps/api/src/db.ts` — module-load must not
 * read env on Workers, because secrets only arrive per-request.
 */
export interface MailerSecrets {
    awsAccessKeyId: string;
    awsSecretAccessKey: string;
    awsRegion: string;
    emailFrom: string;
    frontendUrl: string;
}
export declare function bindMailerEnv(secrets: Partial<MailerSecrets>): void;
/**
 * Send a pre-rendered notification email. The notification system in
 * `apps/api/src/notifications/` resolves recipients + applies preferences
 * upstream — this is the dumb send pipe.
 */
export declare function sendNotificationEmail(to: string, subject: string, html: string): Promise<void>;
export declare function sendEmailChangeConfirmEmail(to: string, memberName: string, confirmLink: string): Promise<void>;
export declare function sendEmailChangedAlertEmail(to: string, memberName: string, newEmail: string, undoLink: string): Promise<void>;
export declare function sendPasswordResetEmail(to: string, resetLink: string, memberName: string): Promise<void>;
export declare function sendAccountApprovedEmail(to: string, memberName: string): Promise<void>;
export declare function sendAccountRejectedEmail(to: string, memberName: string): Promise<void>;
export declare function sendJoinRequestReceivedEmail(to: string, memberName: string, fellowshipName: string): Promise<void>;
export declare function sendJoinRequestApprovedEmail(to: string, memberName: string, fellowshipName: string): Promise<void>;
export declare function sendJoinRequestRejectedEmail(to: string, memberName: string, fellowshipName: string): Promise<void>;
export declare function sendMentorAssignedEmail(to: string, mentorName: string, studentName: string): Promise<void>;
export declare function sendInterviewScheduledEmail(to: string, memberName: string, departmentName: string, details: {
    scheduledAt: Date;
    format: 'in_person' | 'virtual';
    location?: string | null;
}): Promise<void>;
export declare function sendOfferExtendedEmail(to: string, memberName: string, departmentName: string, details: {
    expiresAt: Date | null;
    probationDays: number;
    message?: string | null;
}): Promise<void>;
export declare function sendProbationStartedEmail(to: string, memberName: string, departmentName: string, details: {
    probationDays: number;
}): Promise<void>;
export declare function sendProbationPassedEmail(to: string, memberName: string, departmentName: string): Promise<void>;
//# sourceMappingURL=mailer.d.ts.map