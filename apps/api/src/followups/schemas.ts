import { z } from 'zod';

/**
 * Branch-context follow-ups and the queues that feed them.
 *
 * Fellowship- and department-context writes keep their own module routes
 * (`/api/fellowships/:id/followups`, `/api/departments/:id/followups`) — the
 * context is implicit in the route you called, which is what keeps attribution
 * unambiguous. This module owns the context those two can't express.
 */

export const createBranchFollowupSchema = z.object({
  memberId: z.string().uuid(),
  /** Optional — a branch admin can hand the follow-up to someone to action. */
  assignedToId: z.string().uuid().optional().nullable(),
  contactedAt: z.string().datetime().optional(),
  contactMethod: z.string().min(1).max(30),
  contactStatus: z.string().min(1).max(30),
  type: z.enum(['contact', 'visit']).default('contact'),
  methods: z.array(z.string().max(30)).max(6).optional(),
  contactReached: z.boolean().optional(),
  interestLevel: z.enum(['interested', 'not_interested', 'undecided']).optional(),
  visitKind: z.enum(['in_person', 'virtual']).optional(),
  visitAnnounced: z.boolean().optional(),
  visitArrivalAt: z.string().datetime().optional(),
  visitDepartureAt: z.string().datetime().optional(),
  visitOutcome: z.enum(['present', 'not_present', 'rescheduled']).optional(),
  companionMemberIds: z.array(z.string().uuid()).max(10).optional(),
  welfareConcern: z.boolean().optional(),
  safeguardingConcern: z.boolean().optional(),
  durationMinutes: z.number().int().positive().optional(),
  notes: z.string().max(5000).optional(),
  nextFollowUpDate: z.string().optional(),
});
export type CreateBranchFollowupInput = z.infer<typeof createBranchFollowupSchema>;

/**
 * Correcting a branch follow-up.
 *
 * There is no delete counterpart and there will not be one: a follow-up is a
 * contact record, a welfare or safeguarding concern lives on one, and the
 * decision taken 12/12/2026 is that these are corrected rather than destroyed.
 * This schema is therefore the ONLY way a mistake on a branch follow-up gets
 * fixed, which is why it is permissive about which fields it accepts.
 *
 * `memberId` is absent on purpose: re-pointing a record at a different person
 * is not a correction, it is a different record. Log a new one.
 */
export const updateBranchFollowupSchema = z.object({
  assignedToId: z.string().uuid().nullable().optional(),
  contactedAt: z.string().datetime().optional(),
  contactMethod: z.string().min(1).max(30).optional(),
  contactStatus: z.string().min(1).max(30).optional(),
  type: z.enum(['contact', 'visit']).optional(),
  methods: z.array(z.string().max(30)).max(6).nullable().optional(),
  contactReached: z.boolean().nullable().optional(),
  interestLevel: z.enum(['interested', 'not_interested', 'undecided']).nullable().optional(),
  visitKind: z.enum(['in_person', 'virtual']).nullable().optional(),
  visitAnnounced: z.boolean().nullable().optional(),
  visitArrivalAt: z.string().datetime().nullable().optional(),
  visitDepartureAt: z.string().datetime().nullable().optional(),
  visitOutcome: z.enum(['present', 'not_present', 'rescheduled']).nullable().optional(),
  companionMemberIds: z.array(z.string().uuid()).max(10).nullable().optional(),
  welfareConcern: z.boolean().optional(),
  safeguardingConcern: z.boolean().optional(),
  durationMinutes: z.number().int().positive().nullable().optional(),
  notes: z.string().max(5000).nullable().optional(),
  nextFollowUpDate: z.string().nullable().optional(),
});
export type UpdateBranchFollowupInput = z.infer<typeof updateBranchFollowupSchema>;

/** Both queues are branch-scoped; admins may name a branch, others may not. */
export const followupQueueQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
export type FollowupQueueQuery = z.infer<typeof followupQueueQuerySchema>;

/**
 * Who follows up whom.
 *
 * The context is explicit rather than inferred from the route, because an
 * assignment made in one relationship must not grant reach in another: the
 * fellowship leader checking on somebody pastorally and the department lead
 * checking on their serving are two different jobs over the same person. The
 * refinement below is the Zod half of the table's CHECK.
 */
const assignmentContextShape = {
  contextKind: z.enum(['branch', 'fellowship', 'department']),
  fellowshipId: z.string().uuid().optional().nullable(),
  departmentId: z.string().uuid().optional().nullable(),
  /** Branch context only. Absent means the caller's own branch. */
  branchId: z.string().uuid().optional().nullable(),
};

function contextIsConsistent(v: {
  contextKind: 'branch' | 'fellowship' | 'department';
  fellowshipId?: string | null;
  departmentId?: string | null;
}) {
  if (v.contextKind === 'fellowship') return !!v.fellowshipId && !v.departmentId;
  if (v.contextKind === 'department') return !!v.departmentId && !v.fellowshipId;
  return !v.fellowshipId && !v.departmentId;
}
const CONTEXT_MESSAGE =
  'contextKind must match exactly one of fellowshipId or departmentId, and neither for a branch context';

export const assignFollowupSchema = z
  .object({
    ...assignmentContextShape,
    /** The subject: who is being followed up. */
    memberId: z.string().uuid(),
    /** The follower-upper. Their assignment is what lets them log and read. */
    assignedToId: z.string().uuid(),
    notes: z.string().max(1000).optional().nullable(),
    /**
     * When the assignment stops, for a mass campaign that runs a few days.
     *
     * Absent, the default and the whole of the Follow-Up Team's week-to-week
     * work, means it runs until somebody ends it.
     *
     * Coerced because a client sends a string. Checked against the clock rather
     * than only against `assigned_at`, because the table's CHECK permits a past
     * expiry (that is the state the nightly sweep clears) while an assignment
     * created already expired is a typo: it would grant nothing from the moment
     * it was written and read on the queue as live until the sweep ran.
     */
    expiresAt: z.coerce
      .date()
      .refine((d) => d.getTime() > Date.now(), {
        message: 'The end date has to be in the future',
      })
      .optional()
      .nullable(),
  })
  .refine(contextIsConsistent, { message: CONTEXT_MESSAGE });
export type AssignFollowupInput = z.infer<typeof assignFollowupSchema>;

/**
 * Ending an assignment, which is the only way one stops.
 *
 * There is no delete: who was responsible for whom is the same kind of record
 * as a follow-up itself. `reason` defaults to `unassigned`, the deliberate
 * act; the handoff reasons are written by the system when somebody joins or
 * leaves a group, never sent by a client, which is why they are absent here.
 */
export const endAssignmentSchema = z.object({
  reason: z.enum(['unassigned']).optional(),
});
export type EndAssignmentInput = z.infer<typeof endAssignmentSchema>;

/** The assigner's queue for one context. */
export const assignmentQueueQuerySchema = z
  .object(assignmentContextShape)
  .refine(contextIsConsistent, { message: CONTEXT_MESSAGE });
export type AssignmentQueueQuery = z.infer<typeof assignmentQueueQuerySchema>;
