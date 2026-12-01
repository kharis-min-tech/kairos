import { useState } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Text, View } from 'react-native';
import { useRouter, type Href } from 'expo-router';
import { ChevronDown, ChevronRight, ChevronUp } from 'lucide-react-native';
import {
  radii,
  spacing,
  typography,
  useColors,
  useTheme,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import type { FellowshipMeeting } from '@kairos/types';
import { fellowshipMeetingCalendarDate, formatFellowshipMeetingDate, groupFellowshipMeetings } from '@/lib/fellowship-meetings';

const RECENT_MEETING_COUNT = 4;

export function FellowshipMeetingList({
  fellowshipId,
  meetings,
  isLoading,
  isError,
}: {
  fellowshipId: string;
  meetings: FellowshipMeeting[] | undefined;
  isLoading: boolean;
  isError: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const [showOlder, setShowOlder] = useState(false);
  const { upcoming, past } = groupFellowshipMeetings(meetings ?? []);

  if (isLoading) {
    return <ActivityIndicator accessibilityLabel="Loading meetings" color={c.primary} />;
  }
  if (isError && !meetings) {
    return <Text style={styles.empty}>Could not load meetings. Pull down to try again.</Text>;
  }
  if (upcoming.length + past.length === 0) {
    return <Text style={styles.empty}>No meetings logged yet.</Text>;
  }

  const visiblePast = showOlder ? past : past.slice(0, RECENT_MEETING_COUNT);
  return (
    <>
      {upcoming.length > 0 ? (
        <View style={styles.list}>
          <Text style={styles.label}>Upcoming</Text>
          {upcoming.map((meeting) => (
            <FellowshipMeetingRow key={meeting.id} fellowshipId={fellowshipId} meeting={meeting} upcoming />
          ))}
        </View>
      ) : null}
      {visiblePast.length > 0 ? (
        <View style={styles.list}>
          <Text style={styles.label}>{showOlder ? 'Past' : 'Recent'}</Text>
          {visiblePast.map((meeting) => (
            <FellowshipMeetingRow key={meeting.id} fellowshipId={fellowshipId} meeting={meeting} />
          ))}
          {past.length > RECENT_MEETING_COUNT ? (
            <Pressable
              accessibilityRole="button"
              accessibilityState={{ expanded: showOlder }}
              onPress={() => setShowOlder((current) => !current)}
              style={({ pressed }) => [styles.historyButton, pressed && styles.pressed]}
            >
              <Text style={styles.historyButtonLabel}>
                {showOlder ? 'Show fewer meetings' : 'Show older meetings'}
              </Text>
              {showOlder ? <ChevronUp color={c.primary} size={16} /> : <ChevronDown color={c.primary} size={16} />}
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </>
  );
}

function FellowshipMeetingRow({
  fellowshipId,
  meeting,
  upcoming = false,
}: {
  fellowshipId: string;
  meeting: FellowshipMeeting;
  upcoming?: boolean;
}) {
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const { colors: c, scheme } = useTheme();
  const accent = scheme === 'dark' ? c.primaryLight : c.primary;
  const { day, month } = fellowshipMeetingCalendarDate(meeting.meetingDate);
  const title = meeting.meetingTitle || 'Fellowship meeting';
  const date = formatFellowshipMeetingDate(meeting.meetingDate);

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={[title, date, meeting.location].filter(Boolean).join(', ')}
      accessibilityHint="Opens meeting details"
      onPress={() => router.push(`/fellowships/${fellowshipId}/meetings/${meeting.id}` as Href)}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}
    >
      <View accessible={false} style={[styles.dateTile, upcoming && styles.upcomingTile]}>
        <Text style={[styles.dateMonth, upcoming && { color: accent }]}>{month}</Text>
        <Text style={[styles.dateDay, upcoming && { color: accent }]}>{day}</Text>
      </View>
      <View style={styles.copy}>
        <Text style={styles.title}>{title}</Text>
        <Text style={styles.meta}>{[date, meeting.location].filter(Boolean).join(' · ')}</Text>
      </View>
      <ChevronRight color={c.inkFaded} size={17} strokeWidth={1.7} />
    </Pressable>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    list: { gap: spacing.xs },
    label: { ...typography.eyebrow, color: c.inkMuted },
    empty: { ...typography.body, color: c.inkMuted, padding: spacing.md },
    historyButton: {
      minHeight: 44,
      alignSelf: 'flex-start',
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      borderRadius: radii.md,
      paddingHorizontal: spacing.sm,
    },
    historyButtonLabel: { ...typography.body, color: c.primary, fontWeight: '600' },
    row: {
      minHeight: 64,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      padding: spacing.md,
      borderRadius: radii.md,
      backgroundColor: c.card,
    },
    pressed: { backgroundColor: c.subtle },
    dateTile: {
      minWidth: 46,
      minHeight: 47,
      paddingHorizontal: spacing.xs,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.md,
      backgroundColor: c.subtle,
    },
    upcomingTile: { backgroundColor: c.primaryTint },
    dateMonth: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },
    dateDay: { ...typography.cardTitle, color: c.ink },
    copy: { flex: 1, gap: spacing.xs },
    title: { ...typography.body, color: c.ink, fontWeight: '600' },
    meta: { ...typography.meta, color: c.inkMuted },
  });
}
