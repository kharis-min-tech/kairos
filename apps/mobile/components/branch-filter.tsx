import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FilterRow, PickerSheet, type PickerOption } from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';

/**
 * The branches this person may filter a list by: their own, and any a grant
 * reaches.
 *
 * `GET /api/branches` already answers exactly that question, so the picker
 * cannot offer a branch the server will refuse. The 11 pickers elsewhere in
 * the app that still read `/api/public/branches` offer every branch in the
 * church, which was cosmetic over-offer before the RBAC sweep and is a dead
 * end after it.
 *
 * There is no "All branches" entry, deliberately. A grant is effective only
 * where it was granted, so "all" would either be a lie or would mean "the two
 * I hold", which is better said by naming them.
 */
export function useBranchOptions() {
  const user = useAuthStore((s) => s.user);
  const homeBranchId = user?.homeBranchId ?? null;
  const secondaryBranchId = user?.secondaryBranchId ?? null;

  // Same key and same fetch as the branch directory, so this costs nothing
  // on a screen the user has already visited.
  const branches = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: async () => (await api.branches.list()).data ?? [],
  });

  const options: PickerOption[] = useMemo(() => {
    const rows = [...(branches.data ?? [])];
    rows.sort((a, b) => {
      // Your own branch first: it is the default and the one you want most.
      if (a.id === homeBranchId) return -1;
      if (b.id === homeBranchId) return 1;
      return a.branchName.localeCompare(b.branchName, 'en-GB');
    });
    return rows.map((b) => ({
      id: b.id,
      label: b.branchName,
      meta:
        b.id === homeBranchId
          ? 'Your branch'
          : b.id === secondaryBranchId
            ? 'Your second branch'
            : 'Granted to you',
    }));
  }, [branches.data, homeBranchId, secondaryBranchId]);

  return {
    options,
    loading: branches.isLoading,
    homeBranchId,
    /**
     * False for the great majority of members, who hold one branch and have
     * nothing to choose. A picker offering one option is noise.
     */
    visible: options.length > 1,
    nameOf: (branchId: string | null): string | null =>
      options.find((o) => o.id === branchId)?.label ?? null,
  };
}

interface BranchFilterRowProps {
  /** Selected branch id. `null` means the caller's own branch. */
  value: string | null;
  onPress: () => void;
}

/** The Branch row inside a filter sheet. Renders nothing for a one-branch member. */
export function BranchFilterRow({ value, onPress }: BranchFilterRowProps) {
  const { visible, nameOf, homeBranchId } = useBranchOptions();
  if (!visible) return null;

  const effective = value ?? homeBranchId;
  return (
    <FilterRow
      label="Branch"
      value={nameOf(effective) ?? 'Your branch'}
      onPress={onPress}
      active={value !== null && value !== homeBranchId}
      testID="branch-filter-row"
    />
  );
}

interface BranchPickerSheetProps {
  open: boolean;
  value: string | null;
  /**
   * Fires with `null` when the pick is the caller's own branch.
   *
   * Normalised here rather than in each screen, so "my own branch" has one
   * representation. Without it, picking your own branch from the list would
   * leave a branch id in state that equals the default, and the filter badge
   * would count a filter that changes nothing.
   */
  onChange: (branchId: string | null) => void;
  onClose: () => void;
}

/** The picker the row opens. Renders nothing for a one-branch member. */
export function BranchPickerSheet({ open, value, onChange, onClose }: BranchPickerSheetProps) {
  const { options, loading, visible, homeBranchId } = useBranchOptions();
  if (!visible) return null;

  const effective = value ?? homeBranchId;
  return (
    <PickerSheet
      open={open}
      onClose={onClose}
      title="Branch"
      subtitle="Your branch, and any a grant reaches."
      options={options}
      selectedIds={effective ? [effective] : []}
      onChange={(ids) => {
        const next = ids[0];
        if (next) onChange(next === homeBranchId ? null : next);
      }}
      loading={loading}
      testID="branch-picker"
    />
  );
}
