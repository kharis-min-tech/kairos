'use client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '@/lib/api';
import type { BackfillClass } from '@kairos/types';

/**
 * The onboarding backfill. See `apps/api/src/backfill/schemas.ts` for why this
 * exists and why it is not the ongoing path.
 */

export function useBackfillCandidates(params: {
  branchId: string;
  class: BackfillClass;
  search?: string;
  page?: number;
  limit?: number;
}) {
  return useQuery({
    queryKey: ['backfill-candidates', params],
    queryFn: async () => (await api.backfill.candidates(params)).data!,
    enabled: !!params.branchId,
    // The tick-list shows what each person already has, and ticking writes
    // exactly that. Keeping the previous page on screen while the next loads
    // stops the list collapsing to a spinner on every page change.
    placeholderData: (prev) => prev,
  });
}

export function useMatchBackfillLines() {
  return useMutation({
    mutationFn: async (body: { branchId: string; class: BackfillClass; lines: string[] }) =>
      (await api.backfill.match(body)).data!,
  });
}

export function useRecordBackfill() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: {
      branchId: string;
      class: BackfillClass;
      memberIds: string[];
      completedAt: string | null;
    }) => (await api.backfill.record(body)).data!,
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['backfill-candidates'] });
      // Recording a completion changes who counts as a Member, so the
      // directory and the member detail pages are stale too.
      qc.invalidateQueries({ queryKey: ['members'] });
    },
  });
}
