import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  FlatList,
  RefreshControl,
  ScrollView,
  Modal,
  Platform,
  Keyboard,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, Plus, Calendar, Map as MapIcon, SlidersHorizontal, X } from 'lucide-react-native';
import {
  EmptyState,
  Card,
  Button,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type { FellowshipType } from '@kairos/types';
import { FellowshipType as FellowshipTypeEnum } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import { useCapabilities } from '@/lib/capabilities';
import { DirectorySearch } from '@/components/directory-search';
import { useReduceMotion } from '@/components/motion/use-reduce-motion';
import { directoryBranch, matchesDirectorySearch, useDirectoryPages, useDirectorySearch } from '@/lib/directory-search';

const PAGE_SIZE = 25;

type FellowshipFilters = { branchScope: 'home' | 'all'; type: FellowshipType | null };

const DEFAULT_FILTERS: FellowshipFilters = { branchScope: 'home', type: null };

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

  const [searchInput, setSearchInput] = useState('');
  const [filters, setFilters] = useState(DEFAULT_FILTERS);
  const [draft, setDraft] = useState<FellowshipFilters | null>(null);
  const { branchScope, type: typeFilter } = filters;
  const reduced = useReduceMotion();
  const search = useDirectorySearch(searchInput);

  const canChangeBranchScope = !!homeBranchId && caps.systemRole === 'admin';
  const branchId = caps.systemRole === 'admin'
    ? (branchScope === 'home' ? homeBranchId : undefined)
    : directoryBranch(user);
  const { query: list, rows, searching, loadMore } = useDirectoryPages(
    ['fellowships', 'list-infinite', user?.id, { branchId, fellowshipType: typeFilter }],
    async (page) => (await api.fellowships.list({
      branchId,
      fellowshipType: typeFilter ?? undefined,
      page,
      limit: PAGE_SIZE,
    })).data!,
    !!search,
  );
  const filtered = rows.filter((item) =>
    matchesDirectorySearch(search, item.fellowshipName, item.fellowshipType, item.branchName, item.description),
  );
  const filterSummary = [
    canChangeBranchScope ? (branchScope === 'home' ? 'My branch' : 'All available branches') : null,
    typeFilter,
  ].filter(Boolean).join(' · ');
  const hasFilters = (canChangeBranchScope && branchScope === 'all') || !!typeFilter;
  const total = search ? filtered.length : list.data?.pages[0]?.meta?.total ?? rows.length;
  const showEmpty = !list.isLoading && !list.isError && !searching && filtered.length === 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text accessibilityRole="header" style={styles.headerTitle}>Fellowships</Text>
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
        <View style={styles.searchRow}>
          <DirectorySearch
            label="Search fellowships"
            value={searchInput}
            onChangeText={setSearchInput}
            style={styles.searchField}
          />
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Filters"
            accessibilityHint={filterSummary || undefined}
            accessibilityState={{ expanded: draft !== null }}
            onPress={() => {
              Keyboard.dismiss();
              setDraft(filters);
            }}
            style={({ pressed }) => [
              styles.filterButton,
              hasFilters && styles.filterButtonActive,
              pressed && styles.pressed,
            ]}
          >
            <SlidersHorizontal color={hasFilters ? c.primary : c.ink} size={20} strokeWidth={1.7} />
          </Pressable>
        </View>
        {filterSummary ? <Text style={styles.filterSummary}>{filterSummary}</Text> : null}
      </View>

      <Modal
        visible={draft !== null}
        animationType={reduced === false ? 'slide' : 'none'}
        presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
        allowSwipeDismissal
        onRequestClose={() => setDraft(null)}
      >
        <SafeAreaView style={styles.safe}>
          <View style={styles.sheetHeader}>
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Close filters"
              style={styles.closeButton}
              onPress={() => setDraft(null)}
            >
              <X color={c.ink} size={21} />
            </Pressable>
            <Text accessibilityRole="header" style={styles.sheetTitle}>Filters</Text>
            <Button variant="ghost" label="Reset filters" onPress={() => setDraft(DEFAULT_FILTERS)} />
          </View>
          <ScrollView contentContainerStyle={styles.sheetContent}>
            {canChangeBranchScope ? (
              <View accessibilityRole="radiogroup" style={styles.options}>
                <Text style={styles.optionHeading}>Branch</Text>
                <FilterOption
                  label="My branch"
                  selected={draft?.branchScope === 'home'}
                  onPress={() => setDraft({ ...(draft ?? filters), branchScope: 'home' })}
                />
                <FilterOption
                  label="All available branches"
                  selected={draft?.branchScope === 'all'}
                  onPress={() => setDraft({ ...(draft ?? filters), branchScope: 'all' })}
                />
              </View>
            ) : null}
            <View accessibilityRole="radiogroup" style={styles.options}>
              <Text style={styles.optionHeading}>Fellowship type</Text>
              <FilterOption label="Any type" selected={!draft?.type} onPress={() => setDraft({ ...(draft ?? filters), type: null })} />
              {Object.values(FellowshipTypeEnum).map((type) => (
                <FilterOption
                  key={type}
                  label={type}
                  selected={draft?.type === type}
                  onPress={() => setDraft({ ...(draft ?? filters), type })}
                />
              ))}
            </View>
          </ScrollView>
          <View style={styles.sheetFooter}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.applyButton, pressed && styles.applyPressed]}
              onPress={() => {
                if (draft) setFilters(draft);
                setDraft(null);
              }}
            >
              <Text style={styles.applyLabel}>Apply filters</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>

      <FlatList
        data={filtered}
        keyExtractor={(f) => f.id}
        contentContainerStyle={styles.container}
        initialNumToRender={16}
        maxToRenderPerBatch={16}
        windowSize={10}
        removeClippedSubviews
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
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
                <EmptyState
                  variant="screen"
                  title="Couldn’t load fellowships"
                  message="Try loading the list again."
                  action={<Button variant="outline" label="Try again" onPress={() => void list.refetch()} />}
                />
              </Card>
            ) : null}

            {filtered.length > 0 && !searching ? (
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
                  search || hasFilters
                    ? 'Try a different search or clear the filters.'
                    : 'There are no fellowships to show.'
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
          list.isFetchingNextPage && filtered.length > 0 ? (
            <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.md }} />
          ) : null
        }
      />
    </SafeAreaView>
  );
}

function FilterOption({
  selected, onPress, label,
}: {
  selected: boolean;
  onPress: () => void;
  label: string;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <Text style={styles.optionLabel}>{label}</Text>
      {selected ? <Check color={c.primary} size={20} strokeWidth={2} /> : null}
    </Pressable>
  );
}

// Preload branches — used by the create form (co-located here so the query
// warms up before navigation). Also exported so the create page can reuse it.
export function useBranchOptions() {
  return useQuery({
    queryKey: ['branches', 'listPublic'],
    queryFn: async () => (await api.branches.listPublic()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });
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
    searchRow: { flexDirection: 'row', gap: spacing.sm },
    searchField: { flex: 1 },
    filterButton: {
      width: 44,
      height: 44,
      justifyContent: 'center',
      alignItems: 'center',
      backgroundColor: c.card,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
    },
    filterButtonActive: { borderColor: c.primary },
    filterSummary: { ...typography.meta, color: c.inkMuted, paddingHorizontal: spacing.xs },
    pressed: { backgroundColor: c.subtle },
    sheetHeader: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
    },
    sheetTitle: { ...typography.cardTitle, color: c.ink },
    closeButton: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
    sheetFooter: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    applyButton: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
      borderRadius: radii.md,
    },
    applyPressed: { opacity: 0.82 },
    applyLabel: { ...typography.body, fontWeight: '600', color: c.onPrimary },
    sheetContent: { gap: spacing.lg, padding: spacing.lg, paddingBottom: spacing.xxl },
    options: { gap: StyleSheet.hairlineWidth },
    optionHeading: { ...typography.meta, color: c.inkMuted, marginBottom: spacing.sm },
    option: {
      minHeight: 48,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      backgroundColor: c.card,
      borderRadius: radii.sm,
    },
    optionLabel: { ...typography.body, color: c.ink, flex: 1 },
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
  });
}

