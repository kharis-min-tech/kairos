import { useMemo } from 'react';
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
import { ChevronLeft, ChevronRight, Plus, MapPin } from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  FilterBar,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { branchTypeLabel } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useCapabilities } from '@/lib/capabilities';
import { useListFilters } from '@/lib/list-filters';


export default function BranchesDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const caps = useCapabilities();
  // New branches are a cross-branch mutation — system admin only. Row edit
  // pressability is gated per-row on branch:write for that branch (falls
  // through for system admins).
  const canCreateBranch = caps.systemRole === 'admin';
  // Branches are searched, never filtered: there is one short list and no
  // dimension to narrow it by, so the bar carries no Filters button.
  const { search, setSearch, debouncedSearch, clear } = useListFilters(
    'branches',
    {},
    { debounceMs: 250 },
  );
  const needle = debouncedSearch.toLowerCase();

  const branches = useQuery({
    queryKey: ['branches', 'list'],
    queryFn: async () => (await api.branches.list()).data ?? [],
  });

  const filtered = useMemo(() => {
    const rows = branches.data ?? [];
    if (!needle) return rows;
    return rows.filter((r) => {
      const hay = `${r.branchName} ${r.regionName ?? ''} ${r.city ?? ''}`.toLowerCase();
      return hay.includes(needle);
    });
  }, [branches.data, needle]);

  const showEmpty = !branches.isLoading && filtered.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Branches</Text>
        {canCreateBranch ? (
          <Pressable
            onPress={() => router.push('/branches/new')}
            hitSlop={8}
            testID="new-branch-btn"
            accessibilityLabel="New branch"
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
          searchPlaceholder="Search branches"
          activeCount={0}
          onClear={clear}
        />
      </View>

      <FlatList
        data={filtered}
        keyExtractor={(b) => b.id}
        contentContainerStyle={styles.container}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={10}
        removeClippedSubviews
        refreshControl={
          <RefreshControl
            refreshing={branches.isRefetching}
            onRefresh={() => branches.refetch()}
            tintColor={c.primary}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: spacing.md }}>
            {branches.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />
            ) : null}
            {branches.isError ? (
              <Card padding="md">
                <Text style={styles.errorLine}>
                  Couldn&apos;t load branches:{' '}
                  {branches.error instanceof Error ? branches.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}
            {filtered.length > 0 ? (
              <Text style={styles.countLabel}>
                {filtered.length} {filtered.length === 1 ? 'branch' : 'branches'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No branches"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}".`
                    : 'No branches yet. Tap + to create one.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: b }) => {
          const canEdit = caps.has('branch:write', { kind: 'branch', id: b.id });
          return (
          <Pressable
            onPress={canEdit ? () => router.push(`/branches/edit/${b.id}`) : undefined}
            style={styles.rowWrap}
          >
            <Card padding="md" style={styles.rowCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTitleLine}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {b.branchName}
                  </Text>
                </View>
                <View style={styles.rowMetaLine}>
                  <MapPin color={c.inkFaded} size={12} strokeWidth={1.5} />
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {[branchTypeLabel(b.branchType, true), b.regionName, b.city].filter(Boolean).join(' · ') || '—'}
                  </Text>
                </View>
              </View>
              {canEdit ? (
                <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
              ) : null}
            </Card>
          </Pressable>
          );
        }}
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
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowName: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
  rowMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  rowMeta: {
    ...typography.meta,
    color: c.inkMuted,
  },
  errorLine: {
    ...typography.body,
    color: c.danger,
  },
});
}

