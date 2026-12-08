import { useMemo, useState } from 'react';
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
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, MapPin, Calendar } from 'lucide-react-native';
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
import type { OutreachProgramWithDetails } from '@kairos/types';
import { formatShortDate } from '@kairos/core';
import {
  DirectoryFilterGroup,
  DirectoryFilterOption,
  DirectoryFilterSheet,
} from '@/components/directory-filter-sheet';
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { useDirectorySearch } from '@/lib/directory-search';
import { api } from '@/lib/api-client';
import { useCapabilities } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';

const PAGE_SIZE = 25;
const PROGRAM_STATUS_LABEL = {
  active: 'Active',
  completed: 'Completed',
  all: 'All statuses',
} as const;
type CompletedFilter = keyof typeof PROGRAM_STATUS_LABEL;
const DEFAULT_STATUS: CompletedFilter = 'active';

export default function OutreachDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const caps = useCapabilities();
  const homeBranchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  // Creating an outreach program is a branch-write op. Everyone else can
  // still browse the directory (the read API isn't gated).
  const canCreateOutreach =
    caps.systemRole === 'admin' ||
    (!!homeBranchId && caps.has('branch:write', { kind: 'branch', id: homeBranchId }));
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<CompletedFilter>(DEFAULT_STATUS);
  const [draft, setDraft] = useState<CompletedFilter | null>(null);
  const debouncedSearch = useDirectorySearch(searchInput);
  const activeFilters = statusFilter === 'all' ? [] : [{
    label: PROGRAM_STATUS_LABEL[statusFilter],
    onRemove: () => setStatusFilter('all'),
  }];

  const list = useInfiniteQuery({
    queryKey: [
      'outreach',
      'programs',
      { search: debouncedSearch, statusFilter },
    ],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.outreach.programs.list({
        search: debouncedSearch || undefined,
        isCompleted:
          statusFilter === 'active'
            ? false
            : statusFilter === 'completed'
              ? true
              : undefined,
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

  const rows = useMemo(
    () =>
      (list.data?.pages ?? []).flatMap(
        (p) => p.data as OutreachProgramWithDetails[],
      ),
    [list.data],
  );

  const total = list.data?.pages[0]?.meta?.total ?? rows.length;
  const showEmpty = !list.isLoading && rows.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Outreach</Text>
        {canCreateOutreach ? (
          <Pressable
            onPress={() => router.push('/outreach/new')}
            hitSlop={8}
            testID="new-outreach-btn"
            accessibilityLabel="New outreach program"
          >
            <Plus color={c.primary} size={22} strokeWidth={1.5} />
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      <DirectoryToolbar
        searchLabel="Search programs"
        value={searchInput}
        onChangeText={setSearchInput}
        filters={activeFilters}
        expanded={draft !== null}
        onOpenFilters={() => setDraft(statusFilter)}
      />
      <DirectoryFilterSheet
        visible={draft !== null}
        onClose={() => setDraft(null)}
        onReset={() => setDraft(DEFAULT_STATUS)}
        onApply={() => {
          if (draft !== null) setStatusFilter(draft);
          setDraft(null);
        }}
      >
        <DirectoryFilterGroup label="Program status">
          {(Object.keys(PROGRAM_STATUS_LABEL) as CompletedFilter[]).map((status) => (
            <DirectoryFilterOption
              key={status}
              label={PROGRAM_STATUS_LABEL[status]}
              selected={draft === status}
              onPress={() => setDraft(status)}
            />
          ))}
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>

      <FlatList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={rows}
        keyExtractor={(p) => p.id}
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
                  Couldn&apos;t load programs:{' '}
                  {list.error instanceof Error ? list.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}
            {rows.length > 0 ? (
              <Text style={styles.countLabel}>
                {rows.length}
                {rows.length < total ? ` of ${total}` : ''}{' '}
                {rows.length === 1 ? 'program' : 'programs'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No outreach programs"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}".`
                    : 'No programs in this scope. Tap + to schedule one.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: p }) => (
          <Pressable onPress={() => router.push(`/outreach/${p.id}`)} style={styles.rowWrap}>
            <Card padding="md" style={styles.rowCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTitleLine}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {p.programName}
                  </Text>
                  {p.isCompleted ? (
                    <Badge label="Done" variant="success" size="sm" />
                  ) : null}
                </View>
                <View style={styles.rowMetaLine}>
                  <Calendar color={c.inkFaded} size={12} strokeWidth={1.5} />
                  <Text style={styles.rowMeta}>{formatShortDate(p.programDate)}</Text>
                  {p.location ? (
                    <>
                      <MapPin
                        color={c.inkFaded}
                        size={12}
                        strokeWidth={1.5}
                      />
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {p.location}
                      </Text>
                    </>
                  ) : null}
                </View>
                {p.branchName ? (
                  <Text style={styles.rowSubMeta} numberOfLines={1}>
                    {p.branchName}
                    {typeof p.totalSoulsReached === 'number'
                      ? ` · ${p.totalSoulsReached} soul${p.totalSoulsReached === 1 ? '' : 's'}`
                      : ''}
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
          ) : rows.length > 0 ? (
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
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowName: {
    ...typography.body,
    color: c.ink,
    fontWeight: '600',
    flex: 1,
  },
  rowMetaLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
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

