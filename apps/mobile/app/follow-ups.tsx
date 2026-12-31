import { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  FlatList,
  ActivityIndicator,
  RefreshControl,
  ScrollView,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  DateFilterCalendar,
  useDateFilter,
  localDay,
} from '@/components/date-filter-calendar';
import {
  ChevronLeft,
  ChevronRight,
  Handshake,
  UsersRound,
  Building2,
  Sparkles,
  UserRoundCheck,
} from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  Chip,
  ChipRow,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import type {
  DueFollowupRow,
  FollowupQueueRow,
  MeActivityItem,
  MeFollowupItem,
} from '@kairos/types';
import { api } from '@/lib/api-client';
import { useCapabilities } from '@/lib/capabilities';
import { FollowupAssignments } from '@/components/followup-assignments';

type FilterKind =
  | 'all'
  | 'assigned_member'
  | 'soul'
  | 'fellowship_followup'
  | 'department_followup'
  | 'mentor_enrollment';

const KIND_META: Record<
  MeFollowupItem['kind'],
  { label: string; icon: typeof Handshake; variant: 'primary' | 'gold' | 'info' | 'success' }
> = {
  soul: { label: 'Soul', icon: Handshake, variant: 'primary' },
  fellowship_followup: { label: 'Fellowship', icon: UsersRound, variant: 'gold' },
  department_followup: { label: 'Department', icon: Building2, variant: 'info' },
  mentor_enrollment: { label: 'Mentee', icon: Sparkles, variant: 'success' },
  // Produced by the ASSIGNMENT rather than by a follow-up row, so somebody
  // nobody has rung yet still appears. That is the point: the queue exists so
  // people do not go missing.
  assigned_member: { label: 'Assigned', icon: UserRoundCheck, variant: 'primary' },
};

const FILTERS: { key: FilterKind; label: string }[] = [
  { key: 'all', label: 'All' },
  { key: 'assigned_member', label: 'My people' },
  { key: 'soul', label: 'Souls' },
  { key: 'fellowship_followup', label: 'Fellowships' },
  { key: 'department_followup', label: 'Departments' },
  { key: 'mentor_enrollment', label: 'Mentees' },
];

function daysAgo(iso: string | null): number | null {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return null;
  return Math.max(0, Math.floor((Date.now() - then) / (1000 * 60 * 60 * 24)));
}

// The three queue tabs are branch-level work and only render for
// branch:write — see apps/api/src/followups/service.ts, which enforces the
// same gate.
//
// `todo` and `due` are NOT the same queue, which is the trap in this file.
// `todo` is /api/me/followups: the caller's own workload, whatever their
// altitude. `due` is /api/followups/due: every follow-up owed across the
// branch, which is a superset and needs a grant. Web has had the second one
// since the queues shipped; mobile had the endpoint, the client method and no
// caller.
type Tab = 'todo' | 'activity' | 'first-timers' | 'no-group' | 'due' | 'assignments';

/** Rows for the two branch queues. Same shape, different urgency. */
function QueueList({
  rows,
  loading,
  emptyText,
  showInviter,
}: {
  rows: FollowupQueueRow[];
  loading: boolean;
  emptyText: string;
  showInviter: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();

  if (loading) {
    return <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />;
  }
  if (rows.length === 0) {
    return (
      <View style={styles.listContent}>
        <Text style={styles.emptyMeta}>{emptyText}</Text>
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.listContent}>
      {rows.map((row) => (
        <Pressable
          key={row.memberId}
          onPress={() => router.push(`/members/${row.memberId}` as never)}
          accessibilityRole="button"
          accessibilityLabel={`${row.firstName} ${row.lastName}`}
        >
          <Card padding="md" style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>
                {row.firstName} {row.lastName}
              </Text>
              <Text style={styles.rowMeta} numberOfLines={1}>
                {[
                  row.phone ?? row.email,
                  showInviter && row.invitedByName ? `invited by ${row.invitedByName}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
          </Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * The branch-wide due list.
 *
 * Separate from `QueueList` rather than a prop on it: a queue row is a PERSON
 * who needs contacting and keys by `memberId`, while a due row is a
 * FOLLOW-UP that is owed and keys by its own id, so one person can appear
 * twice here (once for their fellowship, once pastorally) and must not be
 * de-duplicated into one line.
 */
function DueList({
  rows,
  loading,
  onOpen,
}: {
  rows: DueFollowupRow[];
  loading: boolean;
  onOpen: (memberId: string) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  if (loading) {
    return <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />;
  }
  if (rows.length === 0) {
    return (
      <View style={styles.empty}>
        <EmptyState title="Nothing due" message="No follow-up in this branch is past its next contact date." />
      </View>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.listContent}>
      {rows.map((row) => (
        <Pressable
          key={row.id}
          testID={`due-row-${row.id}`}
          onPress={() => onOpen(row.memberId)}
          accessibilityRole="button"
          accessibilityLabel={`${row.firstName} ${row.lastName}`}
        >
          <Card padding="md" style={styles.row}>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>
                {row.firstName} {row.lastName}
              </Text>
              <Text style={styles.rowMeta} numberOfLines={1}>
                {[
                  CONTEXT_LABEL[row.contextKind] ?? row.contextKind,
                  // dd/mm/yyyy via the shared helper. The web twin printed the
                  // raw ISO string here, which is the one date format nobody
                  // in the UK reads.
                  row.nextFollowUpDate ? `due ${formatShortDate(row.nextFollowUpDate)}` : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>
            <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
          </Card>
        </Pressable>
      ))}
    </ScrollView>
  );
}

/**
 * `contextKind` is the raw column value, so it arrives as `branch`, which
 * means nothing to a reader. Pastoral is the word the rest of the product
 * uses for a branch-context follow-up.
 */
const CONTEXT_LABEL: Record<string, string> = {
  branch: 'Pastoral',
  fellowship: 'Fellowship',
  department: 'Department',
};

const TAB_LABEL: Record<Tab, string> = {
  todo: 'To do',
  assignments: 'Assignments',
  'first-timers': 'First-timers',
  'no-group': 'No group',
  due: 'Branch due',
  activity: 'My activity',
};

const SUB_TITLE: Record<Tab, string> = {
  todo: 'Owe someone a call',
  assignments: 'Who is following up whom',
  'first-timers': 'Needs a first visit',
  'no-group': 'In no fellowship or department',
  due: 'Owed across the branch',
  activity: 'Recently recorded',
};

const SUB_META: Record<Tab, string> = {
  todo: 'Souls, meeting follow-ups, and new-believer mentees you look after.',
  // The branch queue is the people in no group, which is exactly who the
  // Follow-Up Team exists for. Assigning is the Follow-Up Team lead's and the
  // branch Main Pastor's, so a branch admin who opens this tab is refused the
  // write: handing one member's contact details to another is a pastoral act.
  assignments: 'Share out the people who belong to no fellowship or department.',
  'first-timers': 'They came and nobody has been in touch yet. Short clock.',
  'no-group': 'Already part of the church, but drifting. Longer clock.',
  // Labelled "Branch due" rather than "Due" because "To do" sits beside it:
  // the distinction is whose list it is, not how urgent it is.
  due: 'Every follow-up with a next contact date now passed, whoever recorded it.',
  activity: 'Every touchpoint you’ve personally logged, most recent first.',
};

export default function FollowUps() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  // Honour the `?queue=` the home screen has been sending all along.
  //
  // `openTask` pushes `/follow-ups?queue=due` and
  // `/follow-ups?queue=first-timers`, and this screen never read the
  // parameter — it always opened on 'todo'. A dead parameter is worse than
  // none: somebody wrote the intent, the call sites look correct, and the
  // behaviour silently ignores them.
  //
  // `?queue=due` maps to `todo`, NOT to the new `due` tab, and that is
  // deliberate. The home card it comes from counts `listMyFollowups`, the
  // caller's own workload, so landing on the branch-wide tab would show a
  // different and larger number than the row the reader just tapped.
  //
  // The branch queues only render for branch:write, so a requested tab the
  // caller cannot see falls back rather than opening a tab that is not there.
  const params = useLocalSearchParams<{ queue?: string }>();
  const requestedTab: Tab | null =
    params.queue === 'due'
      ? 'todo'
      : params.queue === 'first-timers'
        ? 'first-timers'
        : params.queue === 'no-group'
          ? 'no-group'
          : null;
  const [tab, setTab] = useState<Tab>(requestedTab ?? 'todo');
  const [filter, setFilter] = useState<FilterKind>('all');

  const inbox = useQuery({
    queryKey: ['me', 'followups'],
    queryFn: async () => (await api.me.followups()).data ?? [],
    enabled: tab === 'todo',
  });

  const caps = useCapabilities();
  const canSeeQueues = caps.has('branch:write');

  const firstTimers = useQuery({
    queryKey: ['followups', 'queue', 'first-timers'],
    queryFn: async () => (await api.followups.firstTimerQueue()).data ?? [],
    enabled: canSeeQueues && tab === 'first-timers',
  });

  const noGroup = useQuery({
    queryKey: ['followups', 'queue', 'no-group'],
    queryFn: async () => (await api.followups.noGroupQueue()).data ?? [],
    enabled: canSeeQueues && tab === 'no-group',
  });

  // Same key the web app uses, so the two clients share a cache entry shape
  // and an invalidation from a logged follow-up reaches both.
  const due = useQuery({
    queryKey: ['followups', 'due', undefined],
    queryFn: async () => (await api.followups.due()).data ?? [],
    enabled: canSeeQueues && tab === 'due',
  });

  const activity = useQuery({
    queryKey: ['me', 'activity'],
    queryFn: async () => (await api.me.activity()).data ?? [],
    enabled: tab === 'activity',
  });

  /**
   * One filter over both queues, re-dotted as the tab changes — the same
   * shape the web page uses. Each queue dates its rows by when the person
   * first appeared, which is what a leader is triaging by.
   */
  const queueRows = (tab === 'first-timers' ? firstTimers.data : noGroup.data) ?? [];
  const queueFilter = useDateFilter(queueRows, (r) => localDay(r.since));

  // Its own filter, not a third branch of `queueFilter`: a due row is dated by
  // when the next contact is OWED, not by when the person appeared, so the
  // two cannot share a date accessor.
  const dueFilter = useDateFilter(due.data ?? [], (r) => localDay(r.nextFollowUpDate));

  const rows = useMemo(() => {
    const all = inbox.data ?? [];
    if (filter === 'all') return all;
    return all.filter((i) => i.kind === filter);
  }, [inbox.data, filter]);

  /**
   * The inbox filters by the date each row already shows — the due date on a
   * fellowship or department follow-up, the capture date on a soul, the last
   * note on a mentee. Filtering by a date the row does not display would
   * make the calendar look broken: you would pick a dotted day and get rows
   * that say something else.
   *
   * Souls are kept out of the dots when they have no date at all rather than
   * being filed under today, which would invent a commitment nobody made.
   */
  const inboxFilter = useDateFilter(rows, (i) =>
    localDay(
      i.kind === 'soul'
        ? i.createdAt
        : i.kind === 'fellowship_followup' || i.kind === 'department_followup'
          ? i.nextFollowUpDate
          : i.kind === 'assigned_member'
            ? // Dated by when they were HANDED to you, not by the last contact.
              // An assigned person often has no contact at all, which is
              // exactly when you need to find them in the list.
              i.assignedAt
            : i.lastContactedAt,
    ),
  );

  function handlePress(item: MeFollowupItem) {
    // Land on the surface where the leader can record the next follow-up
    // right now — the followups tab for fellowship + department, the enrollment
    // detail page (with mentor followup form) for NB mentees, and the soul
    // detail page for evangelism followups.
    if (item.kind === 'soul') {
      router.push(`/souls/${item.id}`);
    } else if (item.kind === 'fellowship_followup') {
      router.push(`/fellowships/${item.fellowshipId}/followups` as never);
    } else if (item.kind === 'department_followup') {
      router.push(`/departments/${item.branchDeptId}/followups` as never);
    } else if (item.kind === 'assigned_member') {
      // The member's own page: that is where the log-follow-up control lives
      // (ruled 09/12/2026), and where an assignee can see the number to ring.
      router.push(`/members/${item.memberId}` as never);
    } else {
      // NB mentor followup — land on the enrollment detail (mentee context +
      // journey progress) rather than the member profile. Recording a followup
      // form on this screen is a follow-up ticket.
      router.push(`/new-believers/${item.id}` as never);
    }
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Follow-ups</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.tabsScroll}
        contentContainerStyle={styles.tabsRow}
      >
        {((canSeeQueues
          ? ['todo', 'first-timers', 'no-group', 'due', 'assignments', 'activity']
          : ['todo', 'activity']) as Tab[]).map((t) => {
          const active = t === tab;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[styles.tabBtn, active && styles.tabBtnActive]}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                {TAB_LABEL[t]}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>

      <View style={styles.subHeader}>
        <Text style={styles.subTitle}>{SUB_TITLE[tab]}</Text>
        <Text style={styles.subMeta}>{SUB_META[tab]}</Text>
      </View>

      {tab === 'assignments' ? (
        <ScrollView contentContainerStyle={styles.listContent}>
          <FollowupAssignments context={{ kind: 'branch' }} enabled={tab === 'assignments'} />
        </ScrollView>
      ) : tab === 'first-timers' || tab === 'no-group' ? (
        <>
        <View style={styles.filterWrap}>
          <DateFilterCalendar
            key={tab}
            state={queueFilter}
            label="Filter follow-ups by date"
            noun={tab === 'first-timers' ? 'first-timers' : 'people'}
          />
        </View>
        <QueueList
          rows={queueFilter.filtered}
          loading={tab === 'first-timers' ? firstTimers.isLoading : noGroup.isLoading}
          showInviter={tab === 'first-timers'}
          emptyText={
            tab === 'first-timers'
              ? 'No first-timers waiting on a first visit.'
              : 'Everyone here belongs to a fellowship or department.'
          }
        />
        </>
      ) : tab === 'due' ? (
        <>
          <View style={styles.filterWrap}>
            <DateFilterCalendar
              key="due"
              state={dueFilter}
              label="Filter follow-ups by date"
              noun="follow-ups"
            />
          </View>
          <DueList
            rows={dueFilter.filtered}
            loading={due.isLoading}
            onOpen={(memberId) => router.push(`/members/${memberId}` as never)}
          />
        </>
      ) : tab === 'todo' ? (
        <>
          <ChipRow style={styles.chipsRow}>
            {FILTERS.map((f) => (
              <Chip
                key={f.key}
                label={f.label}
                selected={filter === f.key}
                onPress={() => setFilter(f.key)}
              />
            ))}
          </ChipRow>

          <View style={styles.filterWrap}>
            <DateFilterCalendar
              state={inboxFilter}
              label="Filter follow-ups by date"
              noun="follow-ups"
            />
          </View>

          <FlatList
            data={inboxFilter.filtered}
            keyExtractor={(i) => `${i.kind}:${i.id}`}
            contentContainerStyle={styles.listContent}
            refreshControl={
              <RefreshControl
                refreshing={inbox.isFetching}
                onRefresh={() => inbox.refetch()}
                tintColor={c.primary}
              />
            }
            ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
            ListEmptyComponent={
              inbox.isLoading ? (
                <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
              ) : (
                <View style={styles.empty}>
                  <EmptyState
                    title="All caught up"
                    message={
                      filter === 'all'
                        ? 'Nothing pending right now. Enjoy the quiet.'
                        : 'Nothing in this filter.'
                    }
                  />
                </View>
              )
            }
            renderItem={({ item }) => (
              <FollowupRow item={item} onPress={() => handlePress(item)} />
            )}
          />
        </>
      ) : (
        <FlatList
          data={activity.data ?? []}
          keyExtractor={(i) => `${i.kind}:${i.id}`}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              refreshing={activity.isFetching}
              onRefresh={() => activity.refetch()}
              tintColor={c.primary}
            />
          }
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          ListEmptyComponent={
            activity.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
            ) : (
              <View style={styles.empty}>
                <EmptyState
                  title="Nothing here yet"
                  message="Follow-ups you record (fellowship, department, mentor, and souls captured) will show up here."
                />
              </View>
            )
          }
          renderItem={({ item }) => (
            <ActivityRow item={item} onPress={() => handleActivityPress(item)} />
          )}
        />
      )}
    </SafeAreaView>
  );

  function handleActivityPress(item: MeActivityItem) {
    if (item.kind === 'soul_capture') {
      router.push(`/souls/${item.id}`);
    } else if (item.kind === 'fellowship_followup') {
      router.push(`/fellowships/${item.fellowshipId}/followups` as never);
    } else if (item.kind === 'department_followup') {
      router.push(`/departments/${item.branchDeptId}/followups` as never);
    } else {
      router.push(`/new-believers/${item.enrollmentId}` as never);
    }
  }
}

function ActivityRow({
  item,
  onPress,
}: {
  item: MeActivityItem;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  const meta =
    item.kind === 'soul_capture'
      ? { label: 'Soul', icon: Handshake, variant: 'primary' as const }
      : item.kind === 'fellowship_followup'
        ? { label: 'Fellowship', icon: UsersRound, variant: 'gold' as const }
        : item.kind === 'department_followup'
          ? { label: 'Department', icon: Building2, variant: 'info' as const }
          : { label: 'Mentee', icon: Sparkles, variant: 'success' as const };
  const Icon = meta.icon;

  const contextLine =
    item.kind === 'soul_capture'
      ? item.status
      : item.kind === 'fellowship_followup'
        ? item.fellowshipName
        : item.kind === 'department_followup'
          ? item.departmentName
          : 'New Believer';

  const timestamp =
    item.kind === 'soul_capture' ? item.createdAt : item.contactedAt;

  const noteLine =
    item.kind === 'mentor_followup'
      ? item.note
      : 'notes' in item
        ? item.notes
        : null;

  return (
    <Pressable onPress={onPress} style={styles.row}>
      <View style={styles.iconTile}>
        <Icon color={c.inkFaded} size={16} strokeWidth={1.5} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {item.subjectName}
          </Text>
          <Badge label={meta.label} variant={meta.variant} size="sm" />
        </View>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {contextLine}
        </Text>
        <Text style={styles.rowMetaFaded}>
          {formatShortDate(timestamp)}
          {noteLine ? `, ${noteLine}` : ''}
        </Text>
      </View>
      <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
    </Pressable>
  );
}

function FollowupRow({
  item,
  onPress,
}: {
  item: MeFollowupItem;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const meta = KIND_META[item.kind];
  const Icon = meta.icon;
  const contextLabel =
    item.kind === 'soul'
      ? item.status
      : item.kind === 'fellowship_followup'
        ? item.fellowshipName
        : item.kind === 'department_followup'
          ? item.departmentName
          : item.kind === 'assigned_member'
            ? // The telephone number first: an assignee's whole job is to ring
              // them, and the assignment is what makes the number visible to
              // them at all. Everybody else in the branch sees name, photo and
              // branch.
              (item.phone ?? item.email ?? item.contextName ?? 'Pastoral')
            : 'New Believer';
  const tailLabel =
    item.kind === 'soul'
      ? `captured ${formatShortDate(item.createdAt)}`
      : item.kind === 'fellowship_followup' || item.kind === 'department_followup'
        ? `due ${formatShortDate(item.nextFollowUpDate)}`
        : item.kind === 'assigned_member'
          ? item.lastContactedAt
            ? `last contacted ${formatShortDate(item.lastContactedAt)}`
            : 'never contacted'
          : item.lastContactedAt
            ? `last note ${daysAgo(item.lastContactedAt)}d ago`
            : 'no notes yet';

  return (
    <Pressable onPress={onPress} style={styles.row}>
      <View style={styles.iconTile}>
        <Icon color={c.inkFaded} size={16} strokeWidth={1.5} />
      </View>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {item.subjectName}
          </Text>
          <Badge label={meta.label} variant={meta.variant} size="sm" />
        </View>
        <Text style={styles.rowMeta} numberOfLines={1}>
          {contextLabel}
        </Text>
        <Text style={styles.rowMetaFaded}>{tailLabel}</Text>
      </View>
      <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
    </Pressable>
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
  tabsRow: {
    flexDirection: 'row',
    paddingHorizontal: spacing.lg,
    gap: spacing.xs,
    paddingBottom: spacing.sm,
  },
  // The scroller must not take the vertical space a flexed child would claim;
  // without this the list below it loses a tab row's worth of height.
  tabsScroll: { flexGrow: 0, flexShrink: 0 },
  tabBtn: {
    // Not `flex: 1`. A branch:write holder now has five tabs, and five equal
    // flex children squeeze "First-timers" to an unreadable width on a narrow
    // phone. The row scrolls instead, so each button is as wide as its label.
    alignItems: 'center',
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    borderRadius: radii.md,
    backgroundColor: c.subtle,
  },
  tabBtnActive: { backgroundColor: 'rgba(93,63,211,0.1)', borderWidth: 1, borderColor: c.primary },
  tabLabel: { ...typography.body, color: c.inkMuted, fontWeight: '600' },
  tabLabelActive: { color: c.primary, fontWeight: '700' },
  subHeader: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    gap: 2,
  },
  // Matches the queue rows' own gutter, so the filter lines up with the
  // list it filters rather than sitting proud of it.
  filterWrap: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
  },
  subTitle: { ...typography.screenTitle, color: c.ink },
  subMeta: { ...typography.meta, color: c.inkMuted, lineHeight: 16 },
  // Geometry belongs to ChipRow; this only places the row on the page.
  chipsRow: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  listContent: {
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xxl,
  },
  empty: {
    marginTop: spacing.xxl,
    gap: spacing.xs,
  },
  emptyMeta: {
    ...typography.meta,
    color: c.inkMuted,
    textAlign: 'center',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.card,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  iconTile: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTitle: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
  rowMeta: { ...typography.meta, color: c.inkMuted },
  rowMetaFaded: { ...typography.meta, color: c.inkFaded, fontSize: 11 },
});
}

