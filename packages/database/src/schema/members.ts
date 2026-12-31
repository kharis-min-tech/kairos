import { pgTable, uuid, varchar, text, date, boolean, integer, timestamp, index, uniqueIndex, type AnyPgColumn } from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import { branches } from './branches';
import { memberRoles } from './member-roles';
import { fellowshipMembers } from './fellowship-members';
import { branchLeadership } from './branch-leadership';

export const members = pgTable('members', {
  id: uuid('id').defaultRandom().primaryKey(),
  firstName: varchar('first_name', { length: 100 }).notNull(),
  lastName: varchar('last_name', { length: 100 }).notNull(),
  middleName: varchar('middle_name', { length: 100 }),
  dateOfBirth: date('date_of_birth'),
  gender: varchar('gender', { length: 10 }),
  email: varchar('email', { length: 100 }).notNull().unique(),
  phone: varchar('phone', { length: 20 }),
  address: text('address'),
  city: varchar('city', { length: 100 }),
  postalCode: varchar('postal_code', { length: 20 }),
  homeBranchId: uuid('home_branch_id').notNull().references(() => branches.id, { onDelete: 'restrict' }),
  secondaryBranchId: uuid('secondary_branch_id').references(() => branches.id, { onDelete: 'set null' }),
  isAtSecondaryBranch: boolean('is_at_secondary_branch').default(false).notNull(),
  secondaryAddress: text('secondary_address'),
  secondaryCity: varchar('secondary_city', { length: 100 }),
  secondaryPostalCode: varchar('secondary_postal_code', { length: 20 }),
  membershipDate: date('membership_date').notNull().defaultNow(),
  isActive: boolean('is_active').default(true).notNull(),
  photoUrl: text('photo_url'),
  emergencyContactName: varchar('emergency_contact_name', { length: 150 }),
  emergencyContactPhone: varchar('emergency_contact_phone', { length: 20 }),
  emergencyContactRelationship: varchar('emergency_contact_relationship', { length: 50 }),
  // Auth columns (not in db_release — added for local auth)
  passwordHash: varchar('password_hash', { length: 255 }).notNull(),
  emailVerified: boolean('email_verified').default(false).notNull(),
  approvalStatus: varchar('approval_status', { length: 20 }).default('pending').notNull(),
  systemRole: varchar('system_role', { length: 20 }).default('member').notNull(),
  // RBAC Phase 4: honorific is a display-only title preserved across the
  // pastor/elder/leader → member collapse. Populated by the migration for
  // members who held those system roles before the cutover. New signups
  // leave it null; admins can edit it via the member-profile UI.
  honorific: varchar('honorific', { length: 50 }),
  memberType: varchar('member_type', { length: 20 }).default('attendee').notNull(),
  // Asked once on the Kingdom Service application. Kept on the member rather
  // than inside that one join request so it stays queryable — "who here is a
  // nurse / an electrician" is a question the church asks of the whole
  // directory, not of one department's applicants.
  profession: varchar('profession', { length: 150 }),
  // Task #33 P1: the member completed the 4-week membership class.
  //
  // `membershipClassCompleted` is the SIGNAL and `membershipClassCompletedAt`
  // is only the DATE. They were one column until the onboarding backfill
  // (14/12/2026) needed to record "this person is a Member, nobody remembers
  // when" — a branch loading years of history into Kairos often knows the
  // fact and not the date, and a NULL timestamp used to mean "not a Member",
  // so the honest record was unrepresentable. Inventing a date was the
  // alternative and was rejected: the register would then hold a day the
  // class was not completed on.
  //
  // Read the flag, never the timestamp, when the question is "is this a
  // confirmed Member?" — `isRealMember()` in apps/api/src/lib/member-predicates.ts
  // is the single point of truth and already does. A CHECK in migration 0073
  // enforces that a non-null date implies the flag, so the pair cannot drift
  // in the direction that would undercount Members.
  //
  // `memberType` stays in lockstep with the flag (provenance tag, separate).
  // See docs/domain-model.md §0 for why this is the real Membership signal.
  membershipClassCompleted: boolean('membership_class_completed').default(false).notNull(),
  membershipClassCompletedAt: timestamp('membership_class_completed_at'),
  // Guardianship moved to the `member_guardians` join table in 0056 — a
  // single self-FK could only ever hold one guardian. See that file.
  // Task #4 Phase B: Safeguarding Lead review state for dormant minors.
  // NULL = never reviewed. The /members/safeguarding page re-surfaces a
  // minor when reviewed_at is older than 90 days.
  safeguardingReviewedAt: timestamp('safeguarding_reviewed_at'),
  safeguardingReviewedBy: uuid('safeguarding_reviewed_by').references((): AnyPgColumn => members.id, { onDelete: 'set null' }),
  safeguardingArchiveDecision: varchar('safeguarding_archive_decision', { length: 20 }),
  passwordResetToken: varchar('password_reset_token', { length: 255 }),
  passwordResetExpiry: timestamp('password_reset_expiry'),
  // Signup email verification: hashed token + expiry. Plaintext token is
  // emailed to the user; verifyEmail() hash-compares. NULL after success so a
  // second submission of the same link fails cleanly.
  emailVerificationToken: varchar('email_verification_token', { length: 255 }),
  emailVerificationExpiry: timestamp('email_verification_expiry'),
  lastLoginAt: timestamp('last_login_at'),
  mustChangePassword: boolean('must_change_password').default(false).notNull(),
  /**
   * Bumped to end every session this member already has.
   *
   * Refresh tokens carry the value they were minted under. `refreshAccessToken`
   * compares the two and refuses a token from an earlier generation, so a
   * password change or an administrator's second-factor reset actually evicts
   * whoever is already signed in, rather than only stopping the next sign-in.
   *
   * Access tokens are NOT checked against this, deliberately: that check would
   * be a database read on every authenticated request and would give up the
   * reason the tokens are stateless. So revocation bites within one access
   * token's lifetime (15 minutes) rather than instantly, and immediately for
   * anything that needs a refresh.
   */
  tokenVersion: integer('token_version').default(0).notNull(),
  // Phase 1.5 Better-Auth: TRUE while an OAuth-signup member still needs
  // to fill phone, home branch, and T&C consent through the onboarding
  // profile screen. The dashboard guard redirects to /profile?onboarding=1
  // until the flag is cleared by POST /api/auth/complete-oauth-profile.
  // Password signups always land as FALSE; SSO signups start TRUE.
  mustCompleteProfile: boolean('must_complete_profile').default(false).notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_members_home_branch_id').on(table.homeBranchId),
  index('idx_members_secondary_branch_id').on(table.secondaryBranchId),
  index('idx_members_is_active').on(table.isActive),
  index('idx_members_name').on(table.lastName, table.firstName),
  uniqueIndex('idx_members_phone_active')
    .on(table.phone)
    .where(sql`phone IS NOT NULL AND is_active = TRUE`),
  // Email addresses are case-insensitive in practice, and the column's own
  // UNIQUE is not: it would happily hold `Daniel@kharis.org` alongside
  // `daniel@kharis.org` as two members, which is how a social sign-in used to
  // mint a second account for somebody who already had one. Migration 0079
  // lowercases what was stored and adds this. Declared here, not only in the
  // migration, so a later `drizzle-kit generate` does not propose dropping it.
  uniqueIndex('idx_members_email_lower').on(sql`lower(email)`),
  sql`CHECK (gender IN ('Male', 'Female'))`,
  sql`CHECK (approval_status IN ('pending', 'approved', 'rejected'))`,
  sql`CHECK (system_role IN ('admin', 'member'))`,
  sql`CHECK (member_type IN ('member', 'attendee', 'visitor', 'child'))`,
  sql`CHECK (safeguarding_archive_decision IS NULL OR safeguarding_archive_decision IN ('active', 'archived'))`,
]);

export const membersRelations = relations(members, ({ one, many }) => ({
  homeBranch: one(branches, { fields: [members.homeBranchId], references: [branches.id], relationName: 'homeBranch' }),
  secondaryBranch: one(branches, { fields: [members.secondaryBranchId], references: [branches.id], relationName: 'secondaryBranch' }),
  memberRoles: many(memberRoles),
  fellowshipMemberships: many(fellowshipMembers),
  leadershipPositions: many(branchLeadership),
}));
