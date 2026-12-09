import { useEffect, useMemo } from 'react';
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
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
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
import { useAuthStore } from '@/store/auth';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';

export default function RollcallLanding() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const caps = useCapabilities();
  const branchId = user?.homeBranchId;

  // Registers you may TAKE, not fellowships you belong to.
  //
  // This screen used to query `{ memberId }` — the fellowships the caller is a
  // MEMBER of — while the meeting screen it leads to and the API that records
  // the register both require `fellowship:write`. Three different definitions
  // of who may take a register, so a member of one fellowship was redirected
  // into a screen that bounced them straight back, and anyone holding an
  // unrelated grant (a Membership Admin, a mentor) was shown "No fellowships
  // to lead". The filter below asks the same question the API asks, per row,
  // through the one matcher.
  const canTakeAnyRegister =
    caps.systemRole === 'admin' ||
    caps.grantsOf('FellowshipLeader').length > 0 ||
    (!!branchId && caps.has('branch:write', { kind: 'branch', id: branchId }));
  useRequireCapability(canTakeAnyRegister);

  const fellowships = useQuery({
    queryKey: ['fellowships', 'can-register', branchId],
    enabled: canTakeAnyRegister && !!branchId,
    queryFn: async () => {
      const res = await api.fellowships.list({ branchId: branchId!, limit: 100 });
      return res.data?.data ?? [];
    },
  });

  const rows = useMemo(
    () =>
      (fellowships.data ?? []).filter(
        (f) =>
          caps.systemRole === 'admin' ||
          caps.has('fellowship:write', { kind: 'fellowship', id: f.id, branchId: f.branchId }) ||
          caps.has('branch:write', { kind: 'branch', id: f.branchId }),
      ),
    [fellowships.data, caps],
  );

  // Single-fellowship users skip straight to the meeting picker.
  useEffect(() => {
    if (rows.length === 1) {
      router.replace(`/rollcall/${rows[0]!.id}`);
    }
  }, [rows, router]);

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Fellowship attendance</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={fellowships.isFetching}
            onRefresh={() => fellowships.refetch()}
            tintColor={c.primary}
          />
        }
      >
        <View style={styles.introBlock}>
          <Text style={styles.introTitle}>Take the register</Text>
          <Text style={styles.introMeta}>
            Pick a fellowship, then mark attendance for its next meeting.
          </Text>
        </View>

        {fellowships.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.xl }} />
        ) : null}

        {!fellowships.isLoading && rows.length === 0 ? (
          <Card padding="md">
            <EmptyState
              title="No registers to take"
              message="Taking a register is for a fellowship's leader or co-leader. Ask a branch admin if you should be leading one."
            />
          </Card>
        ) : null}

        {rows.length > 1 ? (
          <View style={styles.list}>
            {rows.map((f) => (
              <Pressable key={f.id} onPress={() => router.push(`/rollcall/${f.id}`)}>
                <Card padding="md" style={styles.rowCard}>
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.rowTitle} numberOfLines={1}>
                      {f.fellowshipName}
                    </Text>
                    {f.branchName ? (
                      <Text style={styles.rowMeta} numberOfLines={1}>
                        {f.branchName}
                      </Text>
                    ) : null}
                  </View>
                  <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
                </Card>
              </Pressable>
            ))}
          </View>
        ) : null}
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
    gap: spacing.lg,
  },
  introBlock: { gap: 2 },
  introTitle: { ...typography.screenTitle, color: c.ink },
  introMeta: { ...typography.meta, color: c.inkMuted },
  list: { gap: spacing.sm },
  rowCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

