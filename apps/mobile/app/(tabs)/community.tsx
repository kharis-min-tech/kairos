import { useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { Search, ChevronRight } from 'lucide-react-native';
import {
  Avatar,
  Badge,
  spacing,
  typography,
  radii,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type {
  BranchDepartmentWithDetails,
  FellowshipWithBranch,
  MemberWithBranchProtected,
} from '@kairos/types';
import { api } from '@/lib/api-client';
import { usePagedQuery } from '@/lib/use-paged-query';
import { ListFooter } from '@/components/list-footer';

type Segment = 'people' | 'fellowships' | 'departments';

/** Second-line fallback when a row has no branch resolved. */
const MEMBER_TYPE_LABEL: Record<string, string> = {
  member: 'Member',
  attendee: 'Attendee',
  visitor: 'Visitor',
  child: 'Child',
};

const SEGMENTS: { key: Segment; label: string }[] = [
  { key: 'people', label: 'People' },
  { key: 'fellowships', label: 'Fellowships' },
  { key: 'departments', label: 'Departments' },
];

export default function Community() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const [segment, setSegment] = useState<Segment>('people');
  const [search, setSearch] = useState('');

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text style={styles.title}>Community</Text>
        <Text style={styles.subtitle}>People, fellowships and departments across Kharis.</Text>
      </View>

      <View style={styles.segmentedControl}>
        {SEGMENTS.map((s) => {
          const active = segment === s.key;
          return (
            <Pressable
              key={s.key}
              onPress={() => setSegment(s.key)}
              style={[styles.segment, active && styles.segmentActive]}
            >
              <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                {s.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.searchField}>
        <Search color={c.inkFaded} size={18} strokeWidth={1.5} />
        <TextInput
          style={styles.searchInput}
          placeholder={`Search ${SEGMENTS.find((s) => s.key === segment)?.label.toLowerCase()}`}
          placeholderTextColor={c.inkFaded}
          value={search}
          onChangeText={setSearch}
          autoCapitalize="none"
          autoCorrect={false}
        />
      </View>

      {segment === 'people' ? <PeopleList search={search} /> : null}
      {segment === 'fellowships' ? <FellowshipsList search={search} /> : null}
      {segment === 'departments' ? <DepartmentsList search={search} /> : null}
    </SafeAreaView>
  );
}

function PeopleList({ search }: { search: string }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  /**
   * The church directory. Capped at fifty with no load-more, so member
   * fifty-one existed only to someone who already knew enough of their name
   * to search for them. The search is server-side, so paging and searching
   * compose: narrow it or walk it.
   */
  const query = usePagedQuery<MemberWithBranchProtected>({
    queryKey: ['members', 'community', search],
    fetchPage: (page, limit) =>
      api.members.list({
        page,
        limit,
        search: search.trim() || undefined,
        approvalStatus: 'approved',
      }),
  });

  return (
    <FlatList
      data={query.rows}
      keyExtractor={(m) => m.id}
      ListFooterComponent={<ListFooter query={query} noun="members" />}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
      }}
      onEndReachedThreshold={0.4}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={query.isFetching}
          onRefresh={() => query.refetch()}
          tintColor={c.primary}
        />
      }
      ListEmptyComponent={
        query.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
        ) : (
          <Text style={styles.emptyText}>No members found.</Text>
        )
      }
      ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
      renderItem={({ item }) => (
        <Pressable onPress={() => router.push(`/members/${item.id}`)} style={styles.row}>
          <Avatar
            size="sm"
            photoUrl={item.photoUrl}
            firstName={item.firstName}
            lastName={item.lastName}
          />
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>
              {item.firstName} {item.lastName}
            </Text>
            {/* Never the email. This fell back to it when branchName was
                absent, and the directory no longer sends a member's email to
                a caller without a directory capability — nor should a browse
                list display one. memberType is always present. */}
            <Text style={styles.rowMeta}>
              {item.branchName ?? MEMBER_TYPE_LABEL[item.memberType] ?? 'Member'}
            </Text>
          </View>
          <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
        </Pressable>
      )}
    />
  );
}

function FellowshipsList({ search }: { search: string }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const query = usePagedQuery<FellowshipWithBranch>({
    queryKey: ['fellowships', 'community'],
    fetchPage: (page, limit) => api.fellowships.list({ page, limit }),
  });

  /*
   * The search is still client-side, because the fellowships endpoint has no
   * `search` parameter. That used to mean a fellowship past the first fifty
   * could not be found at all; with the load-more below it can be reached,
   * and the footer says how many are not loaded yet. Moving this search to
   * the server is the proper fix and is its own change.
   */
  const filtered = query.rows.filter((f) =>
    search ? f.fellowshipName.toLowerCase().includes(search.toLowerCase()) : true,
  );

  return (
    <FlatList
      data={filtered}
      keyExtractor={(f) => f.id}
      ListFooterComponent={<ListFooter query={query} noun="fellowships" />}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
      }}
      onEndReachedThreshold={0.4}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={query.isFetching}
          onRefresh={() => query.refetch()}
          tintColor={c.primary}
        />
      }
      ListEmptyComponent={
        query.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
        ) : (
          <Text style={styles.emptyText}>No fellowships found.</Text>
        )
      }
      ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/fellowships/${item.id}`)}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <View style={styles.rowTitleLine}>
              <Text style={styles.rowTitle}>{item.fellowshipName}</Text>
            </View>
            <Text style={styles.rowMeta}>
              {[item.fellowshipType, item.branchName].filter(Boolean).join(' · ') || '—'}
            </Text>
          </View>
          <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
        </Pressable>
      )}
    />
  );
}

function DepartmentsList({ search }: { search: string }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const query = usePagedQuery<BranchDepartmentWithDetails>({
    queryKey: ['departments', 'community'],
    fetchPage: (page, limit) => api.departments.list({ page, limit }),
  });

  // Client-side for the same reason as the fellowships tab above.
  const filtered = query.rows.filter((d) =>
    search
      ? d.departmentName.toLowerCase().includes(search.toLowerCase())
      : true,
  );

  return (
    <FlatList
      data={filtered}
      keyExtractor={(d) => d.id}
      ListFooterComponent={<ListFooter query={query} noun="departments" />}
      onEndReached={() => {
        if (query.hasNextPage && !query.isFetchingNextPage) query.fetchNextPage();
      }}
      onEndReachedThreshold={0.4}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={query.isFetching}
          onRefresh={() => query.refetch()}
          tintColor={c.primary}
        />
      }
      ListEmptyComponent={
        query.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
        ) : (
          <Text style={styles.emptyText}>No departments found.</Text>
        )
      }
      ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/departments/${item.id}`)}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{item.departmentName}</Text>
            <Text style={styles.rowMeta}>{item.branchName ?? '—'}</Text>
          </View>
          <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
        </Pressable>
      )}
    />
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  header: {
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.sm,
    gap: 2,
  },
  title: { ...typography.screenTitle, color: c.ink },
  subtitle: { ...typography.meta, color: c.inkMuted },

  segmentedControl: {
    flexDirection: 'row',
    backgroundColor: c.subtle,
    borderRadius: radii.md,
    padding: 3,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    gap: 2,
  },
  segment: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.sm,
    borderRadius: radii.sm,
  },
  segmentActive: {
    backgroundColor: c.card,
    shadowColor: '#000',
    shadowOpacity: 0.04,
    shadowRadius: 3,
    shadowOffset: { width: 0, height: 1 },
    elevation: 1,
  },
  segmentLabel: {
    ...typography.meta,
    color: c.inkMuted,
    fontWeight: '600',
  },
  segmentLabelActive: { color: c.ink },

  searchField: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginHorizontal: spacing.lg,
    marginTop: spacing.md,
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.divider,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    height: 40,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    color: c.ink,
  },

  listContent: {
    padding: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  emptyText: {
    ...typography.body,
    color: c.inkFaded,
    textAlign: 'center',
    marginTop: spacing.xl,
  },

  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.card,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  rowText: { flex: 1, gap: 2 },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    flexWrap: 'wrap',
  },
  rowTitle: { ...typography.cardTitle, color: c.ink },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

