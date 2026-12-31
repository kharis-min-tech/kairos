import { pgTable, uuid, varchar, text, timestamp, boolean, index } from 'drizzle-orm/pg-core';
import { relations, sql } from 'drizzle-orm';
import { fellowships } from './fellowships';
import { branchDepartments } from './branch-departments';
import { branches } from './branches';
import { members } from './members';

/**
 * Who is following up whom.
 *
 * ## Why this table exists
 *
 * Being assigned a person is what confers the right to follow them up. Not a
 * capability, not group membership, not a role (ruled 09/12/2026).
 *
 * Before this table the two follow-up guards admitted the group's lead and
 * deputy and nobody else, so in a 50-person ushers department two people
 * carried 50. The lead could not hand eight of them to an usher, because
 * `member_followups.assigned_to_id` grants nothing: it sits on the follow-up
 * RECORD rather than on the person, and across 26 call sites every one writes,
 * patches or displays it while nothing reads it to decide authority. Assigning
 * somebody today is a label.
 *
 * ## Why a join table rather than a column on `members`
 *
 * A person can be assigned to a few people at once, so one column could not
 * hold it. The partial unique index below allows several ACTIVE assignments
 * per subject while forbidding the same pair twice, which is the duplicate
 * that a double-tap in the UI would otherwise create.
 *
 * ## Why it carries a context
 *
 * Deliberately the same shape as `member_followups`, down to the CHECK. One
 * person can be followed up on two genuinely different relationships at once —
 * their fellowship leader checking on them pastorally, their department lead
 * on their serving — and an assignment that did not say which would grant
 * reach across both. The Follow-Up Team's own assignments are `branch`.
 *
 * As there, "no container" is NOT an absence: `contextKind` is NOT NULL and
 * the CHECK ties it to exactly one id, so `branch` is a named choice and never
 * a forgotten field.
 */
export const memberFollowupAssignments = pgTable('member_followup_assignments', {
  id: uuid('id').defaultRandom().primaryKey(),
  /** Always set. Scopes every read, and IS the context when kind = 'branch'. */
  branchId: uuid('branch_id').notNull().references(() => branches.id, { onDelete: 'cascade' }),
  /** 'fellowship' | 'department' | 'branch' — see the CHECK below. */
  contextKind: varchar('context_kind', { length: 20 }).notNull(),
  fellowshipId: uuid('fellowship_id').references(() => fellowships.id, { onDelete: 'cascade' }),
  departmentId: uuid('department_id').references(() => branchDepartments.id, { onDelete: 'cascade' }),
  /** The subject — who is being followed up. */
  memberId: uuid('member_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  /** The follower-upper. Their assignment is what lets them log and read. */
  assignedToId: uuid('assigned_to_id').notNull().references(() => members.id, { onDelete: 'cascade' }),
  /**
   * Who assigned, for the audit trail. `restrict` rather than `set null`
   * because an assignment with no assigner is an unanswerable question: this
   * row is what grants someone access to another member's contact details.
   */
  assignedById: uuid('assigned_by_id').notNull().references(() => members.id, { onDelete: 'restrict' }),
  assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  /**
   * Ended rather than deleted. The history of who was responsible for whom is
   * the same kind of record as a follow-up itself, which is never deletable,
   * and `endedReason` is how the handoffs are told apart afterwards.
   */
  isActive: boolean('is_active').default(true).notNull(),
  endedAt: timestamp('ended_at'),
  endedReason: varchar('ended_reason', { length: 30 }),
  endedById: uuid('ended_by_id').references(() => members.id, { onDelete: 'set null' }),
  /**
   * When this assignment stops conferring anything. Null means it runs until
   * somebody ends it, which is every assignment the Follow-Up Team makes week
   * to week.
   *
   * It exists for the mass campaigns: for a few days, anyone is assigned anyone
   * (ruled 14/12/2026). Two hundred rows that each keep showing an assignee the
   * subject's telephone number until a human clears them one at a time is a
   * permanent widening created by a three-day event.
   *
   * **The date is the revocation.** Authority is computed per request from this
   * row, so a live assignment is `is_active AND (expires_at IS NULL OR
   * expires_at > now())` and the condition belongs at every one of those reads.
   * `isLiveAssignment()` in `apps/api/src/lib/followup-tier.ts` is the only
   * place it is written; do not inline `eq(isActive, true)` beside it.
   *
   * The nightly sweep that flips `isActive` is housekeeping rather than
   * enforcement: `uq_mfa_active_pair` is keyed on `is_active`, so an expired
   * row left reading as active would block the same pair next campaign.
   */
  expiresAt: timestamp('expires_at'),
  notes: text('notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
}, (table) => [
  index('idx_mfa_branch_id').on(table.branchId),
  index('idx_mfa_fellowship_id').on(table.fellowshipId),
  index('idx_mfa_department_id').on(table.departmentId),
  index('idx_mfa_member_id').on(table.memberId),
  index('idx_mfa_assigned_to_id').on(table.assignedToId),
  index('idx_mfa_context_kind').on(table.contextKind),
  // Copied from `member_followups`, and for the same reason: a context is
  // always declared and always matches the id that is set.
  sql`CHECK (
    (context_kind = 'fellowship' AND fellowship_id IS NOT NULL AND department_id IS NULL)
    OR (context_kind = 'department' AND department_id IS NOT NULL AND fellowship_id IS NULL)
    OR (context_kind = 'branch' AND fellowship_id IS NULL AND department_id IS NULL)
  )`,
  sql`CHECK (
    ended_reason IS NULL OR ended_reason IN (
      'unassigned', 'joined_group', 'left_group', 'assignee_left', 'subject_inactive',
      'expired'
    )
  )`,
  // An ended row carries both halves or neither.
  sql`CHECK ((is_active = true AND ended_at IS NULL) OR (is_active = false AND ended_at IS NOT NULL))`,
  // A past expiry on a still-active row is exactly the state the sweep exists
  // to clear, so it is legal. An expiry before the assignment was made is a
  // typo: it would mean a row that granted nothing from the moment it existed.
  sql`CHECK (expires_at IS NULL OR expires_at > assigned_at)`,
  // The partial unique index lives in migration 0074 — Drizzle's unique()
  // cannot express the WHERE, same as the one on active New Believers
  // enrollments. `idx_mfa_expiring`, the sweep's index, is in 0075 for the
  // same reason.
]);

export const memberFollowupAssignmentsRelations = relations(memberFollowupAssignments, ({ one }) => ({
  branch: one(branches, { fields: [memberFollowupAssignments.branchId], references: [branches.id] }),
  fellowship: one(fellowships, { fields: [memberFollowupAssignments.fellowshipId], references: [fellowships.id] }),
  department: one(branchDepartments, { fields: [memberFollowupAssignments.departmentId], references: [branchDepartments.id] }),
  member: one(members, {
    fields: [memberFollowupAssignments.memberId],
    references: [members.id],
    relationName: 'followupAssignmentSubject',
  }),
  assignedTo: one(members, {
    fields: [memberFollowupAssignments.assignedToId],
    references: [members.id],
    relationName: 'followupAssignmentAssignee',
  }),
  assignedBy: one(members, {
    fields: [memberFollowupAssignments.assignedById],
    references: [members.id],
    relationName: 'followupAssignmentAssigner',
  }),
}));
