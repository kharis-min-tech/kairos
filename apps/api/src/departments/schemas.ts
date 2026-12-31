import { z } from 'zod';
import { booleanFlag } from '../lib/query-flags';

export const createBranchDepartmentSchema = z.object({
  branchId: z.string().uuid(),
  departmentId: z.string().uuid(),
  leadMemberId: z.string().uuid(),
  deputyMemberId: z.string().uuid().optional(),
  description: z.string().max(2000).optional(),
  startDate: z.string().optional(),
});

export const updateBranchDepartmentSchema = z.object({
  leadMemberId: z.string().uuid().optional(),
  deputyMemberId: z.string().uuid().nullable().optional(),
  description: z.string().max(2000).nullable().optional(),
  endDate: z.string().nullable().optional(),
});

export const listBranchDepartmentsQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(100).default(20),
  branchId: z.string().uuid().optional(),
  departmentId: z.string().uuid().optional(),
  memberId: z.string().uuid().optional(),
});

export const addDepartmentMemberSchema = z.object({
  memberId: z.string().uuid(),
  notes: z.string().max(2000).optional(),
});

// ── The Kingdom Service application ────────────────────────
// The declaration and the printed signature are required, because an
// undertaking the applicant can skip is not an undertaking. Neither the
// acceptance time nor the signature date is taken from the client: both are
// stamped server-side from one instant, so a signature cannot be backdated
// and the two can never disagree.
//
// `profession` is collected here but stored on the member, not on the
// request — see the note in 0062_forms_expansion.sql.
export const createJoinRequestSchema = z.object({
  notes: z.string().max(500).optional(),
  experience: z.string().max(2000).optional(),
  profession: z.string().trim().min(1).max(150).optional(),
  declarationAccepted: z.literal(true),
  signatureName: z.string().trim().min(1).max(150),
});

export const listJoinRequestsQuerySchema = z.object({
  stage: z.enum(['open', 'all', 'terminal']).optional(),
});

export const scheduleInterviewSchema = z.object({
  interviewScheduledAt: z.string().datetime(),
  interviewFormat: z.enum(['in_person', 'virtual']),
  interviewLocation: z.string().max(500).optional(),
  interviewerOneId: z.string().uuid(),
  interviewerTwoId: z.string().uuid().optional(),
});

export const recordInterviewSchema = z.object({
  interviewOutcome: z.enum(['pass', 'fail']),
  interviewNotes: z.string().max(2000).optional(),
});

export const extendOfferSchema = z.object({
  offerExpiresAt: z.string().datetime().optional(),
  offerMessage: z.string().max(2000).optional(),
  probationDays: z.coerce.number().int().min(1).max(365).optional(),
});

export const respondToOfferSchema = z.object({
  offerResponse: z.enum(['accepted', 'declined']),
});

export const rejectJoinRequestSchema = z.object({
  reviewNotes: z.string().max(2000).optional(),
});

export const evaluateProbationSchema = z.object({
  probationOutcome: z.enum(['passed', 'failed']),
  probationNotes: z.string().max(2000).optional(),
});

export const createGlobalDepartmentSchema = z.object({
  departmentName: z.string().min(1).max(100),
  description: z.string().max(2000).optional(),
  iconKey: z.string().max(50).optional(),
});

export const updateGlobalDepartmentSchema = createGlobalDepartmentSchema.partial();

// ── Followups ──────────────────────────────────────────────

const contactMethodEnum = z.enum([
  'Phone Call',
  'Text Message',
  'Email',
  'WhatsApp',
  'In-Person Visit',
  'Other',
]);

const contactStatusEnum = z.enum([
  'Successful',
  'No Answer',
  'Wrong Number',
  'Call Back Later',
  'Not Interested',
  'Interested',
]);

// 0046 visit-shape validators — mirror fellowships/schemas.ts so a
// department follow-up accepts the same body shape as a fellowship one.
const followupTypeEnum = z.enum(['contact', 'visit']);
const followupMethodEnum = z.enum([
  'phone_call',
  'text_message',
  'whatsapp',
  'email',
  'in_person',
  'virtual',
  'other',
]);
const interestLevelEnum = z.enum(['interested', 'not_interested', 'undecided']);
const visitKindEnum = z.enum(['in_person', 'virtual']);
const visitOutcomeEnum = z.enum(['present', 'not_present', 'rescheduled']);

export const createDepartmentFollowupSchema = z.object({
  contactMethod: contactMethodEnum,
  contactStatus: contactStatusEnum,
  contactedAt: z.string().datetime().optional(),
  // `.nullable()` on these four is not decoration. It was missing here while
  // `updateDepartmentFollowupSchema` below and the whole fellowship pair
  // accepted null, so the same payload a client could PATCH onto a department
  // follow-up was rejected on POST. One form serves all three contexts
  // (see apps/web/src/components/followup-form.tsx), so a divergence here is a
  // 400 on one tab and a 201 on the other for identical input.
  durationMinutes: z.coerce.number().int().positive().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  nextFollowUpDate: z.string().nullable().optional(),
  assignedToId: z.string().uuid().nullable().optional(),
  type: followupTypeEnum.optional(),
  methods: z.array(followupMethodEnum).min(1).max(6).optional(),
  contactReached: z.boolean().optional(),
  interestLevel: interestLevelEnum.optional(),
  visitKind: visitKindEnum.optional(),
  visitAnnounced: z.boolean().optional(),
  visitArrivalAt: z.string().datetime().optional(),
  visitDepartureAt: z.string().datetime().optional(),
  visitOutcome: visitOutcomeEnum.optional(),
  companionMemberIds: z.array(z.string().uuid()).max(20).optional(),
  welfareConcern: z.boolean().optional(),
  safeguardingConcern: z.boolean().optional(),
});

export const updateDepartmentFollowupSchema = z.object({
  contactMethod: contactMethodEnum.optional(),
  contactStatus: contactStatusEnum.optional(),
  contactedAt: z.string().datetime().optional(),
  durationMinutes: z.coerce.number().int().positive().nullable().optional(),
  notes: z.string().max(4000).nullable().optional(),
  nextFollowUpDate: z.string().nullable().optional(),
  assignedToId: z.string().uuid().nullable().optional(),
  type: followupTypeEnum.optional(),
  methods: z.array(followupMethodEnum).min(1).max(6).nullable().optional(),
  contactReached: z.boolean().nullable().optional(),
  interestLevel: interestLevelEnum.nullable().optional(),
  visitKind: visitKindEnum.nullable().optional(),
  visitAnnounced: z.boolean().nullable().optional(),
  visitArrivalAt: z.string().datetime().nullable().optional(),
  visitDepartureAt: z.string().datetime().nullable().optional(),
  visitOutcome: visitOutcomeEnum.nullable().optional(),
  companionMemberIds: z.array(z.string().uuid()).max(20).nullable().optional(),
  welfareConcern: z.boolean().optional(),
  safeguardingConcern: z.boolean().optional(),
});

export const listDepartmentFollowupsQuerySchema = z.object({
  limit: z.coerce.number().int().positive().max(200).optional(),
  days: z.coerce.number().int().positive().max(365).optional(),
  memberId: z.string().uuid().optional(),
});

export const overdueFollowupsQuerySchema = z.object({
  days: z.coerce.number().int().positive().max(365).default(7),
});

// ── Uniform ────────────────────────────────────────────────

const genderTargetEnum = z.enum(['Male', 'Female', 'Unisex']);

// Allow up to ~600KB string. Client compresses uploads to ≤500KB data URI;
// keep some slack for the data: prefix and to avoid false negatives.
const imageRefSchema = z.string().max(600000).refine(
  (v) => /^https?:\/\//.test(v) || /^data:image\/(jpeg|png|webp|gif);base64,/.test(v),
  { message: 'imageUrl must be an http/https URL or a base64 JPEG/PNG/WebP/GIF data URI' },
);

export const createOutfitSchema = z.object({
  name: z.string().min(1).max(150),
  imageUrl: imageRefSchema,
  genderTarget: genderTargetEnum.optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export const updateOutfitSchema = z.object({
  name: z.string().min(1).max(150).optional(),
  imageUrl: imageRefSchema.optional(),
  genderTarget: genderTargetEnum.optional(),
  notes: z.string().max(2000).nullable().optional(),
  isActive: z.boolean().optional(),
});

export const listOutfitsQuerySchema = z.object({
  includeInactive: booleanFlag.optional(),
});

export const assignScheduleSchema = z.object({
  outfitId: z.string().uuid(),
  serviceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'serviceDate must be ISO YYYY-MM-DD'),
  genderTarget: genderTargetEnum.optional(),
  notes: z.string().max(2000).optional(),
});

export const listScheduleQuerySchema = z.object({
  from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

// ── Rota schemas ───────────────────────────────────────────

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;
const timeRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const createRotaTemplateSchema = z.object({
  name: z.string().min(1).max(150),
  weekday: z.number().int().min(0).max(6),
  defaultStartTime: z.string().regex(timeRegex, 'defaultStartTime must be HH:MM').nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export const updateRotaTemplateSchema = createRotaTemplateSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const createRotaSlotSchema = z.object({
  roleName: z.string().min(1).max(100),
  positionsRequired: z.number().int().positive().optional(),
  notes: z.string().max(2000).nullable().optional(),
  sortOrder: z.number().int().optional(),
});

export const updateRotaSlotSchema = createRotaSlotSchema.partial().extend({
  isActive: z.boolean().optional(),
});

export const addPoolMemberSchema = z.object({
  memberId: z.string().uuid(),
  preferredRoleName: z.string().max(100).nullable().optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export const generateRotaSchema = z.object({
  weeks: z.number().int().min(1).max(52),
  startDate: z.string().regex(isoDateRegex, 'startDate must be ISO YYYY-MM-DD'),
});

export const updateInstanceStatusSchema = z.object({
  status: z.enum(['Draft', 'Published', 'Cancelled']),
  notes: z.string().max(2000).nullable().optional(),
});

export const updateAssignmentSchema = z.object({
  memberId: z.string().uuid().nullable().optional(),
  status: z.enum(['Assigned', 'Confirmed', 'Declined', 'Swapped', 'Open']).optional(),
  notes: z.string().max(2000).nullable().optional(),
});

export const createSwapRequestSchema = z.object({
  proposedMemberId: z.string().uuid().nullable().optional(),
  reason: z.string().max(2000).nullable().optional(),
});

export const reviewSwapRequestSchema = z.object({
  decision: z.enum(['approved', 'rejected']),
  reviewNotes: z.string().max(2000).nullable().optional(),
});

/**
 * `from` and `to` are both optional, so the default read was every rota the
 * department had ever had, and each row then drove two more aggregate
 * queries. Bounding this one bounds all three: the slot counts and the
 * member previews fan out with `inArray` over the page's ids.
 */
export const listInstancesQuerySchema = z.object({
  from: z.string().regex(isoDateRegex).optional(),
  to: z.string().regex(isoDateRegex).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
  /**
   * `status` and `includeCancelled` narrow the page, never the summary. The
   * rota tab used to filter the rows it held, which stops being the same
   * thing once the window pages: the "Show cancelled (N)" toggle would count
   * the cancellations among the first fifty services.
   *
   * `includeCancelled` defaults to true because that is what every caller got
   * before the flag existed, and a default that silently drops rows is a
   * worse trade than a default that shows one too many.
   */
  status: z.enum(['Draft', 'Published', 'Completed', 'Cancelled']).optional(),
  includeCancelled: z
    .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
    .default(true),
});

export const rotaStatsQuerySchema = z.object({
  windowDays: z.coerce.number().int().min(1).max(180).optional(),
});

/** Swap requests accrue per week and are never trimmed. */
export const listSwapRequestsQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const listMyRotaQuerySchema = z.object({
  from: z.string().regex(isoDateRegex).optional(),
  to: z.string().regex(isoDateRegex).optional(),
});
