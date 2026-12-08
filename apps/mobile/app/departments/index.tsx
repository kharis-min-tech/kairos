import { useState } from 'react';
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
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type { BranchDepartmentWithDetails } from '@kairos/types';
import {
  DirectoryFilterGroup,
  DirectoryFilterOption,
  DirectoryFilterSheet,
} from '@/components/directory-filter-sheet';
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { directoryBranch, matchesDirectorySearch, useDirectoryPages, useDirectorySearch } from '@/lib/directory-search';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import { useCapabilities } from '@/lib/capabilities';

const PAGE_SIZE = 25;

type BranchScope = 'home' | 'all';
type Filters = { branchScope: BranchScope; type: string | null };
const DEFAULT_FILTERS: Filters = { branchScope: 'home', type: null };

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

  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<Filters | null>(null);
  const search = useDirectorySearch(searchInput);

  const currentBranchId = directoryBranch(user);
  const canChangeBranchScope = caps.systemRole === 'admin';
  const allBranches = canChangeBranchScope && filters.branchScope === 'all';
  const branchId = allBranches ? undefined : currentBranchId;

  const globalDepts = useQuery({
    queryKey: ['departments', 'listGlobal'],
    queryFn: async () => (await api.departments.listGlobal()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });
  const departmentTypes = globalDepts.data ?? [];
  const selectedType = departmentTypes.find((department) => department.id === filters.type);
  const activeFilters = [
    ...(allBranches ? [{
      label: 'All available branches',
      onRemove: () => setFilters((current) => ({ ...current, branchScope: 'home' })),
    }] : []),
    ...(filters.type ? [{
      label: selectedType?.departmentName ?? 'Department type',
      onRemove: () => setFilters((current) => ({ ...current, type: null })),
    }] : []),
  ];

  const { query: list, rows, searching, loadMore } = useDirectoryPages(
    ['departments', 'list-infinite', user?.id, { branchId, departmentId: filters.type }],
    async (page) => (await api.departments.list({
      branchId,
      departmentId: filters.type ?? undefined,
      page,
      limit: PAGE_SIZE,
    })).data!,
    !!search,
  );
  const filtered: BranchDepartmentWithDetails[] = rows.filter((department) =>
    matchesDirectorySearch(search, department.departmentName, department.branchName, department.description),
  );
  const total = search ? filtered.length : list.data?.pages[0]?.meta?.total ?? rows.length;
  const showEmpty = !list.isLoading && !list.isError && !searching && filtered.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Departments</Text>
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

      <DirectoryToolbar
        searchLabel="Search departments"
        value={searchInput}
        onChangeText={setSearchInput}
        scope={branchId ? 'My branch' : undefined}
        filters={activeFilters}
        expanded={draft !== null}
        onOpenFilters={() => setDraft(filters)}
      />
      <DirectoryFilterSheet
        visible={draft !== null}
        onClose={() => setDraft(null)}
        onReset={() => setDraft(DEFAULT_FILTERS)}
        onApply={() => {
          if (draft) setFilters(draft);
          setDraft(null);
        }}
      >
        {canChangeBranchScope ? (
          <DirectoryFilterGroup label="Branch">
            <DirectoryFilterOption
              label="My branch"
              selected={draft?.branchScope === 'home'}
              onPress={() => setDraft((current) => current && { ...current, branchScope: 'home' })}
            />
            <DirectoryFilterOption
              label="All available branches"
              selected={draft?.branchScope === 'all'}
              onPress={() => setDraft((current) => current && { ...current, branchScope: 'all' })}
            />
          </DirectoryFilterGroup>
        ) : null}
        <DirectoryFilterGroup label="Department type">
          <DirectoryFilterOption
            label="Any department"
            selected={draft?.type === null}
            onPress={() => setDraft((current) => current && { ...current, type: null })}
          />
          {departmentTypes.map((department) => (
            <DirectoryFilterOption
              key={department.id}
              label={department.departmentName}
              selected={draft?.type === department.id}
              onPress={() => setDraft((current) => current && { ...current, type: department.id })}
            />
          ))}
          {globalDepts.isLoading ? <Text style={styles.rowMeta}>Loading department types…</Text> : null}
          {globalDepts.isError ? (
            <Pressable accessibilityRole="button" onPress={() => void globalDepts.refetch()}>
              <Text style={styles.errorLine}>Couldn’t load department types. Try again.</Text>
            </Pressable>
          ) : null}
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>

      <FlatList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={filtered}
        keyExtractor={(d) => d.id}
        contentContainerStyle={styles.container}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={10}
        removeClippedSubviews
        onEndReached={loadMore}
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
            {list.isLoading || (searching && filtered.length === 0) ? (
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
                  search
                    ? `Nothing matched "${search}". Try a different query or clear filters.`
                    : 'No departments in this scope. Tap + to create one.'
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

