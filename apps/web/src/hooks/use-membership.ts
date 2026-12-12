'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  MembershipBranchViewParams,
  MembershipClassDay,
  CreateMembershipCohortRequest,
  UpdateMembershipCohortRequest,
  UpsertMembershipSessionRequest,
  AdmitMembersRequest,
  ListMembershipInterestQuery,
  SaveMembershipSessionRecordsRequest,
  RecordFinalTestRequest,
  RecordInductionRequest,
  GraduateMembersRequest,
  WithdrawMembershipEnrollmentRequest,
  MembershipCohortStatus,
  MembershipEnrollmentStatus,
} from '@kairos/types';

// Membership cohorts are church-wide, so none of these take a branchId.

const KEY = 'membership';

// ── Queries ───────────────────────────────────────────────────────────────

export function useMembershipCohorts(
  params?: {
    status?: MembershipCohortStatus;
    enrolmentOpen?: boolean;
    includeInactive?: boolean;
    page?: number;
    limit?: number;
  },
  enabled: boolean = true,
) {
  return useQuery({
    queryKey: [KEY, 'cohorts', params],
    queryFn: async () => {
      const res = await api.membership.cohorts.list(params);
      return res.data!;
    },
    enabled,
  });
}

export function useMembershipCohort(id: string) {
  return useQuery({
    queryKey: [KEY, 'cohorts', id],
    queryFn: async () => {
      const res = await api.membership.cohorts.get(id);
      return res.data!;
    },
    enabled: !!id,
  });
}

export function useMembershipEnrollments(
  cohortId: string,
  params?: { status?: MembershipEnrollmentStatus; branchId?: string; search?: string },
) {
  return useQuery({
    queryKey: [KEY, 'cohorts', cohortId, 'enrollments', params],
    queryFn: async () => {
      const res = await api.membership.cohorts.enrollments(cohortId, params);
      return res.data!;
    },
    enabled: !!cohortId,
  });
}

export function useMembershipEnrollment(enrollmentId: string) {
  return useQuery({
    queryKey: [KEY, 'enrollments', enrollmentId],
    queryFn: async () => {
      const res = await api.membership.enrollments.get(enrollmentId);
      return res.data!;
    },
    enabled: !!enrollmentId,
  });
}

/**
 * The interest pool. Membership-admin only — the API 403s everyone else, so
 * gate the surface on `caps.has('membership:admin', CHURCH_SCOPE)` rather
 * than calling this and hoping.
 *
 * Defaults to those still waiting. Rows carry `waitingDays` and
 * `recentAttendanceCount` because admission is a judgement call: the admin
 * needs both who has waited longest and who has actually been around.
 */
export function useMembershipInterest(params?: ListMembershipInterestQuery) {
  return useQuery({
    queryKey: [KEY, 'interest', params],
    queryFn: async () => {
      const res = await api.membership.interest.list(params);
      return res.data!;
    },
  });
}

/** The caller's own progress. Never gated, so it is always safe to call. */
export function useMyMembership() {
  return useQuery({
    queryKey: [KEY, 'me'],
    queryFn: async () => {
      const res = await api.membership.me();
      return res.data!;
    },
  });
}

/**
 * Champion's / admin's branch view — waitlist + enrolled members for the
 * branches they cover. Gated in the API (403 for non-champions), so opt in
 * with `enabled` on the caller's side rather than firing for everyone.
 */
export function useMembershipBranchView(
  enabled: boolean = true,
  params?: MembershipBranchViewParams,
) {
  return useQuery({
    queryKey: [KEY, 'branch-view', params],
    queryFn: async () => {
      const res = await api.membership.branchView(params);
      return res.data!;
    },
    enabled,
  });
}

// ── Mutations ─────────────────────────────────────────────────────────────

function useInvalidate() {
  const qc = useQueryClient();
  return () => qc.invalidateQueries({ queryKey: [KEY] });
}

export function useCreateCohort() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: CreateMembershipCohortRequest) =>
      (await api.membership.cohorts.create(data)).data!,
    onSuccess: invalidate,
  });
}

export function useUpdateCohort(id: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: UpdateMembershipCohortRequest) =>
      (await api.membership.cohorts.update(id, data)).data!,
    onSuccess: invalidate,
  });
}

export function useArchiveCohort() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: string) => (await api.membership.cohorts.archive(id)).data!,
    onSuccess: invalidate,
  });
}

export function useSaveSession(cohortId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: UpsertMembershipSessionRequest) =>
      (await api.membership.cohorts.saveSession(cohortId, data)).data!,
    onSuccess: invalidate,
  });
}

/**
 * Express interest. The caller's own action, gated on nothing.
 *
 * Enrolment is NOT self-service: this only joins the pool. An admin admits
 * from the pool into a cohort.
 */
export function useExpressInterest() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (
      data: {
        preferredClassDay?: MembershipClassDay;
        startedAttendingOn?: string;
        attendsAnotherChurch?: boolean;
      } = {},
    ) => (await api.membership.interest.express(data)).data!,
    onSuccess: invalidate,
  });
}

/** Leave the pool. Terminal — re-joining later starts a fresh wait. */
export function useWithdrawInterest() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async () => (await api.membership.interest.withdraw()).data!,
    onSuccess: invalidate,
  });
}

/** Admit people from the pool into a cohort. The only way in. */
export function useAdmitMembers(cohortId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: AdmitMembersRequest) =>
      (await api.membership.cohorts.admit(cohortId, data)).data!,
    onSuccess: invalidate,
  });
}

/** One write for the whole register: attendance plus homework and quiz. */
export function useSaveSessionRecords(sessionId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: SaveMembershipSessionRecordsRequest) =>
      (await api.membership.sessions.saveRecords(sessionId, data)).data!,
    onSuccess: invalidate,
  });
}

export function useRecordFinalTest() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: RecordFinalTestRequest) =>
      (await api.membership.recordFinalTest(data)).data!,
    onSuccess: invalidate,
  });
}

export function useRecordInduction(cohortId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: RecordInductionRequest) =>
      (await api.membership.cohorts.recordInduction(cohortId, data)).data!,
    onSuccess: invalidate,
  });
}

export function useGraduateMembers(cohortId: string) {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: GraduateMembersRequest) =>
      (await api.membership.cohorts.graduate(cohortId, data)).data!,
    onSuccess: invalidate,
  });
}

export function useWithdrawEnrollment() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (args: {
      enrollmentId: string;
      data: WithdrawMembershipEnrollmentRequest;
    }) => (await api.membership.enrollments.withdraw(args.enrollmentId, args.data)).data!,
    onSuccess: invalidate,
  });
}
