import { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Calendar, MapPin, UsersRound } from 'lucide-react-native';
import {
  Button,
  Avatar,
  Badge,
  Card,
  EmptyState,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { NEW_BELIEVER_STAGE_LABEL, type NewBelieverStageValue } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';
import { FellowshipMeetingList } from '@/components/fellowship-meeting-list';

export default function MyFellowship() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const memberId = user?.id;

  const list = useQuery({
    queryKey: ['my-fellowships', memberId],
    enabled: !!memberId,
    queryFn: async () => {
      const res = await api.fellowships.list({ memberId, limit: 20 });
      return res.data?.data ?? [];
    },
  });

  const fellowships = list.data ?? [];
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = fellowships.find((f) => f.id === activeId) ?? fellowships[0] ?? null;

  const members = useQuery({
    queryKey: ['fellowship-members', active?.id],
    enabled: !!active?.id,
    queryFn: async () => (await api.fellowships.members.list(active!.id)).data ?? [],
  });

  const meetings = useQuery({
    queryKey: ['fellowships', active?.id, 'meetings'],
    enabled: !!active?.id,
    queryFn: async () => (await api.fellowships.meetings.list(active!.id)).data ?? [],
  });


  const refresh = () => {
    list.refetch();
    members.refetch();
    meetings.refetch();
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>My fellowship</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={list.isFetching || members.isFetching || meetings.isFetching}
            onRefresh={refresh}
            tintColor={c.primary}
          />
        }
      >
        {list.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : null}

        {!list.isLoading && fellowships.length === 0 ? (
          <NoFellowship />
        ) : null}

        {fellowships.length > 1 ? (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            style={styles.chipsScroll}
            contentContainerStyle={styles.chipsRow}
          >
            {fellowships.map((f) => {
              const isActive = (active?.id ?? fellowships[0]?.id) === f.id;
              return (
                <Pressable
                  key={f.id}
                  onPress={() => setActiveId(f.id)}
                  style={[styles.chip, isActive && styles.chipActive]}
                >
                  <Text style={[styles.chipLabel, isActive && styles.chipLabelActive]}>
                    {f.fellowshipName}
                  </Text>
                </Pressable>
              );
            })}
          </ScrollView>
        ) : null}

        {active ? (
          <>
            <Card padding="lg" style={styles.heroCard}>
              <Text style={styles.heroEyebrow}>
                {active.fellowshipType.toUpperCase()}
              </Text>
              <Text style={styles.heroTitle}>{active.fellowshipName}</Text>
              {active.branchName ? (
                <Text style={styles.heroBranch}>{active.branchName}</Text>
              ) : null}

              <View style={styles.heroMetaRow}>
                {active.meetingDay || active.meetingTime ? (
                  <View style={styles.heroMetaItem}>
                    <Calendar color={c.inkMuted} size={14} strokeWidth={1.5} />
                    <Text style={styles.heroMetaText}>
                      {[active.meetingDay, active.meetingTime].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                ) : null}
                {active.meetingSchedule ? (
                  <View style={styles.heroMetaItem}>
                    <MapPin color={c.inkMuted} size={14} strokeWidth={1.5} />
                    <Text style={styles.heroMetaText}>{active.meetingSchedule}</Text>
                  </View>
                ) : null}
              </View>

              {active.leaderFirstName ? (
                <View style={styles.leaderRow}>
                  <Avatar
                    size="sm"
                    firstName={active.leaderFirstName ?? undefined}
                    lastName={active.leaderLastName ?? undefined}
                  />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.leaderEyebrow}>LEADER</Text>
                    <Text style={styles.leaderName}>
                      {active.leaderFirstName} {active.leaderLastName ?? ''}
                    </Text>
                  </View>
                </View>
              ) : null}
            </Card>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionIconTile}>
                  <Calendar color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.sectionHeaderText}>Meetings</Text>
              </View>
              <FellowshipMeetingList
                key={active.id}
                fellowshipId={active.id}
                meetings={meetings.data}
                isLoading={meetings.isLoading}
                isError={meetings.isError}
              />
            </View>

            <View style={styles.section}>
              <View style={styles.sectionHeader}>
                <View style={styles.sectionIconTile}>
                  <UsersRound color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.sectionHeaderText}>
                  Members
                </Text>
                <Badge label={String(members.data?.length ?? 0)} variant="neutral" size="sm" />
              </View>
              {members.isLoading ? (
                <ActivityIndicator color={c.primary} style={{ marginTop: spacing.md }} />
              ) : (members.data ?? []).length === 0 ? (
                <Text style={styles.emptyLine}>No members recorded yet.</Text>
              ) : (
                <View style={styles.memberList}>
                  {(members.data ?? []).map((m) => (
                    <Pressable
                      key={m.id}
                      onPress={() => router.push(`/members/${m.memberId}` as never)}
                      style={styles.memberRow}
                    >
                      <Avatar
                        size="sm"
                        photoUrl={m.memberPhotoUrl ?? undefined}
                        firstName={m.memberFirstName}
                        lastName={m.memberLastName}
                      />
                      <View style={{ flex: 1 }}>
                        <Text style={styles.memberName}>
                          {m.memberFirstName} {m.memberLastName}
                        </Text>
                        {m.nbStage ? (
                          <Text style={styles.memberMeta}>
                            New Believer ·{' '}
                            {NEW_BELIEVER_STAGE_LABEL[
                              m.nbStage as NewBelieverStageValue
                            ] ?? m.nbStage}
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  ))}
                </View>
              )}
            </View>
          </>
        ) : null}
      </ScrollView>
    </SafeAreaView>
  );
}

function NoFellowship() {
  const router = useRouter();
  return (
    <Card padding="md">
      <EmptyState
        variant="screen"
        title="You&apos;re not in a fellowship yet"
        message="Find a fellowship near you and ask to join. The leader reviews each request, and once you are in, its details, members and upcoming meetings show up here."
        action={
          <Button
            label="Find a fellowship"
            variant="secondary"
            onPress={() => router.push('/fellowships')}
          />
        }
      />
    </Card>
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
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  chipsScroll: { flexGrow: 0, flexShrink: 0 },
  chipsRow: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingRight: spacing.lg,
    alignItems: 'center',
  },
  chip: {
    paddingHorizontal: spacing.md,
    height: 32,
    justifyContent: 'center',
    borderRadius: radii.pill,
    backgroundColor: c.subtle,
  },
  chipActive: { backgroundColor: c.primary },
  chipLabel: { ...typography.meta, color: c.ink, fontWeight: '500' },
  chipLabelActive: { color: '#ffffff' },
  heroCard: {
    borderRadius: radii.lg,
    gap: spacing.xs,
  },
  heroEyebrow: {
    ...typography.eyebrow,
    color: c.primary,
    letterSpacing: 1.2,
  },
  heroTitle: {
    ...typography.screenTitle,
    color: c.ink,
  },
  heroBranch: {
    ...typography.meta,
    color: c.inkMuted,
  },
  heroMetaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.sm,
  },
  heroMetaItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  heroMetaText: {
    ...typography.meta,
    color: c.inkMuted,
  },
  leaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    marginTop: spacing.md,
    paddingTop: spacing.md,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.divider,
  },
  leaderEyebrow: {
    ...typography.eyebrow,
    color: c.inkMuted,
  },
  leaderName: {
    ...typography.body,
    color: c.ink,
    fontWeight: '600',
  },
  section: {
    gap: spacing.sm,
  },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionIconTile: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(93,63,211,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionHeaderText: {
    ...typography.cardTitle,
    color: c.ink,
    flex: 1,
  },
  memberList: {
    gap: spacing.xs,
  },
  memberRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.card,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  memberName: { ...typography.body, color: c.ink },
  memberMeta: { ...typography.meta, color: c.inkMuted },
  emptyLine: {
    ...typography.body,
    color: c.inkMuted,
    padding: spacing.md,
  },
});
}

