import { useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  Animated,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  type ListRenderItem,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import {
  Avatar,
  Button,
  EmptyState,
  spacing,
  typography,
  radii,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { DirectorySearch } from '@/components/directory-search';
import { useReduceMotion } from '@/components/motion/use-reduce-motion';
import { directoryBranch, matchesDirectorySearch, useDirectoryPages, useDirectorySearch } from '@/lib/directory-search';
import { useAuthStore } from '@/store/auth';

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
  const [segment, setSegment] = useState<Segment>('people');
  const [queries, setQueries] = useState<Record<Segment, string>>({
    people: '',
    fellowships: '',
    departments: '',
  });
  const [controlWidth, setControlWidth] = useState(0);
  const selection = useRef(new Animated.Value(0)).current;
  const reduced = useReduceMotion();
  const segmentIndex = SEGMENTS.findIndex((item) => item.key === segment);
  const segmentWidth = Math.max(0, controlWidth - 6) / SEGMENTS.length;

  useEffect(() => {
    if (reduced !== false) {
      selection.setValue(segmentIndex);
      return;
    }

    const animation = Animated.spring(selection, {
      toValue: segmentIndex,
      stiffness: 370,
      damping: 32,
      mass: 0.85,
      useNativeDriver: true,
    });
    animation.start();
    return () => animation.stop();
  }, [reduced, segmentIndex, selection]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Text accessibilityRole="header" style={styles.title}>Community</Text>
      </View>

      <DirectorySearch
        label={`Search ${segment}`}
        value={queries[segment]}
        onChangeText={(value) => setQueries((current) => ({ ...current, [segment]: value }))}
        style={styles.searchField}
      />

      <View
        accessibilityRole="tablist"
        onLayout={(event) => setControlWidth(event.nativeEvent.layout.width)}
        style={styles.segmentedControl}
      >
        <Animated.View
          pointerEvents="none"
          style={[
            styles.segmentActive,
            { width: segmentWidth, transform: [{ translateX: Animated.multiply(selection, segmentWidth) }] },
          ]}
        />
        {SEGMENTS.map((item) => {
          const active = segment === item.key;
          return (
            <Pressable
              key={item.key}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => setSegment(item.key)}
              style={styles.segment}
            >
              <Text style={[styles.segmentLabel, active && styles.segmentLabelActive]}>
                {item.label}
              </Text>
            </Pressable>
          );
        })}
      </View>

      {segment === 'people' ? <PeopleList term={queries.people} /> : null}
      {segment === 'fellowships' ? <FellowshipsList term={queries.fellowships} /> : null}
      {segment === 'departments' ? <DepartmentsList term={queries.departments} /> : null}
    </SafeAreaView>
  );
}

function PeopleList({ term }: { term: string }) {
  const search = useDirectorySearch(term);
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const branchId = user?.systemRole === 'admin' ? undefined : directoryBranch(user);
  const [firstTerm, ...remainingTerms] = search.split(' ');
  const checkFullName = remainingTerms.length > 0;
  const directory = useDirectoryPages(
    ['members', 'community', user?.id, branchId, firstTerm],
    async (page) => (await api.members.list({
      page,
      limit: 50,
      branchId,
      search: firstTerm || undefined,
      approvalStatus: 'approved',
    })).data!,
    checkFullName,
  );
  const people = checkFullName ? directory.rows.filter((person) =>
    matchesDirectorySearch(search, person.firstName, person.lastName),
  ) : directory.rows;

  return (
    <CommunityList
      items={people}
      directory={directory}
      emptyMessage="No members found"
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

function FellowshipsList({ term }: { term: string }) {
  const search = useDirectorySearch(term);
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const branchId = user?.systemRole === 'admin' ? undefined : directoryBranch(user);
  const directory = useDirectoryPages(
    ['fellowships', 'community', user?.id, branchId],
    async (page) => (await api.fellowships.list({ page, limit: 50, branchId })).data!,
    !!search,
  );
  const filtered = directory.rows.filter((item) =>
    matchesDirectorySearch(search, item.fellowshipName, item.fellowshipType, item.branchName),
  );

  return (
    <CommunityList
      items={filtered}
      directory={directory}
      emptyMessage="No fellowships found"
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/fellowships/${item.id}`)}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{item.fellowshipName}</Text>
            <Text style={styles.rowMeta}>
              {[item.fellowshipType, item.branchName].filter(Boolean).join(' · ')}
            </Text>
          </View>
          <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
        </Pressable>
      )}
    />
  );
}

function DepartmentsList({ term }: { term: string }) {
  const search = useDirectorySearch(term);
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((state) => state.user);
  const branchId = user?.systemRole === 'admin' ? undefined : directoryBranch(user);
  const directory = useDirectoryPages(
    ['departments', 'community', user?.id, branchId],
    async (page) => (await api.departments.list({ page, limit: 50, branchId })).data!,
    !!search,
  );
  const filtered = directory.rows.filter((item) =>
    matchesDirectorySearch(search, item.departmentName, item.branchName),
  );

  return (
    <CommunityList
      items={filtered}
      directory={directory}
      emptyMessage="No departments found"
      renderItem={({ item }) => (
        <Pressable
          onPress={() => router.push(`/departments/${item.id}`)}
          style={styles.row}
        >
          <View style={styles.rowText}>
            <Text style={styles.rowTitle}>{item.departmentName}</Text>
            {item.branchName ? <Text style={styles.rowMeta}>{item.branchName}</Text> : null}
          </View>
          <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
        </Pressable>
      )}
    />
  );
}

function CommunityList<T extends { id: string }>({
  items, directory, emptyMessage, renderItem,
}: {
  items: T[];
  directory: ReturnType<typeof useDirectoryPages<T>>;
  emptyMessage: string;
  renderItem: ListRenderItem<T>;
}) {
  const styles = useThemedStyles(makeStyles);
  const colors = useColors();
  const { query, searching, loadMore } = directory;
  const showLoading = query.isLoading || searching;
  const progress = <ActivityIndicator color={colors.primary} style={styles.progress} />;
  const retry = (
    <EmptyState
      variant="screen"
      title="Couldn’t load the directory"
      message="Try loading the list again."
      action={<Button variant="outline" label="Try again" onPress={() => void query.refetch()} />}
    />
  );

  return (
    <FlatList
      data={items}
      keyExtractor={(item) => item.id}
      contentContainerStyle={styles.listContent}
      refreshControl={
        <RefreshControl
          refreshing={query.isRefetching}
          onRefresh={() => void query.refetch()}
          tintColor={colors.primary}
        />
      }
      onEndReached={loadMore}
      onEndReachedThreshold={0.4}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      ListEmptyComponent={showLoading ? progress : query.isError ? retry : (
        <EmptyState message={emptyMessage} />
      )}
      ListFooterComponent={items.length > 0 ? (
        query.isFetchingNextPage ? progress : query.isError ? retry : null
      ) : null}
      ItemSeparatorComponent={() => <View style={styles.listGap} />}
      renderItem={renderItem}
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

    segmentedControl: {
      flexDirection: 'row',
      backgroundColor: c.subtle,
      borderRadius: radii.md,
      padding: 3,
      marginHorizontal: spacing.lg,
      marginTop: spacing.md,
      position: 'relative',
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      minHeight: 44,
      borderRadius: radii.sm,
    },
    segmentActive: {
      position: 'absolute',
      top: 3,
      bottom: 3,
      left: 3,
      borderRadius: radii.sm,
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

    searchField: { marginHorizontal: spacing.lg, marginTop: spacing.sm },

    listContent: {
      padding: spacing.lg,
      paddingTop: spacing.md,
    },

    listGap: { height: spacing.sm },
    progress: { marginVertical: spacing.lg },

    row: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      backgroundColor: c.card,
      borderRadius: radii.md,
      padding: spacing.md,
    },
    rowText: { flex: 1, gap: 2 },
    rowTitle: { ...typography.cardTitle, color: c.ink },
    rowMeta: { ...typography.meta, color: c.inkMuted },
  });
}

