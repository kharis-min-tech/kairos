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
import { useRouter } from 'expo-router';
import { useInfiniteQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Check, Archive } from 'lucide-react-native';
import {
  EmptyState,
  Avatar,
  Badge,
  Button,
  Card,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import { api } from '@/lib/api-client';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';
import { alert } from '@/lib/alert';

const PAGE_SIZE = 50;

/**
 * Dormant attendees — visitors captured from altar-call / first-timer forms
 * who never enrolled in the New Believers pipeline. Leaders review them here
 * to either promote (via NB enrollment elsewhere) or archive in bulk.
 */
export default function FormsAttendees() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const qc = useQueryClient();

  const caps = useCapabilities();
  const branchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  const canAccess =
    caps.systemRole === 'admin' ||
    (!!branchId && caps.has('branch:write', { kind: 'branch', id: branchId }));
  useRequireCapability(canAccess);

  const rows = useInfiniteQuery({
    queryKey: ['forms', 'attendees', 'dormant'],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.forms.attendees.dormant({ page: pageParam, limit: PAGE_SIZE });
      return res.data!;
    },
    getNextPageParam: (last) => {
      const page = last.meta?.page ?? 1;
      const totalPages = last.meta?.totalPages ?? 1;
      return page < totalPages ? page + 1 : undefined;
    },
  });

  const [selected, setSelected] = useState<Set<string>>(new Set());

  // Pages accumulate rather than replace, so every selected row stays on
  // screen and "Archive N" keeps meaning what it says.
  const list = useMemo(
    () => (rows.data?.pages ?? []).flatMap((p) => p.data),
    [rows.data],
  );
  const total = rows.data?.pages[0]?.meta?.total ?? list.length;

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  const archive = useMutation({
    mutationFn: async () => {
      const memberIds = Array.from(selected);
      if (memberIds.length === 0) return { archived: 0 };
      const res = await api.forms.attendees.archive({ memberIds });
      if (!res.success) throw new Error(res.message ?? 'Archive failed');
      return res.data ?? { archived: 0 };
    },
    onSuccess: (res) => {
      qc.invalidateQueries({ queryKey: ['forms', 'attendees'] });
      setSelected(new Set());
      alert.info('Archived', `${res.archived} attendee${res.archived === 1 ? '' : 's'} archived.`);
    },
    onError: (e: Error) => alert.info('Archive failed', e.message ?? 'Please try again.'),
  });

  async function confirmArchive() {
    if (selected.size === 0) return;
    const ok = await alert.confirm({
      title: `Archive ${selected.size}?`,
      message: 'They will no longer show up in dormant lists. Their form submissions stay in the record.',
      confirmLabel: 'Archive',
      destructive: true,
    });
    if (ok) archive.mutate();
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Dormant attendees</Text>
        <View style={{ width: 24 }} />
      </View>

      <Text style={styles.subMeta}>
        Attendees captured from forms who never enrolled in the New Believers
        pipeline. Select and archive to declutter the list.
      </Text>

      {list.length > 0 ? (
        <Text style={styles.subMeta}>
          Showing {list.length} of {total}
        </Text>
      ) : null}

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
        ) : list.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              title="All caught up"
              message="No dormant attendees to review right now."
            />
          </Card>
        ) : (
          list.map((a) => {
            const isSelected = selected.has(a.id);
            return (
              <Pressable key={a.id} onPress={() => toggle(a.id)}>
                <Card
                  padding="md"
                  style={[styles.row, isSelected && styles.rowSelected]}
                >
                  <View style={[styles.check, isSelected && styles.checkOn]}>
                    {isSelected ? (
                      <Check color="#ffffff" size={12} strokeWidth={2.5} />
                    ) : null}
                  </View>
                  <Avatar size="sm" firstName={a.firstName} lastName={a.lastName} />
                  <View style={{ flex: 1, gap: 2 }}>
                    <Text style={styles.name}>
                      {a.firstName} {a.lastName}
                    </Text>
                    <Text style={styles.meta}>
                      {a.phone ?? '—'} · captured {formatShortDate(a.createdAt)}
                    </Text>
                  </View>
                  {a.hasEnrollment ? (
                    <Badge label="Enrolled" variant="success" size="sm" />
                  ) : null}
                </Card>
              </Pressable>
            );
          })
        )}

        {rows.hasNextPage ? (
          <Button
            label={rows.isFetchingNextPage ? 'Loading…' : 'Load more'}
            variant="secondary"
            onPress={() => rows.fetchNextPage()}
            loading={rows.isFetchingNextPage}
            disabled={rows.isFetchingNextPage}
          />
        ) : null}
      </ScrollView>

      {selected.size > 0 ? (
        <View style={styles.footerBar}>
          <View style={{ flex: 1 }}>
            <Button
              label="Clear"
              variant="ghost"
              onPress={() => setSelected(new Set())}
              disabled={archive.isPending}
            />
          </View>
          <View style={{ flex: 1 }}>
            <Button
              label={archive.isPending ? 'Archiving…' : `Archive ${selected.size}`}
              onPress={confirmArchive}
              loading={archive.isPending}
              iconLeft={<Archive color="#ffffff" size={14} strokeWidth={2} />}
            />
          </View>
        </View>
      ) : null}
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
  subMeta: {
    ...typography.meta,
    color: c.inkMuted,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.sm,
    lineHeight: 16,
  },
  container: {
    padding: spacing.lg,
    paddingBottom: 100,
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowSelected: { backgroundColor: 'rgba(93,63,211,0.06)' },
  check: {
    width: 22,
    height: 22,
    borderRadius: 6,
    borderWidth: 1.5,
    borderColor: c.inkVeryFaded,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkOn: { backgroundColor: c.primary, borderColor: c.primary },
  name: { ...typography.body, color: c.ink, fontWeight: '600' },
  meta: { ...typography.meta, color: c.inkMuted },
  footerBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    padding: spacing.lg,
    paddingBottom: spacing.xl,
    backgroundColor: c.card,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.divider,
    flexDirection: 'row',
    gap: spacing.sm,
  },
});
}

