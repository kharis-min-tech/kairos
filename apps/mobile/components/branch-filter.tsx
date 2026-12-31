import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';
import { FilterRow, PickerSheet, type PickerOption } from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import { activeBranchIdOrNull } from '@kairos/types';

/**
 * The sentinel for the whole church, offered to global admins only.
 *
 * A uuid is never this, so it cannot collide with a real branch id, and
 * `resolveBranchParam` is the only place that turns it into a request.
 */
export const ALL_BRANCHES = 'all-branches';

/**
 * The branch id to send as `?branchId=`, or `undefined` for every branch.
 *
 * The capability check lives in here rather than at each call site, so a
 * stored `ALL_BRANCHES` cannot widen a request for someone who may not make
 * one. `undefined` is returned only for a caller who may actually have it.
 *
 * `activeBranchId`, never `homeBranchId`. See `useBranchOptions`: passing the
 * home branch here 403'd every member who was visiting their secondary
 * branch, because the server builds the branches it will accept from the
 * token, which names the branch they are AT.
 */
export function resolveBranchParam(
  choice: string | null,
  activeBranchId: string | null | undefined,
  canSeeAllBranches: boolean,
): string | undefined {
  if (choice === ALL_BRANCHES) {
    return canSeeAllBranches ? undefined : (activeBranchId ?? undefined);
  }
  return choice ?? activeBranchId ?? undefined;
}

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
 * There is no "All branches" entry unless `includeAll` asks for one, and only
 * a global admin should ask. For a grant-holder "all" would either be a lie or
 * would mean "the two I hold", which is better said by naming them. Pooling
 * those two into one unlabelled list is what this picker replaced.
 */
export function useBranchOptions({ includeAll = false }: { includeAll?: boolean } = {}) {
  const user = useAuthStore((s) => s.user);
  const homeBranchId = user?.homeBranchId ?? null;
  const secondaryBranchId = user?.secondaryBranchId ?? null;

  /**
   * The branch the server binds when we send none, and so the one this
   * filter defaults to.
   *
   * The same rule the API derives the token from, imported rather than
   * restated: a member visiting their secondary branch is AT that branch.
   * Defaulting to the profile's home branch instead is what made both
   * directories 403 for anyone on a visit. They asked for Bristol while
   * standing in Chatham, and the server, correctly, had never granted them
   * Bristol from there.
   */
  const activeBranchId = activeBranchIdOrNull(user);

  // Same key and same fetch as the branch directory, so this costs nothing
  // on a screen the user has already visited.
  const branches = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: async () => (await api.branches.list()).data ?? [],
  });

  const options: PickerOption[] = useMemo(() => {
    /**
     * Where you are, then where you belong, then everywhere a grant reaches.
     *
     * The branch you are AT leads because it is what the filter defaults to,
     * so the list opens on the row that is already in effect. For the great
     * majority these first two ranks are the same branch and the ordering
     * question does not arise.
     *
     * A rank rather than a comparator full of early returns: two special
     * elements cannot be expressed by "-1 if it is the special one" without
     * the comparator contradicting itself on the pair of them.
     */
    const rank = (id: string) => (id === activeBranchId ? 0 : id === homeBranchId ? 1 : 2);
    const rows = [...(branches.data ?? [])];
    rows.sort(
      (a, b) =>
        rank(a.id) - rank(b.id) || a.branchName.localeCompare(b.branchName, 'en-GB'),
    );
    const named: PickerOption[] = rows.map((b) => ({
      id: b.id,
      label: b.branchName,
      meta:
        b.id === homeBranchId
          ? b.id === activeBranchId
            ? 'Your branch'
            : 'Your branch, while you are away'
          : b.id === secondaryBranchId
            ? 'Where you are now'
            : 'Granted to you',
    }));
    if (!includeAll) return named;
    return [
      { id: ALL_BRANCHES, label: 'All branches', meta: 'Every branch in the church' },
      ...named,
    ];
  }, [branches.data, homeBranchId, secondaryBranchId, activeBranchId, includeAll]);

  return {
    options,
    loading: branches.isLoading,
    /** Order the list by. For what to SEND or default to, use `activeBranchId`. */
    homeBranchId,
    activeBranchId,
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
  /**
   * Selected branch id. `null` means the caller's own branch, and
   * `ALL_BRANCHES` the whole church.
   */
  value: string | null;
  onPress: () => void;
  /** Offer "All branches". Pass `caps.systemRole === 'admin'` and nothing else. */
  includeAll?: boolean;
}

/** The Branch row inside a filter sheet. Renders nothing for a one-branch member. */
export function BranchFilterRow({ value, onPress, includeAll = false }: BranchFilterRowProps) {
  const { visible, nameOf, activeBranchId } = useBranchOptions({ includeAll });
  if (!visible) return null;

  const effective = value ?? activeBranchId;
  return (
    <FilterRow
      label="Branch"
      value={nameOf(effective) ?? 'Your branch'}
      onPress={onPress}
      active={value !== null && value !== activeBranchId}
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
  /** Offer "All branches". Pass `caps.systemRole === 'admin'` and nothing else. */
  includeAll?: boolean;
}

/** The picker the row opens. Renders nothing for a one-branch member. */
export function BranchPickerSheet({
  open,
  value,
  onChange,
  onClose,
  includeAll = false,
}: BranchPickerSheetProps) {
  const { options, loading, visible, activeBranchId } = useBranchOptions({ includeAll });
  if (!visible) return null;

  const effective = value ?? activeBranchId;
  return (
    <PickerSheet
      open={open}
      onClose={onClose}
      title="Branch"
      subtitle={
        includeAll
          ? 'Every branch, or one at a time.'
          : 'Your branch, and any a grant reaches.'
      }
      options={options}
      selectedIds={effective ? [effective] : []}
      onChange={(ids) => {
        const next = ids[0];
        if (next) onChange(next === activeBranchId ? null : next);
      }}
      loading={loading}
      testID="branch-picker"
    />
  );
}