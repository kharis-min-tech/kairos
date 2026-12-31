import { z } from 'zod';
import { booleanFlag } from '../lib/query-flags';

const stages = [
  'enrolled',
  'session-1',
  'session-2',
  'session-3',
  'session-4',
  'completed',
  'integrated',
] as const;

const sessionStages = [
  'session-1',
  'session-2',
  'session-3',
  'session-4',
] as const;

export const createEnrollmentSchema = z.object({
  memberId: z.string().uuid(),
  branchId: z.string().uuid(),
  teacherId: z.string().uuid().optional(),
  mentorId: z.string().uuid().optional(),
  notes: z.string().max(1000).optional(),
});

export const updateEnrollmentSchema = z.object({
  stage: z.enum(stages).optional(),
  teacherId: z.string().uuid().nullable().optional(),
  mentorId: z.string().uuid().nullable().optional(),
  notes: z.string().max(1000).nullable().optional(),
  completedAt: z.string().datetime().nullable().optional(),
  isActive: z.boolean().optional(),
  /** Merged into existing sessionCompletedAt map */
  sessionCompletedAt: z.record(z.string(), z.string()).nullable().optional(),
  /** Merged into existing sessionFeedback map */
  sessionFeedback: z.record(z.string(), z.string()).nullable().optional(),
  /** Branch department joined at the integrated stage */
  joinedDepartmentId: z.string().uuid().nullable().optional(),
});

export const listEnrollmentsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  stage: z.enum(stages).optional(),
  teacherId: z.string().uuid().optional(),
  mentorId: z.string().uuid().optional(),
  stale: booleanFlag.optional(), // only enrollments with no update in N days
  sortBy: z.enum(['date-added', 'name', 'last-activity']).optional(),
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(500).default(20),
});

export const bulkAdvanceSchema = z.object({
  enrollmentIds: z.array(z.string().uuid()).min(1).max(50),
  targetStage: z.enum(stages),
});

export const createSessionSchema = z.object({
  branchId: z.string().uuid(),
  sessionStage: z.enum(sessionStages),
  sessionDate: z.string().min(1),
  topic: z.string().min(1).max(200).optional(),
  location: z.string().min(1).max(300),
  teacherId: z.string().uuid(),
  notes: z.string().max(1000).optional(),
  feedback: z.string().max(2000).optional(),
});

export const updateSessionSchema = createSessionSchema
  .omit({ branchId: true })
  .partial()
  .extend({
    location: z.string().max(300).nullable().optional(),
    teacherId: z.string().uuid().nullable().optional(),
  });

export const recordAttendanceSchema = z.object({
  records: z.array(
    z.object({
      enrollmentId: z.string().uuid(),
      attended: z.boolean(),
      notes: z.string().max(500).optional(),
    })
  ).min(1),
});

/**
 * Sessions accrue per week and are never trimmed, so an unpaged read grows
 * for the life of the branch. `upcoming` narrows it for the common case and
 * is not a substitute: the register screens read the past.
 */
export const listSessionsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  upcoming: booleanFlag.optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const healthQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
});

export const createMentorFollowupSchema = z.object({
  note: z.string().min(1).max(2000),
  contactedAt: z.string().min(1).optional(),
});

/**
 * Correcting a mentor follow-up. There is no delete counterpart: no follow-up
 * in this system is deletable, in any table, by anybody (12/12/2026). The note
 * stays required and non-empty, because blanking it is deletion wearing an
 * edit's clothes.
 */
export const updateMentorFollowupSchema = z.object({
  note: z.string().min(1).max(2000).optional(),
  contactedAt: z.string().min(1).optional(),
});

export const NB_REMOVAL_REASONS = [
  'awol',
  'withdrew',
  'moved_away',
  'stopped_attending',
  'other',
] as const;

export const removeEnrollmentSchema = z.object({
  reason: z.enum(NB_REMOVAL_REASONS),
  notes: z.string().max(500).optional(),
});
