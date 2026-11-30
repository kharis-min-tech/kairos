import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Calendar, ChevronLeft, ChevronRight, ClipboardList } from 'lucide-react-native';
import {
  Button,
  Card,
  radii,
  spacing,
  typography,
  useColors,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { useCapabilities } from '@/lib/capabilities';
import { formatFellowshipMeetingDate } from '@/lib/fellowship-meetings';

export default function FellowshipMeetingDetail() {
  const { id, meetingId } = useLocalSearchParams<{ id: string; meetingId: string }>();
  const router = useRouter();
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const caps = useCapabilities();
  const meetings = useQuery({
    queryKey: ['fellowships', id, 'meetings'],
    enabled: !!id && !!meetingId,
    queryFn: async () => (await api.fellowships.meetings.list(id!)).data ?? [],
  });
  const meeting = meetings.data?.find((row) => row.id === meetingId);
  const canOpenRegister = !!id && caps.has('fellowship:write', { kind: 'fellowship', id });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Go back"
          onPress={() => {
            if (router.canGoBack()) router.back();
            else router.replace(id ? `/fellowships/${id}` : '/fellowships');
          }}
          style={styles.headerButton}
        >
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Meeting details</Text>
        <View style={styles.headerButton} />
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        {meeting ? (
          <>
            <Card padding="lg" style={styles.card}>
              <View style={styles.icon}>
                <Calendar color={c.primary} size={22} strokeWidth={1.6} />
              </View>
              <Text accessibilityRole="header" style={styles.title}>
                {meeting.meetingTitle || 'Fellowship meeting'}
              </Text>
              <Text style={styles.date}>{formatFellowshipMeetingDate(meeting.meetingDate, true)}</Text>
              {meeting.location ? <Detail label="Location" value={meeting.location} /> : null}
              {meeting.meetingTopic ? <Detail label="Topic" value={meeting.meetingTopic} /> : null}
              {meeting.durationMinutes ? (
                <Detail label="Duration" value={`${meeting.durationMinutes} min`} />
              ) : null}
              {canOpenRegister && meeting.meetingNotes ? (
                <Detail label="Notes" value={meeting.meetingNotes} />
              ) : null}
            </Card>
            {canOpenRegister ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => router.push(`/rollcall/${id}/${meeting.id}`)}
                style={({ pressed }) => [styles.register, pressed && styles.pressed]}
              >
                <ClipboardList color={c.primary} size={20} strokeWidth={1.7} />
                <Text style={styles.registerTitle}>Open register</Text>
                <ChevronRight color={c.inkFaded} size={17} strokeWidth={1.7} />
              </Pressable>
            ) : null}
          </>
        ) : meetings.isLoading ? (
          <ActivityIndicator accessibilityLabel="Loading meeting" color={c.primary} />
        ) : (
          <Card padding="md" style={styles.card}>
            <Text style={styles.date}>
              {meetings.isError ? 'Could not load the meeting.' : 'Meeting not found.'}
            </Text>
            {meetings.isError ? (
              <Button label="Try again" variant="outline" onPress={() => { void meetings.refetch(); }} />
            ) : null}
          </Card>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.detail}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.value}>{value}</Text>
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.page },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      paddingHorizontal: spacing.sm,
    },
    headerButton: { alignItems: 'center', justifyContent: 'center', width: 44, height: 48 },
    headerTitle: { ...typography.cardTitle, color: c.ink, flex: 1, textAlign: 'center' },
    content: { padding: spacing.lg, gap: spacing.md },
    card: { gap: spacing.sm },
    icon: {
      width: 42,
      height: 42,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: radii.md,
      backgroundColor: c.subtle,
    },
    title: { ...typography.screenTitle, color: c.ink },
    date: { ...typography.body, color: c.inkMuted },
    detail: { gap: spacing.xs, paddingTop: spacing.sm },
    label: { ...typography.meta, color: c.inkMuted },
    value: { ...typography.body, color: c.ink },
    register: {
      minHeight: 52,
      flexDirection: 'row',
      alignItems: 'center',
      padding: spacing.md,
      gap: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: c.card,
    },
    registerTitle: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
    pressed: { backgroundColor: c.subtle },
  });
}
