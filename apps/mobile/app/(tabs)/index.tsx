import { useMemo } from 'react';
import { View, Text, ScrollView, StyleSheet, RefreshControl, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  Avatar,
  spacing,
  typography,
  radii,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type {
  HomeActivityItem,
  HomeAgendaItem,
  HomeGettingStartedItem,
  HomeGroupSummary,
  HomePulseWarning,
  HomeTaskItem,
} from '@kairos/types';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import {
  AgendaBlock,
  GettingStartedBlock,
  GroupsBlock,
  HomeError,
  HomeSkeleton,
  NeedsYouBlock,
  PulseBlock,
  RecentActivityBlock,
  StreakBlock,
} from '@/components/home-blocks';

/**
 * The control centre. One set of blocks for every lens — `altitude` from
 * GET /api/me/home decides which appear and in what order, so adding a role
 * never means adding a branch here.
 *
 *   personal → agenda, streak, getting started
 *   group    → agenda, needs you, my groups
 *   branch   → agenda, needs you, pulse, this week
 *   church   → pulse first (no personal duties), then needs you, branches
 *
 * Payload items carry ids, not routes; the mapping onto this app's route
 * tree lives in the handlers below.
 */
export default function Home() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);

  const home = useQuery({
    queryKey: ['me', 'home'],
    queryFn: async () => (await api.me.home()).data ?? null,
    enabled: !!user,
  });

  const dateHeader = useMemo(
    () =>
      new Date().toLocaleDateString('en-GB', {
        weekday: 'long',
        day: 'numeric',
        month: 'long',
      }),
    [],
  );

  const data = home.data;
  const altitude = data?.altitude ?? 'personal';


  function openAgendaItem(item: HomeAgendaItem) {
    switch (item.kind) {
      case 'service':
        router.push(`/attendance/${item.refs.serviceId}` as never);
        return;
      case 'rota':
        router.push('/rota');
        return;
      case 'fellowship_meeting':
        router.push(`/fellowships/${item.refs.fellowshipId}` as never);
        return;
      case 'membership_session':
        router.push('/membership' as never);
        return;
    }
  }

  function openTask(item: HomeTaskItem) {
    switch (item.kind) {
      case 'register_missing':
        router.push(`/rollcall/${item.refs.fellowshipId}/${item.refs.meetingId}` as never);
        return;
      // Carry which queue the row meant. Both kinds used to push a bare
      // `/concerns`, so anyone holding both capabilities tapped
      // "1 safeguarding matter" and arrived on the welfare tab.
      case 'welfare_concern':
        router.push('/concerns?tab=welfare' as never);
        return;
      case 'safeguarding_concern':
        router.push('/concerns?tab=safeguarding' as never);
        return;
      case 'followup_due':
        router.push('/follow-ups?queue=due' as never);
        return;
      // When every pending request is for the SAME group, the group's own page
      // is the better destination: it shows those requests in context and is
      // where they get actioned.
      //
      // When they span several groups there is no single page that means
      // "these requests", and both of these used to fall back to the bare
      // entity list — so a row reading "3 department join requests" opened the
      // list of departments, which knows nothing about requests at all. The
      // approvals inbox filtered to that kind is what the row actually meant.
      case 'fellowship_join':
        router.push(
          (item.refs.fellowshipId
            ? `/fellowships/${item.refs.fellowshipId}`
            : '/approvals?kind=fellowship_join') as never,
        );
        return;
      case 'department_join':
        // Mobile shows a department's pending requests on its recruitment tab.
        router.push(
          (item.refs.departmentId
            ? `/departments/${item.refs.departmentId}/recruitment`
            : '/approvals?kind=department_join') as never,
        );
        return;
      case 'first_timer_followup':
        router.push('/follow-ups?queue=first-timers' as never);
        return;
      case 'membership_interest':
        router.push('/membership/interest' as never);
        return;
      case 'rota_swap':
        router.push('/rota');
        return;
      // Member signups. This had no case of its own and fell through to the
      // `default:` arm below, which opens the inbox unfiltered — so tapping
      // "5 member approvals" showed every pending request of every kind and
      // left the reader to find the five.
      case 'member_approval':
        router.push('/approvals?kind=member_signup' as never);
        return;
      default:
        router.push('/approvals');
    }
  }

  function openGroup(group: HomeGroupSummary) {
    if (group.kind === 'fellowship') router.push(`/fellowships/${group.id}` as never);
    else if (group.kind === 'department') router.push(`/departments/${group.id}` as never);
    // A branch row carries its id like the other two, but there is no
    // `/branches/[id]` screen to send it to — fellowships and departments have
    // a detail route and branches never got one. So an admin tapping "Kharis
    // Accra" in the church-altitude digest landed on the list of all five
    // branches and had to find it again.
    //
    // `/branches/edit/[id]` is the only per-branch surface mobile has. It is
    // named for editing and shows the branch's details, and it is gated on
    // `branch:write`, which is exactly who reaches this block — only a system
    // admin gets church altitude. Taking the caller to the branch they picked
    // beats taking them to a list that does not know which one they meant.
    //
    // The better fix is a real `/branches/[id]` detail screen; this is the
    // honest destination until there is one.
    else router.push(`/branches/edit/${group.id}` as never);
  }

  function openGettingStarted(item: HomeGettingStartedItem) {
    if (item.key === 'join_fellowship') router.push('/fellowships');
    else if (item.key === 'membership_interest') router.push('/membership/interest' as never);
    else router.push('/profile');
  }

  function openActivity(item: HomeActivityItem) {
    switch (item.kind) {
      case 'member_joined':
      case 'membership_graduated':
        router.push(`/members/${item.refs.memberId}` as never);
        return;
      case 'fellowship_met':
        router.push(`/fellowships/${item.refs.fellowshipId}` as never);
        return;
      // `item.id` IS the submission id and the soul id — both rows carried
      // one all along and both have a detail route. `refs` is empty for these
      // two kinds, which is presumably why the id went unused, but the item's
      // own id was always there.
      case 'form_submitted':
        router.push(`/forms/submissions/${item.id}` as never);
        return;
      case 'soul_captured':
        router.push(`/souls/${item.id}` as never);
        return;
    }
  }

  function openWarning(warning: HomePulseWarning) {
    if (warning.kind === 'members_drifting') router.push('/reports/missing-members' as never);
    else if (warning.kind === 'attendance_unrecorded') router.push('/attendance' as never);
    // Same gap as openGroup: a warning can name a branch and there is nowhere
    // branch-shaped to go. Use the branch when the warning carries one.
    else if (warning.refs.branchId) {
      router.push(`/branches/edit/${warning.refs.branchId}` as never);
    } else router.push('/branches');
  }

  const agendaBlocks = (
    <>
      <AgendaBlock label="Today" items={data?.today ?? []} onPress={openAgendaItem} />
      <AgendaBlock
        label="This week"
        items={data?.thisWeek ?? []}
        withDay
        onPress={openAgendaItem}
      />
    </>
  );

  const queueBlock = <NeedsYouBlock items={data?.needsYou ?? []} onPress={openTask} />;
  const pulseBlock = data?.pulse ? (
    <PulseBlock pulse={data.pulse} onWarningPress={openWarning} />
  ) : null;
  const activityBlock = (
    <RecentActivityBlock items={data?.recentActivity ?? []} onPress={openActivity} />
  );
  const tailBlock = (
    <GroupsBlock
      label={altitude === 'church' ? 'All branches' : 'Groups I lead'}
      groups={data?.groups ?? []}
      onPress={openGroup}
    />
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={home.isFetching}
            onRefresh={() => home.refetch()}
            tintColor={c.primary}
          />
        }
      >
        <View style={styles.greetingRow}>
          <View style={styles.greetingText}>
            <Text style={styles.dateLabel}>{dateHeader}</Text>
            <Text style={styles.greeting}>Good day, {user?.firstName ?? 'friend'}</Text>
          </View>
          <Pressable
            onPress={() => router.push('/profile')}
            accessibilityRole="button"
            accessibilityLabel="Open profile"
            hitSlop={8}
          >
            <Avatar
              size="md"
              photoUrl={user?.photoUrl}
              firstName={user?.firstName}
              lastName={user?.lastName}
              notificationDot
            />
          </Pressable>
        </View>

        {home.isLoading ? (
          <HomeSkeleton />
        ) : home.isError || !data ? (
          <HomeError
            message={
              home.error instanceof Error
                ? home.error.message
                : 'Please check your connection and try again.'
            }
            onRetry={() => home.refetch()}
          />
        ) : altitude === 'church' ? (
          // A system admin has no personal duties, so the numbers lead and the
          // agenda — usually one line, often none — goes last.
          <>
            {pulseBlock}
            {queueBlock}
            {tailBlock}
            {activityBlock}
            {agendaBlocks}
          </>
        ) : (
          <>
            {agendaBlocks}
            {queueBlock}
            {pulseBlock}
            {tailBlock}
            {data?.streakWeeks ? (
              <StreakBlock
                weeks={data.streakWeeks}
                onPress={() => router.push('/my-attendance')}
              />
            ) : null}
            <GettingStartedBlock
              items={data?.gettingStarted ?? []}
              onPress={openGettingStarted}
            />
            {activityBlock}
          </>
        )}

        <View style={styles.verseCard}>
          <Text style={styles.verseEyebrow}>Daily verse</Text>
          <Text style={styles.verseText}>
            &ldquo;Be still, and know that I am God.&rdquo;
          </Text>
          <Text style={styles.verseRef}>— Psalm 46:10</Text>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: {
      flex: 1,
      backgroundColor: c.page,
    },
    container: {
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.lg,
      paddingBottom: spacing.xxl * 2,
    },
    greetingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    greetingText: {
      flex: 1,
    },
    dateLabel: {
      ...typography.meta,
      color: c.inkFaded,
    },
    greeting: {
      ...typography.screenTitle,
      color: c.ink,
      marginTop: 2,
    },
    verseCard: {
      marginTop: spacing.xxl,
      padding: spacing.lg,
      borderRadius: radii.lg,
      backgroundColor: c.subtle,
    },
    verseEyebrow: {
      ...typography.eyebrow,
      color: c.inkFaded,
    },
    verseText: {
      ...typography.cardTitle,
      color: c.ink,
      marginTop: spacing.sm,
    },
    verseRef: {
      ...typography.meta,
      color: c.inkFaded,
      marginTop: spacing.xs,
    },
  });
}
