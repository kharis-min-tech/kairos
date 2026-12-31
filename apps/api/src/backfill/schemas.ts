import { z } from 'zod';

/**
 * The onboarding backfill: recording membership-class and New Believers
 * completions that happened before the branch was on Kairos.
 *
 * This is NOT the ongoing path and the UI says so. A cohort that graduates in
 * Kairos already certifies its members through `graduateEnrollments`, and a
 * New Believer advanced to `completed` is already stamped by
 * `updateEnrollment`. This module exists for the one-time load, where the
 * branch has years of history and no cohort rows to hang it on.
 */

/** Which class a backfill row is about. The two are independent records. */
export const backfillClassSchema = z.enum(['new-believers', 'membership']);

export type BackfillClass = z.infer<typeof backfillClassSchema>;

export const backfillCandidatesQuerySchema = z.object({
  branchId: z.string().uuid(),
  class: backfillClassSchema,
  search: z.string().trim().max(120).optional(),
  // Paginated, not capped. A branch loading its history is exactly the caller
  // who has more members than one page, and a silent cap here would hide the
  // people the tool exists to find. 25 matches the members directory.
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
});

export type BackfillCandidatesQuery = z.infer<typeof backfillCandidatesQuerySchema>;

export const backfillMatchSchema = z.object({
  branchId: z.string().uuid(),
  class: backfillClassSchema,
  /**
   * Pasted names or emails, one per line. Capped at 500 lines: past that the
   * branch has a spreadsheet, and the CSV member import is the right door.
   */
  lines: z.array(z.string().trim().min(1).max(200)).min(1).max(500),
});

export type BackfillMatchInput = z.infer<typeof backfillMatchSchema>;

export const backfillRecordSchema = z.object({
  branchId: z.string().uuid(),
  class: backfillClassSchema,
  memberIds: z.array(z.string().uuid()).min(1).max(200),
  /**
   * The completion date, or null for "nobody remembers".
   *
   * Null is a first-class answer here, not a missing value, which is why
   * migration 0073 split `members.membership_class_completed` from its
   * timestamp. A branch that knows the fact and not the date must be able to
   * say so without inventing a day.
   *
   * A bare `YYYY-MM-DD` is accepted and read as a LOCAL date by
   * `parseDateInput`, so a date typed in the UK does not slip a day.
   */
  completedAt: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD')
    .nullable(),
});

export type BackfillRecordInput = z.infer<typeof backfillRecordSchema>;
