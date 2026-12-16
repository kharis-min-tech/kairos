'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssignFollowupRequest,
  FollowupAssignmentQueueParams,
  FollowupAssignmentQueueRow,
  MeFollowupItem,
} from '@kairos/types';
import { api } from '@/lib/api';

/**
 * Who follows up whom.
 *
 * Being assigned a person is what confers the right to follow them up (ruled
 * 09/12/2026), so these three hooks are the only way that right is granted or
 * withdrawn from the web app.
 *
 * Every mutation invalidates `['followups']` as well as the queue, because an
 * assignment changes what the assignee's own list contains and the two are
 * different cache entries.
 */

/**
 * The assigner's queue for one context: everybody the group is responsible
 * for, each with who holds them.
 *
 * `enabled` is a parameter rather than derived, because the control that uses
 * it sits inside a tab panel and mounting the query behind a tab nobody has
 * opened costs a request per group page.
 */
export function useFollowupAssignmentQueue(
  params: FollowupAssignmentQueueParams,
  enabled = true,
) {
  return useQuery<FollowupAssignmentQueueRow[]>({
    queryKey: ['followups', 'assignments', params],
    queryFn: async () => (await api.followups.assignments.queue(params)).data ?? [],
    enabled,
  });
}

export function useAssignFollowup() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (data: AssignFollowupRequest) =>
      (await api.followups.assignments.assign(data)).data!,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['followups'] });
      qc.invalidateQueries({ queryKey: ['me', 'followups'] });
    },
  });
}

/**
 * End an assignment. `end`, not `remove`: the row stays with its
 * `endedReason`, so a handoff can be told from a deliberate unassignment
 * afterwards.
 */
export function useEndFollowupAssignment() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (assignmentId: string) =>
      (await api.followups.assignments.end(assignmentId)).data!,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['followups'] });
      qc.invalidateQueries({ queryKey: ['me', 'followups'] });
    },
  });
}

/**
 * Who may be given work in this context: the group's active roster, or for the
 * branch queue the branch's Follow-Up Team.
 *
 * The assign dialog filters this locally rather than searching the server,
 * because the eligible set is a group's membership and the dialog should show
 * it whole when the box is empty. **It does not page**, matching the queue
 * endpoint beside it, which loads the same roster: both are bounded by group
 * size rather than by table growth, so a department of fifty arrives in one
 * response and a department of five hundred would need both endpoints paging
 * together.
 */
export function useAssignmentCandidates(
  params: FollowupAssignmentQueueParams,
  enabled = true,
) {
  return useQuery({
    queryKey: ['followups', 'assignments', 'candidates', params],
    queryFn: async () => (await api.followups.assignments.candidates(params)).data ?? [],
    enabled,
  });
}

/**
 * The caller's own follow-up inbox, narrowed to the people assigned to them.
 *
 * Reads `/api/me/followups`, which is personal-scope on the server: an
 * assignee sees their own workload and never the branch's. Needs no
 * capability, which is the point — before the assignment model an ordinary
 * member had nothing to see here at all.
 */
export function useMyAssignedPeople() {
  return useQuery({
    queryKey: ['me', 'followups'],
    queryFn: async () => (await api.me.followups()).data ?? [],
    select: (items: MeFollowupItem[]) =>
      items.filter((i): i is Extract<MeFollowupItem, { kind: 'assigned_member' }> =>
        i.kind === 'assigned_member',
      ),
  });
}
