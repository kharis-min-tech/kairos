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
import {
  ChevronLeft,
  ChevronRight,
  Handshake,
  Phone,
  Plus,
  AlertCircle,
} from 'lucide-react-native';
import {
  EmptyState,
  Card,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
  StatusText,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import { isAwaitingAction } from '@kairos/types';
import {
  DirectoryFilterGroup,
  DirectoryFilterOption,
  DirectoryFilterSheet,
} from '@/components/directory-filter-sheet';
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { useDirectorySearch } from '@/lib/directory-search';
import { api } from '@/lib/api-client';

const PAGE_SIZE = 25;

// Backend enum uses spaces + capitals — do not lowercase or snake_case.
const STATUS_FILTERS = [
  'All',
  'New',
  'Following Up',
  'Interested',
  'Converted',
  'Not Interested',
  'Lost Contact',
] as const;
type StatusFilter = (typeof STATUS_FILTERS)[number];
type Filters = { status: StatusFilter; overdueOnly: boolean };
const DEFAULT_FILTERS: Filters = { status: 'All', overdueOnly: false };

interface SoulRow {
  id: string;
  firstName: string;
  lastName: string;
  phone?: string | null;
  status: string;
  createdAt: string | Date;
  outreachProgramName?: string | null;
  isOverdue?: boolean;
  assignedMemberFirstName?: string | null;
  assignedMemberLastName?: string | null;
}

export default function SoulsDirectory() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<Filters | null>(null);
  const { status: statusFilter, overdueOnly } = filters;
  const debouncedSearch = useDirectorySearch(searchInput);
  const activeFilters = [
    ...(statusFilter !== 'All' ? [{
      label: statusFilter,
      onRemove: () => setFilters((current) => ({ ...current, status: 'All' })),
    }] : []),
    ...(overdueOnly ? [{
      label: 'Overdue follow-ups',
      onRemove: () => setFilters((current) => ({ ...current, overdueOnly: false })),
    }] : []),
  ];

  const list = useInfiniteQuery({
    queryKey: ['souls', 'list-infinite', { search: debouncedSearch, statusFilter, overdueOnly }],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.souls.list({
        search: debouncedSearch || undefined,
        status: statusFilter === 'All' ? undefined : statusFilter,
        overdueOnly: overdueOnly || undefined,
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
    () => (list.data?.pages ?? []).flatMap((p) => p.data as SoulRow[]),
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
        <Text accessibilityRole="header" style={styles.headerTitle}>Souls</Text>
        <View style={styles.headerActions}>
          <Pressable
            onPress={() => router.push('/souls/capture' as never)}
            hitSlop={8}
            accessibilityLabel="Capture soul"
          >
            <Plus color={c.primary} size={22} strokeWidth={1.5} />
          </Pressable>
          <Pressable onPress={() => router.push('/follow-ups')} hitSlop={8}>
            <Handshake color={c.primary} size={22} strokeWidth={1.5} />
          </Pressable>
        </View>
      </View>

      <DirectoryToolbar
        searchLabel="Search souls"
        value={searchInput}
        onChangeText={setSearchInput}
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
        <DirectoryFilterGroup label="Pipeline status">
          {STATUS_FILTERS.map((status) => (
            <DirectoryFilterOption
              key={status}
              label={status === 'All' ? 'All statuses' : status}
              selected={draft?.status === status}
              onPress={() => setDraft((current) => current && { ...current, status })}
            />
          ))}
        </DirectoryFilterGroup>
        <DirectoryFilterGroup label="Follow-up">
          <DirectoryFilterOption
            label="Any follow-up status"
            selected={draft?.overdueOnly === false}
            onPress={() => setDraft((current) => current && { ...current, overdueOnly: false })}
          />
          <DirectoryFilterOption
            label="Overdue follow-ups"
            selected={draft?.overdueOnly === true}
            onPress={() => setDraft((current) => current && { ...current, overdueOnly: true })}
          />
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>

      <FlatList
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        data={rows}
        keyExtractor={(s) => s.id}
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
                  Couldn&apos;t load souls:{' '}
                  {list.error instanceof Error ? list.error.message : 'Unknown error'}
                </Text>
              </Card>
            ) : null}
            {rows.length > 0 ? (
              <Text style={styles.countLabel}>
                {rows.length}
                {rows.length < total ? ` of ${total}` : ''}{' '}
                {rows.length === 1 ? 'soul' : 'souls'}
              </Text>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          showEmpty ? (
            <Card padding="md">
              <EmptyState
                title="No souls found"
                message={
                  debouncedSearch
                    ? `Nothing matched "${debouncedSearch}".`
                    : 'No souls match this filter. Capture happens on the web or during outreach.'
                }
              />
            </Card>
          ) : null
        }
        renderItem={({ item: s }) => (
          <Pressable onPress={() => router.push(`/souls/${s.id}`)} style={styles.rowWrap}>
            <Card padding="md" style={styles.rowCard}>
              <View style={{ flex: 1, gap: 2 }}>
                <View style={styles.rowTitleLine}>
                  <Text style={styles.rowName} numberOfLines={1}>
                    {s.firstName} {s.lastName}
                  </Text>
                  <StatusText
                    label={s.status}
                    awaiting={isAwaitingAction('soul', s.status)}
                  />
                </View>
                <View style={styles.rowMetaLine}>
                  {s.phone ? (
                    <>
                      <Phone color={c.inkFaded} size={12} strokeWidth={1.5} />
                      <Text style={styles.rowMeta}>{s.phone}</Text>
                    </>
                  ) : (
                    <Text style={styles.rowMeta}>No phone</Text>
                  )}
                  <Text style={styles.rowMetaDot}>·</Text>
                  <Text style={styles.rowMeta}>{formatShortDate(s.createdAt)}</Text>
                  {s.isOverdue ? (
                    <>
                      <Text style={styles.rowMetaDot}>·</Text>
                      <AlertCircle color={c.danger} size={12} strokeWidth={1.5} />
                      <Text style={[styles.rowMeta, { color: c.danger }]}>Overdue</Text>
                    </>
                  ) : null}
                </View>
                {s.assignedMemberFirstName ? (
                  <Text style={styles.rowSubMeta}>
                    Assigned to {s.assignedMemberFirstName} {s.assignedMemberLastName ?? ''}
                  </Text>
                ) : (
                  <Text style={styles.rowSubMeta}>Unassigned</Text>
                )}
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
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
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
    flexWrap: 'wrap',
    marginTop: 2,
  },
  rowMeta: {
    ...typography.meta,
    color: c.inkMuted,
  },
  rowMetaDot: {
    ...typography.meta,
    color: c.inkFaded,
  },
  rowSubMeta: {
    ...typography.meta,
    color: c.inkFaded,
    marginTop: 2,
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

