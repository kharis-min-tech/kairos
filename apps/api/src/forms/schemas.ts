import { z } from 'zod';
import { emailField } from '../lib/email';
import { evaluateCondition, FORM_TYPES, isMinorMember, type FormType } from '@kairos/types';

// ── Form type enum ─────────────────────────────────────────
// Derived from FORM_TYPES, not retyped. This was a hand-kept copy that said
// it matched `FormType` and then did not: it gates the submissions filter and
// the CSV export, so a form missing from it was rejected by the export
// endpoint while rendering perfectly everywhere else.
export const formTypes = FORM_TYPES as [FormType, ...FormType[]];

export const formSubmissionStatuses = [
  'new',
  'reviewed',
  'converted',
  'dismissed',
] as const;

const testimonyCategories = [
  'Business',
  'Career/Job',
  'Deliverance',
  'Education',
  'Financial',
  'Health/Healing',
  'Marriage/Family',
  'Salvation',
  'Unusual Favour',
  'Other',
] as const;

const genderEnum = z.enum(['Male', 'Female']);

const signatureDocumentTypes = [
  'Letter from Solicitor',
  'Letter from School or University',
  'Marriage',
  'Other',
] as const;

const timeInKharisBands = [
  'Under 6 months',
  '6-12 months',
  '1-2 years',
  '2-5 years',
  'Over 5 years',
] as const;

const hostCapacityBands = ['1-5', '6-10', '11-15', '16+'] as const;

// ── Per-form payload schemas (match @kairos/types payload interfaces) ──

export const altarCallPayloadSchema = z.object({
  todaysDate: z.string().min(1),
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(1).max(20),
});

export const baptismPayloadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(1).max(20),
});

export const testimonyPayloadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(1).max(20),
  todaysDate: z.string().min(1),
  dateOfTestimony: z.string().min(1),
  category: z.enum(testimonyCategories),
  details: z.string().min(1),
  shareAnonymously: z.boolean(),
  happyToShareSunday: z.boolean(),
  // No `acknowledged` here by design — the attestation was removed from the
  // form. An older shipped client that still sends the key is accepted and
  // the key is dropped, because z.object strips what it does not declare.
});


/**
 * Each parent is satisfied by a member reference OR a typed name. A parent may
 * genuinely not be a member, so either is legitimate — but where they ARE one
 * we want the reference, so the record can be followed up. Which half arrived
 * is also the answer to "are the parents members", and the only answer worth
 * trusting: it is the same act that recorded who they are.
 */
function requireParent(
  v: { fathersName?: string; fatherMemberId?: string; mothersName?: string; motherMemberId?: string },
  ctx: z.RefinementCtx,
) {
  if (!v.fatherMemberId && !v.fathersName?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['fathersName'],
      message: 'Father is required — pick a member or type their name',
    });
  }
  if (!v.motherMemberId && !v.mothersName?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['mothersName'],
      message: 'Mother is required — pick a member or type their name',
    });
  }
}

// Mirrors CEREMONY_MONTHS in the form definition. A bounded set, so a typo
// or a stale client can't quietly land "Marchh" in the export.
const ceremonyMonths = [
  'january', 'february', 'march', 'april', 'may', 'june',
  'july', 'august', 'september', 'october', 'november', 'december',
] as const;
const ceremonyMonthEnum = z.enum(ceremonyMonths);

export const babyNamingPayloadSchema = z.object({
  babyFullName: z.string().min(1).max(200),
  dateOfBirth: z.string().min(1),
  gender: genderEnum.optional(),
  fathersName: z.string().max(200).optional(),
  fatherMemberId: z.string().uuid().optional(),
  mothersName: z.string().max(200).optional(),
  motherMemberId: z.string().uuid().optional(),
  parentContactPhone: z.string().min(1).max(20),
  parentContactEmail: emailField().optional(),
  godparentOneName: z.string().max(200).optional(),
  godparentOneMemberId: z.string().uuid().optional(),
  godparentTwoName: z.string().max(200).optional(),
  godparentTwoMemberId: z.string().uuid().optional(),
  preferredMonthFirstChoice: ceremonyMonthEnum.optional(),
  preferredMonthSecondChoice: ceremonyMonthEnum.optional(),
  preferredCeremonyDate: z.string().optional(),
  additionalNotes: z.string().max(2000).optional(),
}).superRefine(requireParent);

export const babyDedicationPayloadSchema = z.object({
  babyFullName: z.string().min(1).max(200),
  dateOfBirth: z.string().min(1),
  gender: genderEnum.optional(),
  fathersName: z.string().max(200).optional(),
  fatherMemberId: z.string().uuid().optional(),
  mothersName: z.string().max(200).optional(),
  motherMemberId: z.string().uuid().optional(),
  parentContactPhone: z.string().min(1).max(20),
  parentContactEmail: emailField().optional(),
  godparentOneName: z.string().max(200).optional(),
  godparentOneMemberId: z.string().uuid().optional(),
  godparentTwoName: z.string().max(200).optional(),
  godparentTwoMemberId: z.string().uuid().optional(),
  preferredMonthFirstChoice: ceremonyMonthEnum.optional(),
  preferredMonthSecondChoice: ceremonyMonthEnum.optional(),
  preferredDedicationDate: z.string().optional(),
  additionalNotes: z.string().max(2000).optional(),
}).superRefine(requireParent);

// ── First-time visitor (branching-aware) ───────────────────
//
// Field ids mirror FIRST_TIME_VISITOR_FORM exactly (the web renderer emits a
// payload keyed by those ids). The under-16 / guardian / children branching is
// enforced in superRefine, reusing `evaluateCondition` so the server applies the
// SAME rule the form definition's `visibleWhen` uses (isUnder16 === 'Yes' OR
// dateOfBirth implies age < 16). Interest/source fields stay optional.

const firstTimeVisitorChildSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  dateOfBirth: z.string().min(1),
  gender: genderEnum.optional(),
});

export type FirstTimeVisitorChild = z.infer<typeof firstTimeVisitorChildSchema>;

/** True when the visitor is under 16 per the form-engine rule (self-report OR DOB-derived). */
export function isVisitorUnder16(values: Record<string, unknown>): boolean {
  return evaluateCondition(
    {
      op: 'or',
      conditions: [
        { field: 'isUnder16', op: 'equals', value: 'Yes' },
        { field: 'dateOfBirth', op: 'ageUnder', value: 16 },
      ],
    },
    values,
  );
}

export const firstTimeVisitorPayloadSchema = z
  .object({
    // About you
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    middleName: z.string().max(100).optional(),
    dateOfBirth: z.string().min(1),
    gender: genderEnum.optional(),
    isUnder16: z.enum(['Yes', 'No']).optional(),
    // Contact (conditionally required — see superRefine)
    email: emailField().optional(),
    phone: z.string().max(20).optional(),
    address: z.string().max(300).optional(),
    city: z.string().max(100).optional(),
    postalCode: z.string().max(20).optional(),
    // Guardian (required when under 16 — see superRefine)
    guardianName: z.string().max(200).optional(),
    guardianPhone: z.string().max(20).optional(),
    guardianRelationship: z.string().max(100).optional(),
    // Children
    broughtChildren: z.boolean().optional(),
    children: z.array(firstTimeVisitorChildSchema).max(12).optional(),
    // Getting involved (all optional)
    interest: z
      .enum(['fellowship', 'department', 'new_believers', 'just_visiting'])
      .optional(),
    howDidYouHear: z.string().max(500).optional(),
    // Legacy free text, kept so historical submissions still validate.
    invitedBy: z.string().max(200).optional(),
    invitedByMemberId: z.string().uuid().optional(),
    guardianMemberId: z.string().uuid().optional(),
  })
  .superRefine((v, ctx) => {
    const under16 = isVisitorUnder16(v as Record<string, unknown>);

    // The self-report and the date of birth have to agree before anything is
    // written. `isVisitorUnder16` ORs them, which is right for deciding which
    // fields to demand but wrong as a basis for a record: an adult who ticks
    // "I am under 16" is minted as `memberType: 'child'`, and that makes
    // `isMinorMember` true unconditionally — filing an adult as a protected
    // minor with a guardian they nominated themselves.
    //
    // `isMinorMember` from @kairos/types is the one definition of 16
    // (packages/types/src/minor.ts); never re-derive the age here. Only an
    // explicit self-report is contradicted — an absent `isUnder16` leaves the
    // DOB to speak for itself, which is the DOB-derived path the form relies on.
    if (v.isUnder16 === 'Yes' && !isMinorMember({ dateOfBirth: v.dateOfBirth })) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isUnder16'],
        message:
          "Your date of birth says you are 16 or over. Untick 'I am under 16', or correct the date of birth.",
      });
    }
    if (v.isUnder16 === 'No' && isMinorMember({ dateOfBirth: v.dateOfBirth })) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['isUnder16'],
        message:
          "Your date of birth says you are under 16. Tick 'I am under 16', or correct the date of birth.",
      });
    }

    if (under16) {
      // Guardian carries the contact burden; contact fields relaxed.
      // A member reference OR a typed name — a visiting child's guardian is
      // often not in the directory yet, so requiring a pick would block the
      // form, but where they ARE a member we want the reference.
      const hasGuardian =
        !!v.guardianMemberId || !!(v.guardianName && v.guardianName.trim().length > 0);
      if (!hasGuardian) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guardianName'],
          message: 'Guardian is required for visitors under 16',
        });
      }
      if (!v.guardianPhone || v.guardianPhone.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guardianPhone'],
          message: 'Guardian phone is required for visitors under 16',
        });
      }
      if (!v.guardianRelationship || v.guardianRelationship.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['guardianRelationship'],
          message: 'Guardian relationship is required for visitors under 16',
        });
      }
    } else {
      // 16+: the visitor owns their contact details.
      if (!v.email || v.email.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['email'],
          message: 'Email is required',
        });
      }
      if (!v.phone || v.phone.trim().length === 0) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['phone'],
          message: 'Phone is required',
        });
      }
    }

    if (v.broughtChildren === true && (!v.children || v.children.length === 0)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['children'],
        message: 'At least one child is required when you came with children',
      });
    }
  });

export type FirstTimeVisitorPayload = z.infer<typeof firstTimeVisitorPayloadSchema>;
export type BaptismPayload = z.infer<typeof baptismPayloadSchema>;
export type TestimonyPayload = z.infer<typeof testimonyPayloadSchema>;
export type SignatureRequestPayload = z.infer<typeof signatureRequestPayloadSchema>;
export type MarriagePackPayload = z.infer<typeof marriagePackPayloadSchema>;
export type KGroupHostPayload = z.infer<typeof kgroupHostPayloadSchema>;
export type BabyNamingPayload = z.infer<typeof babyNamingPayloadSchema>;
export type BabyDedicationPayload = z.infer<typeof babyDedicationPayloadSchema>;
/** Baby naming and dedication share the fields the service touches (babyFullName,
 *  dateOfBirth, gender, parentContactPhone). They now declare the same fields:
 *  dedication's `parentsAreMembers` checkbox was removed in favour of reading
 *  the parent member references, and its preferred-date key differs in name. */
export type BabyPayload = BabyNamingPayload | BabyDedicationPayload;

/**
 * The intended spouse is a member reference with a free-text fallback, the
 * same pair the baby forms use for parents: a reference where the directory
 * has them, a name where it does not, and never both under one key.
 */
function requireSpouse(
  v: { spouseMemberId?: string; spouseName?: string },
  ctx: z.RefinementCtx,
) {
  if (!v.spouseMemberId && !v.spouseName?.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ['spouseName'],
      message: 'Intended spouse is required — pick a member or type their name',
    });
  }
}

export const signatureRequestPayloadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(1).max(20),
  documentType: z.enum(signatureDocumentTypes),
  timeInKharis: z.enum(timeInKharisBands),
  reason: z.string().min(1).max(2000),
});

export const marriagePackPayloadSchema = z
  .object({
    firstName: z.string().min(1).max(100),
    lastName: z.string().min(1).max(100),
    phone: z.string().min(1).max(20),
    email: emailField().optional(),
    spouseMemberId: z.string().uuid().optional(),
    spouseName: z.string().max(200).optional(),
    spousePhone: z.string().min(1).max(20),
    spouseEmail: emailField().optional(),
  })
  .superRefine(requireSpouse);

export const kgroupHostPayloadSchema = z.object({
  firstName: z.string().min(1).max(100),
  lastName: z.string().min(1).max(100),
  phone: z.string().min(1).max(20),
  email: emailField().optional(),
  address: z.string().min(1).max(500),
  city: z.string().min(1).max(100),
  postalCode: z.string().min(1).max(20),
  capacity: z.enum(hostCapacityBands),
  notes: z.string().max(2000).optional(),
});

/** Map of formType → payload schema. Used to validate the submit body
 *  against the route's :formType param (discriminated by the route). */
export const payloadSchemaByFormType = {
  altar_call: altarCallPayloadSchema,
  baptism: baptismPayloadSchema,
  testimony: testimonyPayloadSchema,
  baby_naming: babyNamingPayloadSchema,
  baby_dedication: babyDedicationPayloadSchema,
  first_time_visitor: firstTimeVisitorPayloadSchema,
  signature_request: signatureRequestPayloadSchema,
  marriage_pack: marriagePackPayloadSchema,
  kgroup_host: kgroupHostPayloadSchema,
} as const;

/** Build the body validator for POST /:formType/submit.
 *  payload is validated by the service against the route's formType (404 if
 *  formType is unknown); here we only enforce the envelope shape.
 *  consentGivenAt + consentPolicyVersion are required for every NEW submission
 *  (Phase 2 GDPR/safeguarding). consentBy is derived server-side from auth. */
export const submitFormSchema = z.object({
  subjectMemberId: z.string().uuid().optional(),
  // Accepted and ignored. The branch is always auth.branchId: a submission
  // belongs to the branch of the person capturing it, and letting a client
  // name a different one would be a cross-branch write. The web picker that
  // offered admins exactly that promise has been removed — it never worked,
  // it just looked like it did. This stays only so an older shipped client
  // that still sends the key is not rejected.
  branchId: z.string().uuid().optional(),
  payload: z.record(z.string(), z.unknown()),
  consentGivenAt: z.string().datetime({
    message: 'consentGivenAt is required (ISO timestamp of when the disclaimer was acknowledged)',
  }),
  consentPolicyVersion: z
    .string()
    .min(1)
    .max(20, 'consentPolicyVersion is required (e.g. "2026-06-v1")'),
});

// ── Member typeahead search ────────────────────────────────
export const memberSearchQuerySchema = z.object({
  q: z.string().min(1).max(100),
  branchId: z.string().uuid().optional(),
});

// ── Submissions list / detail / update ─────────────────────
/**
 * `form_submissions` is the highest-write table in the system and nothing
 * trims it, so an unpaged read of it grows for the life of the branch. The
 * CSV export at `/submissions/export` deliberately stays whole: a truncated
 * export is a corrupt export, which is worse than a slow one.
 */
export const listSubmissionsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  formType: z.enum(formTypes).optional(),
  status: z.enum(formSubmissionStatuses).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

/** The caller's own paper trail. Same ceiling, no filters. */
export const listMySubmissionsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});

export const updateSubmissionSchema = z
  .object({
    status: z.enum(formSubmissionStatuses).optional(),
    notes: z.string().max(2000).nullable().optional(),
  })
  .refine((v) => v.status !== undefined || v.notes !== undefined, {
    message: 'At least one of status or notes is required',
  });

// ── CSV export (formType required so columns are well-defined) ──
export const exportSubmissionsQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  formType: z.enum(formTypes),
  status: z.enum(formSubmissionStatuses).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
});

// ── Dormant attendee archive ───────────────────────────────
export const archiveAttendeesSchema = z.object({
  memberIds: z.array(z.string().uuid()).min(1).max(500),
});

export type SubmitFormInput = z.infer<typeof submitFormSchema>;
export type ListSubmissionsQuery = z.infer<typeof listSubmissionsQuerySchema>;
export type ListMySubmissionsQuery = z.infer<typeof listMySubmissionsQuerySchema>;
export type UpdateSubmissionInput = z.infer<typeof updateSubmissionSchema>;
export type ExportSubmissionsQuery = z.infer<typeof exportSubmissionsQuerySchema>;
export type MemberSearchQuery = z.infer<typeof memberSearchQuerySchema>;
export type ArchiveAttendeesInput = z.infer<typeof archiveAttendeesSchema>;

/**
 * Both dormant lists. `limit` is capped at 100 rather than left open: each
 * row of the attendee list carries a correlated subquery counting that
 * member's enrolments, so an uncapped limit is an uncapped number of extra
 * queries, which is the shape that takes a Worker down rather than making a
 * screen slow.
 */
export const listDormantQuerySchema = z.object({
  branchId: z.string().uuid().optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(50),
});
