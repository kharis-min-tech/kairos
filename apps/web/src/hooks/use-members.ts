'use client';

import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { UpdateMemberRequest, ApproveMemberRequest, AssignRoleRequest, MemberListParams, CreateMemberRequest, UpsertHealthRecordRequest, LinkGuardianRequest } from '@kairos/types';

// ── Member queries ─────────────────────────────────────────

export function useMembers(params?: MemberListParams, enabled: boolean = true) {
  return useQuery({
    queryKey: ['members', params],
    queryFn: async () => {
      const res = await api.members.list(params);
      return res.data!;
    },
    enabled,
  });
}

export function useMember(id: string) {
  return useQuery({
    queryKey: ['members', id],
    queryFn: async () => {
      const res = await api.members.get(id);
      return res.data!;
    },
    enabled: !!id,
  });
}

export function useMyProfile() {
  return useQuery({
    queryKey: ['members', 'me'],
    queryFn: async () => {
      const res = await api.members.me();
      return res.data!;
    },
  });
}

/**
 * Unified follow-up timeline for a member — combines fellowship + department
 * followups, most-recent first. API 403s if caller is neither self nor a
 * branch:write leader for the member's home branch, so the caller must gate
 * `enabled` on capability before firing.
 */
export function useMemberFollowupHistory(id: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ['members', id, 'followups'],
    queryFn: async () => {
      const res = await api.members.followupHistory(id);
      return res.data!;
    },
    enabled: enabled && !!id,
  });
}

export function useUpdateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: UpdateMemberRequest }) => {
      const res = await api.members.update(id, data);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useApproveMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, data }: { id: string; data: ApproveMemberRequest }) => {
      const res = await api.members.approve(id, data);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useDeactivateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      await api.members.deactivate(id);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

/**
 * Clear a locked-out member's second factor. Admin only, server-side.
 *
 * No cache to invalidate: MFA state is not part of the member record the
 * directory shows, and the only reader of /mfa/status is the member
 * themselves, on their own device.
 */
export function useResetMemberMfa() {
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.members.resetMfa(id);
      return res.data!;
    },
  });
}

export function useReactivateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const res = await api.members.reactivate(id);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

// Task #33 P1: set or clear the membership-class certification.
//
// `completed` is the signal, `completedAt` only the date. `completed: true`
// with no date is the legitimate "they sat the class, nobody recorded when",
// which the onboarding backfill writes; `completed: false` clears it. A date
// alone used to mean both, so dropping it un-certified somebody. Branch-write
// gated server-side.
export function useSetMembershipClass() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      completed,
      completedAt,
    }: {
      id: string;
      completed: boolean;
      completedAt?: string | null;
    }) => {
      const res = await api.members.setMembershipClass(id, { completed, completedAt });
      return res.data!;
    },
    onSuccess: (_data, vars) => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['members', vars.id] });
    },
  });
}

export function useCreateMember() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateMemberRequest) => {
      const res = await api.members.create(data);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

// ── Member Health Record (minor safeguarding) ──────────────

/**
 * Fetches the safeguarding health record for a minor. Pass `enabled` as
 * `isMinor && !redacted` so the request is only made when the viewer has
 * safeguarding access — otherwise the API would 403.
 */
export function useMemberHealthRecord(id: string, enabled: boolean) {
  return useQuery({
    queryKey: ['members', id, 'health-record'],
    queryFn: async () => {
      const res = await api.members.getHealthRecord(id);
      return res.data ?? null;
    },
    enabled: !!id && enabled,
  });
}

export function useUpsertMemberHealthRecord(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: UpsertHealthRecordRequest) => {
      const res = await api.members.upsertHealthRecord(id, data);
      return res.data ?? null;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members', id, 'health-record'] });
      qc.invalidateQueries({ queryKey: ['members', id] });
    },
  });
}

// ── Safeguarding review ────────────────────────────────────

/**
 * Lists active minors whose guardian is missing ('none') or deactivated
 * ('inactive'), for safeguarding follow-up. The endpoint is gated server-side
 * to admin/pastor or a branch Safeguarding Lead — a viewer without access gets
 * a 403, which surfaces as `error`/`isError` so the page can render an access
 * state rather than an empty list.
 */
export function useUnguardedMinors(branchId?: string, params?: { page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['members', 'unguarded-minors', branchId ?? null, params ?? null],
    queryFn: async () => {
      const res = await api.members.listUnguardedMinors({
        ...(branchId ? { branchId } : {}),
        ...params,
      });
      return res.data!;
    },
  });
}

// Task #4 Phase B: dormant minors awaiting SG-Lead review.
export function useDormantMinors(branchId?: string, params?: { page?: number; limit?: number }) {
  return useQuery({
    queryKey: ['members', 'dormant-minors', branchId ?? null, params ?? null],
    queryFn: async () => {
      const res = await api.members.listDormantMinors({
        ...(branchId ? { branchId } : {}),
        ...params,
      });
      return res.data!;
    },
  });
}

export function useReviewMinor() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, decision }: { id: string; decision: 'active' | 'archived' }) => {
      const res = await api.members.reviewMinor(id, { decision });
      return res.data!;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members', 'dormant-minors'] });
      qc.invalidateQueries({ queryKey: ['members'] });
    },
  });
}

// ── Guardian links ─────────────────────────────────────────

/**
 * Who currently guards this member.
 *
 * `enabled` on the id AND on the caller wanting it, because this is a
 * safeguarding read: calling it for an adult member, or for a reader with no
 * safeguarding standing over the branch, is a 403 the screen has no use for.
 * Every caller already knows whether the member in front of it is a protected
 * minor, so the gate belongs at the call site rather than inside a `catch`.
 */
export function useMemberGuardians(memberId: string, enabled: boolean = true) {
  return useQuery({
    queryKey: ['members', memberId, 'guardians'],
    queryFn: async () => {
      const res = await api.members.guardians.list(memberId);
      return res.data!;
    },
    enabled: enabled && !!memberId,
  });
}

/**
 * Both mutations invalidate three keys, not one.
 *
 * Attaching or removing a guardian moves the child between queues as well as
 * changing their own record: the unguarded list is computed from exactly this
 * link, so leaving it stale means the row the reader just acted on is still
 * sitting there in red. `['members']` alone would not reach it, because the
 * queue's key carries its page.
 */
function guardianMutationKeys(qc: ReturnType<typeof useQueryClient>, memberId: string) {
  qc.invalidateQueries({ queryKey: ['members', memberId, 'guardians'] });
  qc.invalidateQueries({ queryKey: ['members', 'unguarded-minors'] });
  qc.invalidateQueries({ queryKey: ['members'] });
}

export function useAttachGuardian() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, data }: { memberId: string; data: LinkGuardianRequest }) => {
      const res = await api.members.guardians.attach(memberId, data);
      return res.data!;
    },
    onSuccess: (_data, { memberId }) => guardianMutationKeys(qc, memberId),
  });
}

export function useDetachGuardian() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      memberId,
      guardianMemberId,
    }: {
      memberId: string;
      guardianMemberId: string;
    }) => {
      await api.members.guardians.detach(memberId, guardianMemberId);
    },
    onSuccess: (_data, { memberId }) => guardianMutationKeys(qc, memberId),
  });
}

// ── Member Roles ───────────────────────────────────────────

export function useAllRoles() {
  return useQuery({
    queryKey: ['roles'],
    queryFn: async () => {
      const res = await api.members.roles.listAll();
      return res.data!;
    },
  });
}

export function useMemberRoles(memberId: string) {
  return useQuery({
    queryKey: ['members', memberId, 'roles'],
    queryFn: async () => {
      const res = await api.members.roles.list(memberId);
      return res.data!;
    },
    enabled: !!memberId,
  });
}

export function useAssignRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, data }: { memberId: string; data: AssignRoleRequest }) => {
      const res = await api.members.roles.assign(memberId, data);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useRemoveRole() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({ memberId, roleAssignmentId }: { memberId: string; roleAssignmentId: string }) => {
      await api.members.roles.remove(memberId, roleAssignmentId);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}

export function useSwitchActiveBranch() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (memberId: string) => {
      const res = await api.members.switchActiveBranch(memberId);
      return res.data!;
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: ['members'] }),
  });
}
