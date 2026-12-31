'use client';

import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { api } from '@/lib/api';
import type {
  ServiceListParams,
  RosterParams,
  CreateServiceRequest,
  UpdateServiceRequest,
  RecordServiceAttendanceRequest,
  AttendanceTrendsParams,
  MissingMembersParams,
  BranchAttendanceParams,
  AttendanceSummaryParams,
  CohortDiffRequest,
  AttendanceHeatmapParams,
  FrequencyBucketParams,
  FirstTimeReturningParams,
  PageParams,
  ServiceAttendanceStatus,
} from '@kairos/types';

// ── Service queries ────────────────────────────────────────

export function useServices(params?: ServiceListParams) {
  return useQuery({
    queryKey: ['attendance', 'services', params],
    queryFn: async () => {
      const res = await api.attendance.listServices(params);
      return res.data!;
    },
  });
}

export function useService(id: string) {
  return useQuery({
    queryKey: ['attendance', 'service', id],
    queryFn: async () => {
      const res = await api.attendance.getService(id);
      return res.data!;
    },
    enabled: !!id,
  });
}

export function useServiceRoster(
  serviceId: string,
  params?: RosterParams,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ['attendance', 'roster', serviceId, params],
    queryFn: async () => {
      const res = await api.attendance.roster(serviceId, params);
      return res.data!;
    },
    enabled: (options?.enabled ?? true) && !!serviceId,
  });
}

/** How much of the roll the check-in desk fetches at a time. */
const ROSTER_PAGE_SIZE = 50;

/**
 * The roll, a page at a time, appended rather than replaced.
 *
 * `useServiceRoster` returns one page and the desk asked for 50 with no way
 * to reach row 51, so a branch with more than 50 active members could not be
 * fully checked in from the web at all.
 *
 * Appending matters here rather than being a preference: the panel holds
 * unsaved marks keyed by member and saves them in one go, so an usher
 * sweeping the roll must not have earlier rows swapped out from under them.
 */
export function useServiceRosterPages(
  serviceId: string,
  params?: { search?: string; limit?: number },
) {
  const limit = params?.limit ?? ROSTER_PAGE_SIZE;
  const search = params?.search;
  return useInfiniteQuery({
    // `search` is in the key, so typing starts a fresh set of pages instead
    // of appending matches to the unsearched roll.
    queryKey: ['attendance', 'roster', serviceId, { search, limit }],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.attendance.roster(serviceId, {
        page: pageParam,
        limit,
        ...(search ? { search } : {}),
      });
      return res.data!;
    },
    getNextPageParam: (last) =>
      last.meta.page < last.meta.totalPages ? last.meta.page + 1 : undefined,
    enabled: !!serviceId,
  });
}

/**
 * One page of a service's register, with the status tally for the whole
 * service on `summary`. The tally is deliberately not derived from the rows,
 * which would describe the page rather than the service.
 */
export function useServiceAttendance(
  serviceId: string,
  params?: PageParams & { status?: ServiceAttendanceStatus },
) {
  return useQuery({
    queryKey: ['attendance', 'records', serviceId, params],
    queryFn: async () => {
      const res = await api.attendance.listAttendance(serviceId, params);
      return res.data!;
    },
    enabled: !!serviceId,
  });
}

// ── Report queries ─────────────────────────────────────────

export function useAttendanceTrends(params?: AttendanceTrendsParams) {
  return useQuery({
    queryKey: ['attendance', 'trends', params],
    queryFn: async () => {
      const res = await api.attendance.trends(params);
      return res.data!;
    },
  });
}

export function useMissingMembers(params?: MissingMembersParams) {
  return useQuery({
    queryKey: ['attendance', 'missing-members', params],
    queryFn: async () => {
      const res = await api.attendance.missingMembers(params);
      return res.data!;
    },
  });
}

export function useAttendanceByBranch(params?: BranchAttendanceParams) {
  return useQuery({
    queryKey: ['attendance', 'by-branch', params],
    queryFn: async () => {
      const res = await api.attendance.byBranch(params);
      return res.data!;
    },
  });
}

export function useAttendanceHeatmap(
  params: AttendanceHeatmapParams | undefined,
  options?: { enabled?: boolean },
) {
  return useQuery({
    queryKey: ['attendance', 'heatmap', params],
    queryFn: async () => {
      const res = await api.attendance.heatmap(params!);
      return res.data!;
    },
    enabled: (options?.enabled ?? true) && !!params?.branchId,
  });
}

export function useFrequencyBuckets(params?: FrequencyBucketParams) {
  return useQuery({
    queryKey: ['attendance', 'frequency-buckets', params],
    queryFn: async () => {
      const res = await api.attendance.frequencyBuckets(params);
      return res.data!;
    },
  });
}

export function useFirstTimeReturning(params?: FirstTimeReturningParams) {
  return useQuery({
    queryKey: ['attendance', 'first-time-returning', params],
    queryFn: async () => {
      const res = await api.attendance.firstTimeReturning(params);
      return res.data!;
    },
  });
}

export function useAttendanceSummary(params?: AttendanceSummaryParams) {
  return useQuery({
    queryKey: ['attendance', 'summary', params],
    queryFn: async () => {
      const res = await api.attendance.summary(params);
      return res.data!;
    },
  });
}

// ── Service mutations ──────────────────────────────────────

export function useCreateService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateServiceRequest) => {
      const res = await api.attendance.createService(data);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance', 'services'] }),
  });
}

export function useUpdateService(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: UpdateServiceRequest) => {
      const res = await api.attendance.updateService(id, data);
      return res.data!;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance', 'services'] });
      qc.invalidateQueries({ queryKey: ['attendance', 'service', id] });
    },
  });
}

export function useDeleteService() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.attendance.deleteService(id);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['attendance', 'services'] }),
  });
}

export function useRecordAttendance(serviceId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: RecordServiceAttendanceRequest) => {
      const res = await api.attendance.recordAttendance(serviceId, data);
      return res.data!;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance', 'roster', serviceId] });
      qc.invalidateQueries({ queryKey: ['attendance', 'service', serviceId] });
      qc.invalidateQueries({ queryKey: ['attendance', 'records', serviceId] });
    },
  });
}

// ── Caller capability (drives UI gating: list page CTAs, /new route guard, [id] CheckInPanel) ──

export function useCanRecordAttendance(params?: { branchId?: string }) {
  return useQuery({
    queryKey: ['attendance', 'me', 'can-record', params],
    queryFn: async () => {
      const res = await api.attendance.canRecord(params);
      return res.data!;
    },
    staleTime: 60_000,
  });
}

// ── Cohort comparison (set-diff between 2 service selections) ──

export function useCohortDiff() {
  return useMutation({
    mutationFn: async (data: CohortDiffRequest) => {
      const res = await api.attendance.cohortDiff(data);
      return res.data!;
    },
  });
}

// ── Member self-check-in (honour system + rotating QR) ────

export function useSelfCheckInCandidates() {
  return useQuery({
    queryKey: ['attendance', 'self-check-in', 'candidates'],
    queryFn: async () => {
      const res = await api.attendance.selfCheckInCandidates();
      return res.data ?? [];
    },
    // Poll every 60s while mounted so a window that opens mid-view flips to
    // "open" without needing a manual refresh — mirrors the mobile tab.
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
}

export function useSelfCheckInQr() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: { serviceId: string; token: string }) => {
      const res = await api.attendance.selfCheckInQr(params);
      return res.data!;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance', 'self-check-in', 'candidates'] });
      qc.invalidateQueries({ queryKey: ['attendance', 'me'] });
    },
  });
}

/**
 * Admin-desk QR token — polls every 30s to keep the on-screen QR fresh. Only
 * useful on the admin QR display page; do NOT surface elsewhere (endpoint is
 * capability-gated so a plain member will 403 anyway).
 */
export function useQrToken(serviceId: string | null | undefined) {
  return useQuery({
    queryKey: ['attendance', 'qr-token', serviceId],
    queryFn: async () => {
      const res = await api.attendance.getQrToken(serviceId!);
      return res.data!;
    },
    enabled: !!serviceId,
    refetchInterval: 30_000,
    staleTime: 0,
  });
}

// ── Caller's personal attendance snapshot (/me/attendance, dashboard card) ──

export function useMyAttendance(params?: { weeks?: number }) {
  return useQuery({
    queryKey: ['attendance', 'me', 'snapshot', params],
    queryFn: async () => {
      const res = await api.attendance.mine(params);
      return res.data!;
    },
    staleTime: 60_000,
  });
}

// ── Department service-attendance report (Phase 4a) ───────

export function useDepartmentAttendance(branchDeptId: string, params?: { weeks?: number }, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['attendance', 'department', branchDeptId, params],
    queryFn: async () => {
      const res = await api.attendance.departmentReport(branchDeptId, params);
      return res.data!;
    },
    enabled: (options?.enabled ?? true) && !!branchDeptId,
    staleTime: 60_000,
  });
}

// ── Fellowship service+meeting attendance (Phase 4b) ──────

export function useFellowshipAttendance(fellowshipId: string, params?: { weeks?: number }, options?: { enabled?: boolean }) {
  return useQuery({
    queryKey: ['attendance', 'fellowship', fellowshipId, params],
    queryFn: async () => {
      const res = await api.attendance.fellowshipReport(fellowshipId, params);
      return res.data!;
    },
    enabled: (options?.enabled ?? true) && !!fellowshipId,
    staleTime: 60_000,
  });
}
