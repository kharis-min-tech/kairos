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
import { ChevronLeft, ChevronRight, Plus, Calendar, Map as MapIcon } from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  Chip,
  ChipRow,
  FilterBar,
  FilterGroup,
  FilterSheet,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type { FellowshipType, FellowshipWithBranch } from '@kairos/types';
import { FellowshipType as FellowshipTypeEnum } from '@kairos/types';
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


// Browsing the whole church at once is a global-admin scope (ruled
// 13/12/2026). Everyone else reads one branch at a time and chooses which,
// so a Branch Data Admin for Chatham still gets Chatham when she asks for
// it: a grant widens what you can reach, it never relocates you. Browsing fellowships outside
// your own branch is not something a branch grant buys: a grant is effective
// where it was granted, and widening a directory is not what it was for.
// Everyone else, grant-holders included, sees their home branch.
const DEFAULT_FILTERS = {
  /** `null` is the caller's own branch; `ALL_BRANCHES` is admin-only. */
  branchId: null as string | null,
  type: null as FellowshipType | null,
};

export default function FellowshipsDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const homeBranchId = user?.homeBranchId ?? undefined;
  const caps = useCapabilities();
  // Creating a new fellowship needs branch-write authority somewhere. System
  // admins pass unconditionally; BranchAdmin grants surface the button when
  // browsing their own branch.
  const canCreateFellowship =
    caps.systemRole === 'admin' || (!!homeBranchId && caps.has('branch:write', { kind: 'branch', id: homeBranchId }));

  // Only a global admin may widen either directory past their own branch.
  const canSeeAllBranches = caps.systemRole === 'admin';

  const { search, setSearch, debouncedSearch, filters, setFilter, clear, activeCount } =
    useListFilters('fellowships', DEFAULT_FILTERS, { debounceMs: 250 });
  const sheets = useFilterSheets<'branch'>();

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

  // The list endpoint has no server-side search — filter client-side after fetch.
  const list = useInfiniteQuery({
    queryKey: [
      'fellowships',
      'list-infinite',
      { branchId: branchIdParam, fellowshipType: filters.type },
    ],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.fellowships.list({
        branchId: branchIdParam,
        fellowshipType: filters.type ?? undefined,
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
    () => (list.data?.pages ?? []).flatMap((p) => p.data as FellowshipWithBranch[]),
    [list.data],
  );

  // The list endpoint has no server-side search, so the needle is lowered
  // here: `useListFilters` trims the term but deliberately does not alter it.
  const needle = debouncedSearch.toLowerCase();
  const filtered = useMemo(() => {
    if (!needle) return rows;
    return rows.filter((r) => {
      const hay = `${r.fellowshipName} ${r.branchName ?? ''} ${r.description ?? ''}`.toLowerCase();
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
        <Text style={styles.headerTitle}>Fellowships</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => router.push('/fellowships/map' as never)}
            hitSlop={8}
            accessibilityLabel="Open map"
          >
            <MapIcon color={c.primary} size={20} strokeWidth={1.5} />
          </Pressable>
          {canCreateFellowship ? (
            <Pressable
              onPress={() => router.push('/fellowships/new')}
              hitSlop={8}
              testID="new-fellowship-btn"
              accessibilityLabel="New fellowship"
            >
              <Plus color={c.primary} size={22} strokeWidth={1.5} />
            </Pressable>
          ) : null}
        </View>
      </View>

      <View style={styles.controlsBlock}>
        <FilterBar
          search={search}
          onSearchChange={setSearch}
          searchPlaceholder="Search fellowships"
          activeCount={activeCount}
          activeSummary={summarise(
            branchSummary,
            filters.type,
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
        resultNoun={{ one: 'fellowship', many: 'fellowships' }}
      >
        <BranchFilterRow
          value={filters.branchId}
          onPress={() => sheets.drillTo('branch')}
          includeAll={canSeeAllBranches}
        />

        <FilterGroup label="Type">
          <ChipRow scroll>
            <Chip
              label="Any type"
              selected={filters.type === null}
              onPress={() => setFilter('type', null)}
            />
            {Object.values(FellowshipTypeEnum).map((t) => (
              <Chip
                key={t}
                label={t}
                selected={filters.type === t}
                onPress={() => setFilter('type', t)}
              />
            ))}
          </ChipRow>
        </FilterGroup>
      </FilterSheet>

      <BranchPickerSheet
        open={sheets.isOpen('branch')}
        value={filters.branchId}
        onChange={(id) => setFilter('branchId', id)}
        onClose={sheets.back}
        includeAll={canSeeAllBranches}
      />

      <FlatList
        data={filtered}
        keyExtractor={(f) => f.id}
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
                  Couldn&apos;t load fellowships:{' '}
                  {list.error instanceof Error ? list.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}

            {filtered.length > 0 ? (
              <Text style={styles.countLabel}>
                {filtered.length}
                {filtered.length < total ? ` of ${total}` : ''}{' '}
                {filtered.length === 1 ? 'fellowship' : 'fellowships'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No fellowships found"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}". Try a different search term.`
                    : activeCount > 0
                      ? 'No fellowships match these filters. Clear them to see the rest.'
                      : 'No fellowships in this branch yet. Tap + to create one.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: f }) => (
          <Pressable onPress={() => router.push(`/fellowships/${f.id}`)} style={styles.rowWrap}>
            <Card padding="md" style={styles.rowCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <Text style={styles.rowName} numberOfLines={1}>
                  {f.fellowshipName}
                </Text>
                <View style={styles.rowMetaLine}>
                  <Text style={styles.rowMeta} numberOfLines={1}>
                    {[f.fellowshipType, f.branchName].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                {(f.meetingDay || f.meetingTime) ? (
                  <View style={styles.scheduleLine}>
                    <Calendar color={c.inkFaded} size={12} strokeWidth={1.5} />
                    <Text style={styles.rowSubMeta}>
                      {[f.meetingDay, f.meetingTime].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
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
  headerActions: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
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
  scheduleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginTop: 2,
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

