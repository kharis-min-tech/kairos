import { useEffect, useMemo } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  FlatList,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  FilterBar,
  FilterGroup,
  FilterRow,
  FilterSheet,
  PickerSheet,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type { BranchDepartmentWithDetails } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import { useCapabilities } from '@/lib/capabilities';
import { summarise, useFilterSheets, useListFilters } from '@/lib/list-filters';
import {
  ALL_BRANCHES,
  BranchFilterRow,
  BranchPickerSheet,
  resolveBranchParam,
  useBranchOptions,
} from '@/components/branch-filter';

const PAGE_SIZE = 25;


// Same rule as the fellowships directory: one branch at a time, chosen by
// the caller, and the whole church only for a global admin.
const DEFAULT_FILTERS = {
  /** `null` is the caller's own branch; `ALL_BRANCHES` is admin-only. */
  branchId: null as string | null,
  departmentId: null as string | null,
};

export default function DepartmentsDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const homeBranchId = user?.homeBranchId ?? undefined;
  const caps = useCapabilities();
  // Same gate as fellowships create — needs branch-write authority on the
  // caller's home branch (system admins pass unconditionally).
  const canCreateDepartment =
    caps.systemRole === 'admin' || (!!homeBranchId && caps.has('branch:write', { kind: 'branch', id: homeBranchId }));

  // Only a global admin may widen either directory past their own branch.
  const canSeeAllBranches = caps.systemRole === 'admin';

  const { search, setSearch, debouncedSearch, filters, setFilter, clear, activeCount } =
    useListFilters('departments', DEFAULT_FILTERS, { debounceMs: 250 });
  const sheets = useFilterSheets<'branch' | 'department'>();

  // `resolveBranchParam` holds the capability check, so a stored
  // ALL_BRANCHES cannot widen a request for someone who may not make one.
  //
  // `activeBranchId` and not `homeBranchId`: the server accepts the branches
  // the caller's TOKEN reaches, and a member visiting their secondary branch
  // has a token naming that branch. Defaulting to their home branch asked for
  // one the server had not granted them from there, and 403'd the directory.
  //
  // `nameOf` comes from the same hook, because the bar must name the branch
  // rather than say a filter is on: a bar reading "1 filter" over someone
  // else's branch is the thing the summary exists to prevent.
  const { nameOf: branchNameOf, activeBranchId } = useBranchOptions({
    includeAll: canSeeAllBranches,
  });
  const branchIdParam = resolveBranchParam(filters.branchId, activeBranchId, canSeeAllBranches);
  const branchSummary = filters.branchId ? branchNameOf(filters.branchId) : null;

  // And put the store back in step, so the Filters badge cannot count a
  // scope that is not in force and offers nothing to clear.
  useEffect(() => {
    if (!canSeeAllBranches && filters.branchId === ALL_BRANCHES) {
      setFilter('branchId', null);
    }
  }, [canSeeAllBranches, filters.branchId, setFilter]);

  const globalDepts = useQuery({
    queryKey: ['departments', 'listGlobal'],
    queryFn: async () => (await api.departments.listGlobal()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });

  const list = useInfiniteQuery({
    queryKey: [
      'departments',
      'list-infinite',
      { branchId: branchIdParam, departmentId: filters.departmentId },
    ],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.departments.list({
        branchId: branchIdParam,
        departmentId: filters.departmentId ?? undefined,
        page: pageParam,
        limit: PAGE_SIZE,
      });
      return res.data!;
    },
    getNextPageParam: (last) => {
      const page = last.meta?.page ?? 1;
      const totalPages = last.meta?.totalPages ?? 1;
      return page < totalPages ? page + 1 : undefined;
    },
  });

  const deptOptions = useMemo(
    () =>
      (globalDepts.data ?? []).map((d) => ({
        id: d.id,
        label: d.departmentName,
        meta: d.description ?? null,
      })),
    [globalDepts.data],
  );
  const selectedDeptName =
    deptOptions.find((o) => o.id === filters.departmentId)?.label ?? null;

  const rows = useMemo(
    () => (list.data?.pages ?? []).flatMap((p) => p.data as BranchDepartmentWithDetails[]),
    [list.data],
  );

  // The list endpoint has no server-side search, so the needle is lowered
  // here: `useListFilters` trims the term but deliberately does not alter it.
  const needle = debouncedSearch.toLowerCase();
  const filtered = useMemo(() => {
    if (!needle) return rows;
    return rows.filter((r) => {
      const hay = `${r.departmentName} ${r.branchName ?? ''} ${r.description ?? ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [rows, needle]);

  const total = list.data?.pages[0]?.meta?.total ?? rows.length;
  const showEmpty = !list.isLoading && filtered.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Departments</Text>
        {canCreateDepartment ? (
          <Pressable
            onPress={() => router.push('/departments/new')}
            hitSlop={8}
            testID="new-department-btn"
            accessibilityLabel="New department"
          >
            <Plus color={c.primary} size={22} strokeWidth={1.5} />
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      <View style={styles.controlsBlock}>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search departments"
          activeCount={activeCount}
          activeSummary={summarise(
            branchSummary,
            selectedDeptName,
          )}
          onOpenFilters={sheets.openFilters}
          onClear={clear}
        />
      </View>

      <FilterSheet
        open={sheets.isFilters}
        onClose={sheets.close}
        onClearAll={activeCount > 0 ? clear : undefined}
        resultCount={list.isLoading ? null : filtered.length}
        resultNoun={{ one: 'department', many: 'departments' }}
      >
        <BranchFilterRow
          value={filters.branchId}
          onPress={() => sheets.drillTo('branch')}
          includeAll={canSeeAllBranches}
        />

        <FilterGroup label="Department">
          <FilterRow
            label="Department"
            value={selectedDeptName ?? 'Any'}
            active={!!filters.departmentId}
            onPress={() => sheets.drillTo('department')}
            testID="filter-department"
          />
        </FilterGroup>
      </FilterSheet>

      <BranchPickerSheet
        open={sheets.isOpen('branch')}
        value={filters.branchId}
        onChange={(id) => setFilter('branchId', id)}
        onClose={sheets.back}
        includeAll={canSeeAllBranches}
      />

      <PickerSheet
        open={sheets.isOpen('department')}
        onClose={sheets.back}
        title="Department"
        options={deptOptions}
        selectedIds={filters.departmentId ? [filters.departmentId] : []}
        onChange={(ids) => setFilter('departmentId', ids[0] ?? null)}
        searchable
        searchPlaceholder="Search departments"
        loading={globalDepts.isLoading}
        emptyMessage="No departments to choose from."
        testID="department-picker"
      />

      <FlatList
        data={filtered}
        keyExtractor={(d) => d.id}
        contentContainerStyle={styles.container}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={10}
        removeClippedSubviews
        onEndReached={() => {
          if (list.hasNextPage && !list.isFetchingNextPage) {
            list.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={list.isRefetching}
            onRefresh={() => list.refetch()}
            tintColor={c.primary}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: spacing.md }}>
            {list.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />
            ) : null}

            {list.isError ? (
              <Card padding="md">
                <Text style={styles.errorLine}>
                  Couldn&apos;t load departments:{' '}
                  {list.error instanceof Error ? list.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}

            {filtered.length > 0 ? (
              <Text style={styles.countLabel}>
                {filtered.length}
                {filtered.length < total ? ` of ${total}` : ''}{' '}
                {filtered.length === 1 ? 'department' : 'departments'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No departments found"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}". Try a different search term.`
                    : activeCount > 0
                      ? 'No departments match these filters. Clear them to see the rest.'
                      : 'No departments in this branch yet. Tap + to create one.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: d }) => (
          <Pressable onPress={() => router.push(`/departments/${d.id}`)} style={styles.rowWrap}>
            <Card padding="md" style={styles.rowCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {d.departmentName}
                </Text>
                <View style={styles.rowMetaLine}>
                  {d.branchName ? (
                    <Text style={styles.rowMeta} numberOfLines={1}>
                      {d.branchName}
                    </Text>
                  ) : null}
                  {typeof d.memberCount === 'number' ? (
                    <Badge label={`${d.memberCount} members`} variant="neutral" size="sm" />
                  ) : null}
                  {d.pendingJoinRequestCount ? (
                    <Badge
                      label={`${d.pendingJoinRequestCount} pending`}
                      variant="gold"
                      size="sm"
                    />
                  ) : null}
                </View>
                {d.leadFirstName ? (
                  <Text style={styles.rowSubMeta} numberOfLines={1}>
                    Lead: {d.leadFirstName} {d.leadLastName ?? ''}
                  </Text>
                ) : null}
              </View>
              <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
            </Card>
          </Pressable>
        )}
        ListFooterComponent={
          list.isFetchingNextPage ? (
            <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.md }} />
          ) : list.hasNextPage ? (
            <View style={{ height: spacing.md }} />
          ) : filtered.length > 0 ? (
            <Text style={styles.endOfList}>End of list</Text>
          ) : null
        }
      />
    </SafeAreaView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { ...typography.cardTitle, color: c.ink },
  controlsBlock: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: spacing.sm,
  },
  container: {
    padding: spacing.lg,
    paddingTop: 0,
    paddingBottom: spacing.xxl,
  },
  countLabel: {
    ...typography.meta,
    color: c.inkMuted,
    paddingHorizontal: spacing.xs,
  },
  rowWrap: {
    marginBottom: spacing.sm,
  },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowName: {
    ...typography.body,
    color: c.ink,
    fontWeight: '600',
  },
  rowMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  rowMeta: {
    ...typography.meta,
    color: c.inkMuted,
  },
  rowSubMeta: {
    ...typography.meta,
    color: c.inkFaded,
  },
  errorLine: {
    ...typography.body,
    color: c.danger,
  },
  endOfList: {
    ...typography.meta,
    color: c.inkFaded,
    textAlign: 'center',
    marginTop: spacing.md,
  },
});
}

