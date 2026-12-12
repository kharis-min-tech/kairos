import { z } from 'zod';
import { booleanFlag } from '../lib/query-flags';
import { MEMBERSHIP_CLASS_DAYS } from '@kairos/types';

const cohortStatuses = ['planned', 'active', 'completed', 'cancelled'] as const;
const interestStatuses = ['waiting', 'admitted', 'lapsed', 'withdrawn'] as const;
const withdrawnReasons = [
  'stopped_attending',
  'withdrew',
  'moved_away',
  'deferred_to_next',
  'other',
] as const;

/** Marks are percentages. */
const mark = z.number().int().min(0).max(100);

/** A calendar date, not a timestamp — deadlines and ceremony dates are days. */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected a YYYY-MM-DD date');

// ── Joining the interest pool ─────────────────────────────────────────────
// Every field is optional: the pool is a church-wide waiting list, and
// refusing somebody a place on it because they did not know which day they
// preferred would be the wrong trade. What they do answer helps the admin
// team stream the cohorts.
/**
 * The champion view's two lists page independently: they are different lists
 * on the same screen, so a page in one has no business moving the other.
 * `limit` is shared because the house cap is the house cap.
 */
export const branchMembershipViewQuerySchema = z.object({
  waitlistPage: z.coerce.number().int().min(1).default(1),
  enrolledPage: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const expressInterestSchema = z.object({
  preferredClassDay: z.enum(MEMBERSHIP_CLASS_DAYS).optional(),
  startedAttendingOn: isoDate.optional(),
  attendsAnotherChurch: z.boolean().optional(),
});

export const createCohortSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(2000).optional(),
  startDate: isoDate,
  graduationDate: isoDate.optional(),
  finalTestDeadline: isoDate.optional(),
  status: z.enum(cohortStatuses).optional(),
  enrolmentOpen: z.boolean().optional(),
  homeworkPassMark: mark.optional(),
  quizPassMark: mark.optional(),
  finalTestPassMark: mark.optional(),
  notes: z.string().max(2000).optional(),
});

export const updateCohortSchema = createCohortSchema.partial();

export const listCohortsQuerySchema = z.object({
  status: z.enum(cohortStatuses).optional(),
  /** Only cohorts currently accepting admissions. */
  enrolmentOpen: booleanFlag.optional(),
  includeInactive: booleanFlag.optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export const upsertSessionSchema = z.object({
  sessionNumber: z.number().int().min(1).max(4),
  title: z.string().min(2).max(200),
  sessionDate: z.string().datetime().nullable().optional(),
  location: z.string().max(500).nullable().optional(),
  teacherId: z.string().uuid().nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

/**
 * Admission: the only way into a cohort. Members named here who hold a
 * waiting pool entry have it closed in the same call; members with none are
 * admitted directly (the paper-signup case).
 */
export const admitMembersSchema = z.object({
  memberIds: z.array(z.string().uuid()).min(1).max(200),
});

/** The admin's view of the interest pool. Defaults to those still waiting. */
export const listInterestQuerySchema = z.object({
  status: z.enum(interestStatuses).optional(),
  branchId: z.string().uuid().optional(),
  search: z.string().max(120).optional(),
  page: z.coerce.number().int().min(1).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

/**
 * A roster row. `attended` is optional so a teacher can save marks without
 * touching attendance and vice versa.
 *
 * Scores are mandatory when an assessment is recorded: pass a number to record
 * it, `null` to clear it, or omit the key to leave the existing value alone.
 * The service derives the pass flag from the cohort's pass mark.
 */
export const recordInputSchema = z.object({
  enrollmentId: z.string().uuid(),
  attended: z.boolean().optional(),
  homeworkScore: mark.nullable().optional(),
  quizScore: mark.nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export const saveSessionRecordsSchema = z.object({
  records: z.array(recordInputSchema).min(1).max(200),
});

export const recordFinalTestSchema = z.object({
  enrollmentId: z.string().uuid(),
  score: mark,
  takenAt: z.string().datetime().optional(),
});

export const recordInductionSchema = z.object({
  enrollmentIds: z.array(z.string().uuid()).min(1).max(200),
  attended: z.boolean(),
  attendedAt: z.string().datetime().optional(),
});

export const graduateSchema = z
  .object({
    enrollmentIds: z.array(z.string().uuid()).min(1).max(200),
    override: z.boolean().optional(),
    overrideReason: z.string().max(500).optional(),
    completedAt: isoDate.optional(),
  })
  // An override without a stated reason leaves no audit trail for why someone
  // graduated without meeting the gate.
  .refine((v) => !v.override || !!v.overrideReason?.trim(), {
    message: 'overrideReason is required when override is true',
    path: ['overrideReason'],
  });

export const withdrawEnrollmentSchema = z.object({
  reason: z.enum(withdrawnReasons),
  notes: z.string().max(1000).optional(),
});

export const listEnrollmentsQuerySchema = z.object({
  status: z.enum(['enrolled', 'graduated', 'withdrawn', 'deferred']).optional(),
  branchId: z.string().uuid().optional(),
  search: z.string().max(120).optional(),
});
