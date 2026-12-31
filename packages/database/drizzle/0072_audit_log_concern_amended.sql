-- 0072_audit_log_concern_amended.sql
--
-- One more action: `concern_amended`, a welfare or safeguarding flag changed
-- on an existing follow-up.
--
-- Sixth widening of this constraint. The warning in 0069 applies unchanged:
-- `recordAuditEvent` swallows insert errors by design, so an action added in
-- code without a matching widening here produces SILENCE. The edit succeeds
-- and nothing records it.
--
-- This one exists because of the decision of 12/12/2026 that follow-ups are
-- corrected and never deleted. The two delete routes were removed in the same
-- change, which closes the obvious way to destroy a safeguarding record and
-- opens a quieter one: unticking the box. The row still exists, but it leaves
-- the /concerns inbox and reads as a follow-up on which no concern was ever
-- raised. This row is what distinguishes those two states.
--
-- Ticking a concern is recorded as well as unticking it, because a concern
-- raised on an edit is not visible in the created_at of the row it sits on.
--
-- The metadata carries which flag moved and in which direction. It never
-- carries the notes, the concern itself or the subject's name: an audit log
-- full of special-category data is a second copy of it under a different
-- retention period.

ALTER TABLE audit_log DROP CONSTRAINT IF EXISTS audit_log_action_check;
ALTER TABLE audit_log ADD CONSTRAINT audit_log_action_check
  CHECK (action IN (
    'signin_success','signin_failure','password_change',
    'email_change_requested','email_change_confirmed','email_change_reverted',
    'role_granted','role_revoked',
    'oauth_authorized','oauth_denied','oauth_grant_revoked',
    'oauth_token_issued','oauth_token_reuse','oauth_token_failure',
    'oauth_client_created','oauth_client_updated',
    'oauth_client_secret_rotated','oauth_client_deleted',
    'guardian_linked','guardian_unlinked',
    'member_updated','member_exported','submissions_exported',
    'donor_register_exported','member_erased',
    'mfa_reset','concern_amended'
  ));
