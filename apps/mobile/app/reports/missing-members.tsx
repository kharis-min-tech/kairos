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
import { ChevronLeft } from 'lucide-react-native';
import {
  EmptyState,
  Card,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { DirectorySingleFilter } from '@/components/directory-single-filter';

const WINDOWS = ([3, 4, 6, 8, 12] as const).map((value) => ({
  value,
  label: `${value} services`,
}));
type WindowChoice = (typeof WINDOWS)[number]['value'];

export default function MissingMembersFullList() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const [services, setServices] = useState<WindowChoice>(3);

  const rows = useQuery({
    queryKey: ['attendance', 'reports', 'missing-members', 'full', services],
    queryFn: async () =>
      (await api.attendance.missingMembers({ services })).data ?? [],
  });

  const data = rows.data ?? [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Not seen recently</Text>
        <View style={{ width: 24 }} />
      </View>

      <DirectorySingleFilter
        label="Recent services"
        options={WINDOWS}
        value={services}
        defaultValue={3}
        onChange={setServices}
      />

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={rows.isFetching}
            onRefresh={() => rows.refetch()}
            tintColor={c.primary}
          />
        }
      >
        {rows.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : data.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              title="All accounted for"
              message={`Everyone attended in the last ${services} services.`}
            />
          </Card>
        ) : (
          <>
            <Text style={styles.countLabel}>
              {data.length} member{data.length === 1 ? '' : 's'} missing across the last {services} services
            </Text>
            {data.map((m, idx) => (
              <Pressable
                key={m.memberId}
                onPress={() => router.push(`/members/${m.memberId}` as never)}
              >
                <Card padding="md" style={styles.row}>
                  <View style={styles.rank}>
                    <Text style={styles.rankNum}>{idx + 1}</Text>
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text style={styles.name}>
                      {m.firstName} {m.lastName}
                    </Text>
                    <Text style={styles.meta}>
                      {m.missedStreak === 1
                        ? 'missed the last service'
                        : `missed ${m.missedStreak} in a row`}
                    </Text>
                  </View>
                  <View
                    style={[
                      styles.streakPill,
                      m.missedStreak >= 3 ? styles.streakPillHot : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.streakLabel,
                        m.missedStreak >= 3 ? styles.streakLabelHot : null,
                      ]}
                    >
                      {m.missedStreak}
                    </Text>
                  </View>
                </Card>
              </Pressable>
            ))}
          </>
        )}
      </ScrollView>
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
  container: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  countLabel: {
    ...typography.meta,
    color: c.inkMuted,
    paddingHorizontal: spacing.xs,
    marginBottom: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rank: {
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: c.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rankNum: { fontSize: 11, fontWeight: '700', color: c.inkMuted },
  name: { ...typography.body, color: c.ink, fontWeight: '600' },
  meta: { ...typography.meta, color: c.inkMuted },
  streakPill: {
    minWidth: 36,
    height: 28,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.pill,
    backgroundColor: c.divider,
    alignItems: 'center',
    justifyContent: 'center',
  },
  streakPillHot: { backgroundColor: c.danger },
  streakLabel: { fontSize: 13, fontWeight: '700', color: c.ink },
  streakLabelHot: { color: '#ffffff' },
});
}

