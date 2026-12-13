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
import { useInfiniteQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, Plus, ShieldCheck } from 'lucide-react-native';
import {
  EmptyState,
  Avatar,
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
import type { MemberWithBranchProtected } from '@kairos/types';
import { api } from '@/lib/api-client';
import { DIRECTORY_CAPABILITIES, useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { BranchFilterRow, BranchPickerSheet, useBranchOptions } from '@/components/branch-filter';
import { summarise, useFilterSheets, useListFilters } from '@/lib/list-filters';

type TypeFilter = 'all' | 'member' | 'attendee';
type StatusFilter = 'all' | 'approved' | 'pending' | 'rejected';

const STATUS_LABEL: Record<StatusFilter, string> = {
  all: 'Any',
  approved: 'Approved',
  pending: 'Pending',
  rejected: 'Rejected',
};

const TYPE_LABEL: Record<TypeFilter, string> = {
  all: 'All',
  member: 'Members',
  attendee: 'Attendees',
};

const PAGE_SIZE = 25;

const DEFAULT_FILTERS = {
  memberType: 'all' as TypeFilter,
  approvalStatus: 'all' as StatusFilter,
  /** `null` is the caller's own branch, which is the default view. */
  branchId: null as string | null,
};

export default function MembersDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const { search, setSearch, debouncedSearch, filters, setFilter, clear, activeCount } =
    useListFilters('members', DEFAULT_FILTERS);
  const sheets = useFilterSheets<'branch'>();
  const { activeBranchId, nameOf } = useBranchOptions();
  const caps = useCapabilities();
  const canAdmin = caps.has('signup:approve') || caps.has('branch:write');

  // GET /api/members is a leadership read: a row carries email, phone, address
  // and emergency contacts, and the endpoint now refuses a caller holding none
  // of the directory capabilities. This screen had no gate at all, so a plain
  // member reached it from the "Members directory" row and would now meet a
  // 403. Gate on the same set the server does, and keep the nav row in
  // apps/mobile/app/(tabs)/more.tsx showing exactly this rule — a row that
  // leads to a redirect is worse than no row.
  const canSeeDirectory = DIRECTORY_CAPABILITIES.some((cap) => caps.has(cap));
  useRequireCapability(canSeeDirectory);

  // `null` means the caller's own branch, so it resolves to their home branch
  // here rather than being left off: a grant-holder opening the directory
  // should see one named branch, not every branch their grants reach pooled
  // into one list with no label saying so.
  // `activeBranchId`, not the profile's home branch: a member visiting their
  // secondary branch has a token naming that branch, and `listMembers`
  // resolves a branch outside the set that token reaches to a false
  // condition, so the guess returned an empty directory rather than an error.
  const branchId = filters.branchId ?? activeBranchId ?? undefined;

  const members = useInfiniteQuery({
    queryKey: [
      'members',
      'list-infinite',
      {
        search: debouncedSearch,
        memberType: filters.memberType,
        approvalStatus: filters.approvalStatus,
        branchId,
      },
    ],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.members.list({
        search: debouncedSearch || undefined,
        memberType: filters.memberType === 'all' ? undefined : filters.memberType,
        approvalStatus:
          filters.approvalStatus === 'all' ? undefined : filters.approvalStatus,
        branchId,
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

  const rows: MemberWithBranchProtected[] = useMemo(
    () => (members.data?.pages ?? []).flatMap((p) => p.data),
    [members.data],
  );
  const total = members.data?.pages[0]?.meta?.total ?? 0;
  const showEmpty = !members.isLoading && rows.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Members</Text>
        <View style={styles.headerActions}>
          {canAdmin ? (
            <Pressable
              onPress={() => router.push('/members/admin')}
              hitSlop={8}
              accessibilityLabel="Members admin"
            >
              <ShieldCheck color={c.primary} size={20} strokeWidth={1.5} />
            </Pressable>
          ) : null}
          {canAdmin ? (
            <Pressable
              onPress={() => router.push('/members/new')}
              hitSlop={8}
              testID="new-member-btn"
              accessibilityLabel="New member"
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
          searchPlaceholder="Search by name or email"
          activeCount={activeCount}
          activeSummary={summarise(
            filters.memberType !== 'all' && TYPE_LABEL[filters.memberType],
            filters.approvalStatus !== 'all' && STATUS_LABEL[filters.approvalStatus],
            filters.branchId ? nameOf(filters.branchId) : null,
          )}
          onOpenFilters={sheets.openFilters}
          onClear={clear}
        />
      </View>

      <FilterSheet
        open={sheets.isFilters}
        onClose={sheets.close}
        onClearAll={activeCount > 0 ? clear : undefined}
        resultCount={members.isLoading ? null : total}
        resultNoun={{ one: 'member', many: 'members' }}
      >
        <FilterGroup label="Type">
          <ChipRow>
            {(Object.keys(TYPE_LABEL) as TypeFilter[]).map((f) => (
              <Chip
                key={f}
                label={TYPE_LABEL[f]}
                selected={filters.memberType === f}
                onPress={() => setFilter('memberType', f)}
              />
            ))}
          </ChipRow>
        </FilterGroup>

        {canAdmin ? (
          <FilterGroup label="Approval">
            <ChipRow>
              {(Object.keys(STATUS_LABEL) as StatusFilter[]).map((st) => (
                <Chip
                  key={st}
                  label={STATUS_LABEL[st]}
                  selected={filters.approvalStatus === st}
                  onPress={() => setFilter('approvalStatus', st)}
                />
              ))}
            </ChipRow>
          </FilterGroup>
        ) : null}

        <BranchFilterRow
          value={filters.branchId}
          onPress={() => sheets.drillTo('branch')}
        />
      </FilterSheet>

      <BranchPickerSheet
        open={sheets.isOpen('branch')}
        value={filters.branchId}
        onChange={(id) => setFilter('branchId', id)}
        onClose={sheets.back}
      />

      <FlatList
        data={rows}
        keyExtractor={(m) => m.id}
        contentContainerStyle={styles.container}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={10}
        removeClippedSubviews
        onEndReached={() => {
          if (members.hasNextPage && !members.isFetchingNextPage) {
            members.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.4}
        refreshControl={
          <RefreshControl
            refreshing={members.isRefetching}
            onRefresh={() => members.refetch()}
            tintColor={c.primary}
          />
        }
        ListHeaderComponent={
          <View style={{ marginBottom: spacing.md }}>
            {members.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />
            ) : null}

            {members.isError ? (
              <Card padding="md">
                <Text style={styles.errorLine}>
                  Couldn&apos;t load members:{' '}
                  {members.error instanceof Error ? members.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}

            {rows.length > 0 ? (
              <Text style={styles.countLabel}>
                {total} {total === 1 ? 'result' : 'results'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No members found"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}". Try a different name or email.`
                    : activeCount > 0
                      ? 'No members match these filters. Clear them to see everyone.'
                      : 'Your directory is empty.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: m }) => (
          <Pressable onPress={() => router.push(`/members/${m.id}`)} style={styles.rowWrap}>
            <Card padding="md" style={styles.rowCard}>
              <Avatar
                size="sm"
                photoUrl={m.photoUrl ?? undefined}
                firstName={m.firstName}
                lastName={m.lastName}
              />
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTitleLine}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {m.honorific ? `${m.honorific} ` : ''}
                    {m.firstName} {m.lastName}
                  </Text>
                  {m.memberType === 'attendee' ? (
                    <Badge label="Attendee" variant="gold" size="sm" />
                  ) : m.memberType === 'child' ? (
                    <Badge label="Child" variant="info" size="sm" />
                  ) : m.memberType === 'visitor' ? (
                    <Badge label="Visitor" variant="neutral" size="sm" />
                  ) : null}
                </View>
                <Text style={styles.rowMeta} numberOfLines={1}>
                  {m.branchName ?? '—'}
                </Text>
                {m.email && !m.redacted ? (
                  <Text style={styles.rowSubMeta} numberOfLines={1}>
                    {m.email}
                  </Text>
                ) : null}
              </View>
              <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
            </Card>
          </Pressable>
        )}
        ListFooterComponent={
          members.isFetchingNextPage ? (
            <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.md }} />
          ) : members.hasNextPage ? (
            <View style={{ height: spacing.md }} />
          ) : rows.length > 0 ? (
            <Text style={styles.endOfList}>End of list · {total} members</Text>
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
    paddingBottom: spacing.md,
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
    flexWrap: 'wrap',
  },
  rowName: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
  rowMeta: { ...typography.meta, color: c.inkMuted },
  rowSubMeta: { ...typography.meta, color: c.inkFaded },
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

