'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateBranchFollowupRequest,
  DueFollowupRow,
  FollowupQueueRow,
  UpdateBranchFollowupRequest,
} from '@kairos/types';
import { api } from '@/lib/api';

/**
 * `enabled` on all three: the queues need `branch:write` and the Follow-ups
 * page is now reachable by a member who has none, because an assignee's own
 * list lives there. Firing them anyway would put three 403s in the console on
 * every visit by an ordinary member.
 */
export interface FollowupQueueParams {
  branchId?: string;
  limit?: number;
}

/**
 * First-timers nobody has contacted yet — a welcome motion on a short clock.
 * Deliberately separate from the drift queue below: same record type, very
 * different urgency.
 */
export function useFirstTimerQueue(params?: FollowupQueueParams, enabled = true) {
  return useQuery<FollowupQueueRow[]>({
    queryKey: ['followups', 'queue', 'first-timers', params],
    queryFn: async () => (await api.followups.firstTimerQueue(params)).data ?? [],
    enabled,
  });
}

/** Members in no fellowship and no department — a retention motion. */
export function useNoGroupQueue(params?: FollowupQueueParams, enabled = true) {
  return useQuery<FollowupQueueRow[]>({
    queryKey: ['followups', 'queue', 'no-group', params],
    queryFn: async () => (await api.followups.noGroupQueue(params)).data ?? [],
    enabled,
  });
}

/** Follow-ups whose next contact date has come due, across every context. */
export function useDueFollowups(params?: FollowupQueueParams, enabled = true) {
  return useQuery<DueFollowupRow[]>({
    queryKey: ['followups', 'due', params],
    queryFn: async () => (await api.followups.due(params)).data ?? [],
    enabled,
  });
}

/**
 * Log a pastoral follow-up: the branch context, the one everybody has.
 *
 * The route existed and was validated and nothing called it, so the three
 * queues listed people needing contact and nothing could record that contact
 * had happened. The control lives on the member's page (09/12/2026) rather
 * than only inside a queue, so you can log on anybody.
 *
 * Invalidating the member's history is the point of the mutation: that
 * timeline already unions all three contexts, so a pastoral row appears in it
 * the moment this lands.
 */
export function useCreateBranchFollowup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: CreateBranchFollowupRequest) =>
      (await api.followups.createBranchFollowup(data)).data!,
    onSuccess: (_row, vars) => {
      qc.invalidateQueries({ queryKey: ['members', vars.memberId, 'followups'] });
      qc.invalidateQueries({ queryKey: ['followups'] });
    },
  });
}

/**
 * Correct one. There is no delete counterpart and there will not be one:
 * follow-ups are corrected, never destroyed (12/12/2026).
 */
export function useUpdateBranchFollowup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      followupId,
      memberId: _memberId,
      data,
    }: {
      followupId: string;
      /** Only so the right member's timeline can be invalidated. */
      memberId: string;
      data: UpdateBranchFollowupRequest;
    }) => (await api.followups.updateBranchFollowup(followupId, data)).data!,
    onSuccess: (_row, vars) => {
      qc.invalidateQueries({ queryKey: ['members', vars.memberId, 'followups'] });
      qc.invalidateQueries({ queryKey: ['followups'] });
    },
  });
}
