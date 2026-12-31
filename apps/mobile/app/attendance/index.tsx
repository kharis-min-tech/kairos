import { useMemo } from 'react';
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
import {
  DateFilterCalendar,
  useDateFilter,
  localDay,
} from '@/components/date-filter-calendar';
import { ChevronLeft, ChevronRight, Plus, Calendar } from 'lucide-react-native';
import {
  EmptyState,
  Badge,
  Card,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import type { ServiceSummary } from '@kairos/types';
import { api } from '@/lib/api-client';
import { usePagedQuery } from '@/lib/use-paged-query';
import { ListFooter } from '@/components/list-footer';
import { useCapabilities } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';

function isFuture(iso: string): boolean {
  return new Date(iso).getTime() >= Date.now() - 6 * 60 * 60 * 1000;
}

export default function AttendanceServicesList() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const caps = useCapabilities();
  const homeBranchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  // Creating a service = writing to the branch schedule. Same gate as any
  // branch-level admin action.
  const canCreateService =
    caps.systemRole === 'admin' || (!!homeBranchId && caps.has('branch:write', { kind: 'branch', id: homeBranchId }));

  /**
   * Services accumulate for as long as the branch meets, and this list had
   * no window of any kind: it asked for fifty and the fifty-first service was
   * unreachable from the screen. Web's equivalent is bounded by a calendar
   * month, which is why only this one grew.
   *
   * Pages accumulate, so the date filter below still works across everything
   * loaded, and the footer says how much of the schedule that is.
   */
  const services = usePagedQuery<ServiceSummary>({
    queryKey: ['attendance', 'services', 'browse'],
    fetchPage: (page, limit) => api.attendance.listServices({ page, limit }),
  });

  const rows = services.rows;
  // The filter narrows before the upcoming/past split, so both groups show
  // only the chosen span rather than one of them quietly ignoring it.
  const dateFilter = useDateFilter(rows, (s) => localDay(s.serviceDate));
  const visible = dateFilter.filtered;
  const upcoming = useMemo(
    () =>
      visible
        .filter((s) => isFuture(s.serviceDate))
        .sort(
          (a, b) => new Date(a.serviceDate).getTime() - new Date(b.serviceDate).getTime(),
        ),
    [visible],
  );
  const past = useMemo(
    () =>
      visible
        .filter((s) => !isFuture(s.serviceDate))
        .sort(
          (a, b) => new Date(b.serviceDate).getTime() - new Date(a.serviceDate).getTime(),
        ),
    [visible],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Services</Text>
        {canCreateService ? (
          <Pressable
            onPress={() => router.push('/attendance/new' as never)}
            hitSlop={8}
            accessibilityLabel="Create service"
          >
            <Plus color={c.primary} size={22} strokeWidth={1.5} />
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={services.isFetching}
            onRefresh={() => services.refetch()}
            tintColor={c.primary}
          />
        }
      >
        {services.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : rows.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              title="No services yet"
              message="Create the first service to start recording attendance."
            />
          </Card>
        ) : (
          <>
            <DateFilterCalendar
              state={dateFilter}
              label="Filter services by date"
              noun="services"
            />
            {upcoming.length > 0 ? (
              <View style={styles.group}>
                <Text style={styles.groupHeader}>Upcoming</Text>
                {upcoming.map((s) => (
                  <ServiceRow
                    key={s.id}
                    service={s}
                    onPress={() => router.push(`/attendance/${s.id}` as never)}
                  />
                ))}
              </View>
            ) : null}
            {past.length > 0 ? (
              <View style={styles.group}>
                <Text style={styles.groupHeader}>Past</Text>
                {past.map((s) => (
                  <ServiceRow
                    key={s.id}
                    service={s}
                    onPress={() => router.push(`/attendance/${s.id}` as never)}
                  />
                ))}
              </View>
            ) : null}
            <ListFooter query={services} noun="services" />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ServiceRow({
  service,
  onPress,
}: {
  service: ServiceSummary;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const time = new Date(service.serviceDate).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  return (
    <Pressable onPress={onPress}>
      <Card padding="md" style={styles.row}>
        <View style={{ flex: 1, gap: 4 }}>
          <View style={styles.rowTitleLine}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {service.serviceTitle ?? service.serviceType}
            </Text>
          </View>
          <Text style={styles.rowMeta}>
            {service.serviceType} · {formatShortDate(service.serviceDate)} · {time}
            {service.branchName ? ` · ${service.branchName}` : ''}
          </Text>
        </View>
        <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
      </Card>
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
  container: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  group: { gap: spacing.sm },
  groupHeader: {
    ...typography.eyebrow,
    color: c.inkMuted,
    paddingHorizontal: spacing.xs,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTitle: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

