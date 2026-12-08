import { useMemo, useState } from 'react';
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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, Calendar, MapPin, User } from 'lucide-react-native';
import {
  Avatar,
  Badge,
  Card,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import type { ServiceAttendanceRow } from '@kairos/types';
import {
  DirectoryFilterGroup,
  DirectoryFilterOption,
  DirectoryFilterSheet,
} from '@/components/directory-filter-sheet';
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { api } from '@/lib/api-client';

const STATUS_OPTIONS = ['all', 'Present', 'Late', 'Virtual'] as const;
type StatusFilter = (typeof STATUS_OPTIONS)[number];
const EMPTY_ROWS: ServiceAttendanceRow[] = [];

const STATUS_TONE: Record<string, 'success' | 'gold' | 'info' | 'neutral'> = {
  Present: 'success',
  Late: 'gold',
  Virtual: 'info',
};

export default function AttendanceServiceDetail() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all');
  const [draftStatus, setDraftStatus] = useState<StatusFilter | null>(null);

  const service = useQuery({
    queryKey: ['attendance', 'service', id],
    enabled: !!id,
    queryFn: async () => (await api.attendance.getService(id!)).data ?? null,
  });

  const attendance = useQuery({
    queryKey: ['attendance', 'service', id, 'records'],
    enabled: !!id,
    queryFn: async () => (await api.attendance.listAttendance(id!)).data ?? [],
  });

  const rows = attendance.data ?? EMPTY_ROWS;
  const filtered = useMemo(() => {
    if (statusFilter === 'all') return rows;
    return rows.filter((r) => r.attendanceStatus === statusFilter);
  }, [rows, statusFilter]);

  const counts = useMemo(() => {
    const c: Record<string, number> = { Present: 0, Late: 0, Virtual: 0 };
    rows.forEach((r) => {
      c[r.attendanceStatus] = (c[r.attendanceStatus] ?? 0) + 1;
    });
    return c;
  }, [rows]);
  const total = rows.length;

  const loading = service.isLoading || attendance.isLoading;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Service</Text>
        <View style={{ width: 24 }} />
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={service.isFetching || attendance.isFetching}
            onRefresh={() => {
              service.refetch();
              attendance.refetch();
            }}
            tintColor={c.primary}
          />
        }
      >
        {loading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : !service.data ? (
          <Text style={styles.emptyText}>Service not found.</Text>
        ) : (
          <>
            <Card padding="md" style={{ gap: spacing.sm }}>
              <Text style={styles.stageLabel}>
                {service.data.serviceType.toUpperCase()}
              </Text>
              <Text style={styles.title}>
                {service.data.serviceTitle ?? service.data.serviceType}
              </Text>
              <View style={styles.metaRow}>
                <View style={styles.metaItem}>
                  <Calendar color={c.inkMuted} size={14} strokeWidth={1.5} />
                  <Text style={styles.metaText}>
                    {formatShortDate(service.data.serviceDate)}
                  </Text>
                </View>
                {service.data.branchName ? (
                  <View style={styles.metaItem}>
                    <MapPin color={c.inkMuted} size={14} strokeWidth={1.5} />
                    <Text style={styles.metaText}>{service.data.branchName}</Text>
                  </View>
                ) : null}
                {service.data.preacherName ? (
                  <View style={styles.metaItem}>
                    <User color={c.inkMuted} size={14} strokeWidth={1.5} />
                    <Text style={styles.metaText}>{service.data.preacherName}</Text>
                  </View>
                ) : null}
              </View>
              {service.data.topic ? (
                <Text style={styles.topic}>&ldquo;{service.data.topic}&rdquo;</Text>
              ) : null}
            </Card>

            <View style={styles.summaryRow}>
              <SummaryTile label="Total" value={total} tone={c.primary} />
              <SummaryTile label="Present" value={counts.Present ?? 0} tone={c.success} />
              <SummaryTile label="Late" value={counts.Late ?? 0} tone={c.gold} />
              <SummaryTile label="Virtual" value={counts.Virtual ?? 0} tone={c.info} />
            </View>

            <DirectoryToolbar
              style={styles.attendanceToolbar}
              filters={statusFilter === 'all' ? [] : [{ label: statusFilter, onRemove: () => setStatusFilter('all') }]}
              expanded={draftStatus !== null}
              onOpenFilters={() => setDraftStatus(statusFilter)}
            />

            {filtered.length === 0 ? (
              <Text style={styles.emptyText}>
                {statusFilter === 'all' ? 'No attendance records.' : 'No attendance records match this status.'}
              </Text>
            ) : (
              filtered.map((r) => <AttendeeRow key={r.memberId} row={r} onPress={() => router.push(`/members/${r.memberId}` as never)} />)
            )}
          </>
        )}
      </ScrollView>
      <DirectoryFilterSheet
        visible={draftStatus !== null}
        onClose={() => setDraftStatus(null)}
        onReset={() => setDraftStatus('all')}
        onApply={() => {
          if (draftStatus !== null) setStatusFilter(draftStatus);
          setDraftStatus(null);
        }}
      >
        <DirectoryFilterGroup label="Attendance status">
          {STATUS_OPTIONS.map((option) => (
            <DirectoryFilterOption
              key={option}
              label={option === 'all' ? 'All statuses' : option}
              selected={draftStatus === option}
              onPress={() => setDraftStatus(option)}
            />
          ))}
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>
    </SafeAreaView>
  );
}

function SummaryTile({ label, value, tone }: { label: string; value: number; tone: string }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.summaryTile}>
      <Text style={[styles.summaryValue, { color: tone }]}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function AttendeeRow({
  row,
  onPress,
}: {
  row: ServiceAttendanceRow;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const tone = STATUS_TONE[row.attendanceStatus] ?? 'neutral';
  return (
    <Pressable onPress={onPress}>
      <Card padding="md" style={styles.row}>
        <Avatar size="sm" firstName={row.memberFirstName} lastName={row.memberLastName} />
        <View style={{ flex: 1 }}>
          <Text style={styles.rowName}>
            {row.memberFirstName} {row.memberLastName}
          </Text>
          {row.isFirstTimeVisitor ? (
            <Text style={styles.rowMeta}>First-time visitor</Text>
          ) : row.arrivalTime ? (
            <Text style={styles.rowMeta}>
              Arrived{' '}
              {new Date(row.arrivalTime).toLocaleTimeString('en-GB', {
                hour: '2-digit',
                minute: '2-digit',
              })}
            </Text>
          ) : null}
        </View>
        <Badge label={row.attendanceStatus} variant={tone} size="sm" />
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
    gap: spacing.md,
  },
  emptyText: {
    ...typography.body,
    color: c.inkMuted,
    textAlign: 'center',
    marginTop: spacing.xl,
  },

  stageLabel: {
    ...typography.eyebrow,
    color: c.primary,
    letterSpacing: 1.2,
  },
  title: { ...typography.cardTitle, color: c.ink },
  metaRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.md,
    marginTop: spacing.xs,
  },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metaText: { ...typography.meta, color: c.inkMuted },
  topic: {
    ...typography.body,
    color: c.inkMuted,
    fontStyle: 'italic',
    marginTop: spacing.xs,
  },

  summaryRow: { flexDirection: 'row', gap: spacing.xs },
  summaryTile: {
    flex: 1,
    backgroundColor: c.card,
    borderRadius: radii.md,
    padding: spacing.sm,
    alignItems: 'flex-start',
  },
  summaryValue: { fontSize: 18, fontWeight: '800' },
  summaryLabel: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },

  attendanceToolbar: { paddingHorizontal: 0, marginBottom: 0 },

  row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
  rowName: { ...typography.body, color: c.ink, fontWeight: '600' },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

