import { useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  FlatList,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { alert } from '@/lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter } from 'expo-router';
import {
  useQuery,
  useInfiniteQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { ChevronLeft, Search, ScanLine, UserPlus, QrCode } from 'lucide-react-native';
import {
  EmptyState,
  Avatar,
  Badge,
  Button,
  spacing,
  typography,
  radii,
  gradients,
  useThemedStyles,
  useDebounced,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';
import { QrScannerModal } from '@/components/qr-scanner-modal';

/**
 * Parse an admin-facing member QR. The scanner encodes each roster row as
 * `kairos://member/{memberId}` — nothing more. Returning `null` on any
 * mismatch keeps the caller's alert message uniform.
 */
function parseMemberQr(payload: string): string | null {
  const prefix = 'kairos://member/';
  if (!payload.startsWith(prefix)) return null;
  const id = payload.slice(prefix.length).trim();
  return id.length > 0 ? id : null;
}

/**
 * How much of the roll to fetch at a time.
 *
 * The roll is read a page at a time rather than in one go: the endpoint
 * defaults to 100 and caps at 200, so a branch with more than 100 active
 * members could not be fully checked in from this screen at all. Fifty
 * puts names on the desk fast and the rest arrive as the usher scrolls.
 */
const PAGE_SIZE = 50;

export default function AdminCheckin() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const qc = useQueryClient();
  const [search, setSearch] = useState('');
  // The roll is no longer all in memory, so the search has to be the
  // server's. Filtering the loaded page could not find the 150th name.
  const debouncedSearch = useDebounced(search.trim(), 300);
  const [scannerOpen, setScannerOpen] = useState(false);

  const caps = useCapabilities();
  const homeBranchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  const canAccess =
    caps.systemRole === 'admin' ||
    (!!homeBranchId && caps.has('branch:write', { kind: 'branch', id: homeBranchId }));
  useRequireCapability(canAccess);

  // Nearest upcoming service.
  const services = useQuery({
    queryKey: ['attendance', 'services', 'today'],
    queryFn: async () => (await api.attendance.listServices({ limit: 5 })).data?.data ?? [],
  });

  const activeService = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    return (services.data ?? [])
      .filter((s) => new Date(s.serviceDate) >= today)
      .sort(
        (a, b) => new Date(a.serviceDate).getTime() - new Date(b.serviceDate).getTime(),
      )[0];
  }, [services.data]);

  const serviceId = activeService?.id;

  const roster = useInfiniteQuery({
    // The search is part of the key, so typing starts a fresh set of pages
    // rather than appending matches to the unsearched roll.
    queryKey: ['attendance', 'roster', serviceId, { search: debouncedSearch }],
    initialPageParam: 1,
    queryFn: async ({ pageParam }) => {
      const res = await api.attendance.roster(serviceId!, {
        page: pageParam,
        limit: PAGE_SIZE,
        search: debouncedSearch || undefined,
      });
      return res.data!;
    },
    getNextPageParam: (last) => {
      const page = last.meta?.page ?? 1;
      const totalPages = last.meta?.totalPages ?? 1;
      return page < totalPages ? page + 1 : undefined;
    },
    enabled: !!serviceId,
  });

  const rows = useMemo(
    () => (roster.data?.pages ?? []).flatMap((p) => p.data),
    [roster.data],
  );

  const checkin = useMutation({
    mutationFn: async ({ memberId }: { memberId: string }) => {
      if (!serviceId) throw new Error('No active service');
      return api.attendance.recordAttendance(serviceId, {
        entries: [{ memberId, status: 'Present' }],
      });
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['attendance', 'roster', serviceId] });
    },
    onError: (e: Error) => {
      alert.info('Check-in failed', e.message);
    },
  });

  // Return contract matches QrScannerModal — true accepts + parent closes,
  // false keeps the scanner open with an in-frame "not recognised" hint.
  function handleScannedMemberQr(payload: string): boolean {
    const memberId = parseMemberQr(payload);
    if (!memberId) return false;
    setScannerOpen(false);
    // Only the loaded pages can be named. A scan of somebody further down
    // the roll still records them, so confirm either way rather than
    // leaving the usher with no feedback at all.
    const match = rows.find((r) => r.memberId === memberId);
    checkin.mutate({ memberId });
    alert.info(
      'Checked in',
      match ? `${match.firstName} ${match.lastName}` : 'Recorded for this service.',
    );
    return true;
  }

  /**
   * The desk's running totals come from the server, not from `rows`.
   *
   * Counted over the loaded pages, "Roster" climbed as the usher scrolled
   * and collapsed as they typed, which reads as people appearing and
   * vanishing in the middle of a roll call.
   */
  const summary = roster.data?.pages[0]?.summary;
  const checkedIn = summary?.checkedIn ?? 0;
  const total = summary?.roster ?? 0;
  const notYet = Math.max(0, total - checkedIn);
  /** What the current search matched, which is what the page count is of. */
  const matched = roster.data?.pages[0]?.meta.total ?? 0;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.gradientHeader}>
        <LinearGradient
          colors={gradients.brandDeep}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.gradientBg}
        />
        <View style={styles.headerBar}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ChevronLeft color="#ffffff" size={24} strokeWidth={1.5} />
          </Pressable>
          <View style={styles.headerText}>
            <Text style={styles.headerEyebrow}>Check-in desk</Text>
            <Text style={styles.headerTitle}>
              {activeService?.serviceTitle ?? activeService?.serviceType ?? 'No live service'}
            </Text>
            <Text style={styles.headerMeta}>
              {activeService?.branchName ?? 'Kharis'}
              {activeService
                ? ` · ${new Date(activeService.serviceDate).toLocaleDateString('en-GB', {
                    weekday: 'short',
                    day: 'numeric',
                    month: 'short',
                  })}`
                : ''}
            </Text>
          </View>
          <View style={styles.liveChip}>
            <View style={styles.liveDot} />
            <Text style={styles.liveLabel}>Live</Text>
          </View>
        </View>

        <View style={styles.statTiles}>
          <StatTile label="Checked in" value={String(checkedIn)} />
          <StatTile label="Roster" value={String(total)} />
          <StatTile label="Not yet" value={String(notYet)} />
        </View>
      </View>

      <View style={styles.actionBar}>
        <Button
          label="Scan QR"
          size="sm"
          onPress={() => setScannerOpen(true)}
          iconLeft={<ScanLine color="#ffffff" size={14} strokeWidth={2} />}
        />
        <Button
          label="Walk-in"
          size="sm"
          variant="outline"
          onPress={() => router.push('/forms/first_time_visitor')}
          iconLeft={<UserPlus color={c.primary} size={14} strokeWidth={2} />}
        />
        <Button
          label="Show QR"
          size="sm"
          variant="outline"
          onPress={() => {
            if (!serviceId) {
              alert.info('No service', 'Schedule a service before showing a QR code.');
              return;
            }
            // expo-router typed-routes cache is stale for this newly-added screen;
            // regenerates on next `expo start`. Casting to Href-compatible shape.
            router.push({
              pathname: '/admin/checkin-qr' as never,
              params: { serviceId },
            });
          }}
          iconLeft={<QrCode color={c.primary} size={14} strokeWidth={2} />}
        />
        <View style={styles.searchField}>
          <Search color={c.inkFaded} size={16} strokeWidth={1.5} />
          <TextInput
            style={styles.searchInput}
            placeholder="Search"
            placeholderTextColor={c.inkFaded}
            value={search}
            onChangeText={setSearch}
            autoCapitalize="none"
            autoCorrect={false}
          />
        </View>
      </View>

      {!activeService ? (
        <View style={styles.emptyBlock}>
          <EmptyState
            title="No service ready"
            message="The check-in desk activates once a service is scheduled for today."
          />
        </View>
      ) : (
        <FlatList
          data={rows}
          keyExtractor={(r) => r.memberId}
          contentContainerStyle={styles.listContent}
          refreshControl={
            <RefreshControl
              // `isRefetching`, not `isFetching`: the latter is also true
              // while a later page loads, which showed the pull-to-refresh
              // spinner every time the usher scrolled.
              refreshing={roster.isRefetching}
              onRefresh={() => roster.refetch()}
              tintColor={c.primary}
            />
          }
          onEndReached={() => {
            if (roster.hasNextPage && !roster.isFetchingNextPage) {
              roster.fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.4}
          ListHeaderComponent={
            <Text style={styles.queueLabel}>
              {debouncedSearch
                ? `${matched} match${matched === 1 ? '' : 'es'} for “${debouncedSearch}”`
                : `At the desk · ${total} member${total === 1 ? '' : 's'}`}
            </Text>
          }
          ListEmptyComponent={
            roster.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xl }} />
            ) : (
              <Text style={styles.emptyText}>
                {debouncedSearch
                  ? 'Nobody on the roll matches that name.'
                  : 'No members on this roll.'}
              </Text>
            )
          }
          ListFooterComponent={
            roster.isFetchingNextPage ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.md }} />
            ) : roster.hasNextPage ? (
              <View style={{ height: spacing.md }} />
            ) : rows.length > 0 && !debouncedSearch ? (
              <Text style={styles.endOfList}>
                End of roll · {total} member{total === 1 ? '' : 's'}
              </Text>
            ) : null
          }
          ItemSeparatorComponent={() => <View style={{ height: spacing.sm }} />}
          renderItem={({ item }) => {
            const isCheckedIn = item.status !== null;
            const isPending = checkin.isPending && checkin.variables?.memberId === item.memberId;
            return (
              <View
                style={[
                  styles.row,
                  isCheckedIn && styles.rowCheckedIn,
                ]}
              >
                <Avatar
                  size="sm"
                  photoUrl={item.photoUrl}
                  firstName={item.firstName}
                  lastName={item.lastName}
                />
                <View style={styles.rowText}>
                  <Text style={styles.rowName}>
                    {item.firstName} {item.lastName}
                  </Text>
                  {isCheckedIn ? (
                    <Badge label={item.status ?? 'Present'} variant="success" size="sm" />
                  ) : (
                    <Text style={styles.rowMeta}>Not checked in</Text>
                  )}
                </View>
                {!isCheckedIn ? (
                  <Button
                    label="Check in"
                    size="sm"
                    loading={isPending}
                    onPress={() => checkin.mutate({ memberId: item.memberId })}
                  />
                ) : null}
              </View>
            );
          }}
        />
      )}

      <QrScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScan={handleScannedMemberQr}
        title="Scan member code"
        hint="Point the camera at a member's iKharis QR to check them in."
      />
    </SafeAreaView>
  );
}

function StatTile({ label, value }: { label: string; value: string }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.statTile}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label.toUpperCase()}</Text>
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  gradientHeader: {
    paddingBottom: spacing.md,
  },
  gradientBg: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
  },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
  },
  headerText: { flex: 1, gap: 2 },
  headerEyebrow: {
    ...typography.eyebrow,
    color: 'rgba(255,255,255,0.65)',
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: '#ffffff',
  },
  headerMeta: {
    ...typography.meta,
    color: 'rgba(255,255,255,0.7)',
  },
  liveChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    backgroundColor: 'rgba(255,255,255,0.16)',
    paddingHorizontal: spacing.sm,
    paddingVertical: 4,
    borderRadius: radii.pill,
  },
  liveDot: {
    width: 6,
    height: 6,
    borderRadius: 3,
    backgroundColor: c.success,
  },
  liveLabel: {
    ...typography.meta,
    color: '#ffffff',
    fontWeight: '600',
  },
  statTiles: {
    flexDirection: 'row',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    marginTop: spacing.md,
  },
  statTile: {
    flex: 1,
    backgroundColor: 'rgba(255,255,255,0.08)',
    borderRadius: radii.md,
    padding: spacing.md,
    gap: 2,
    alignItems: 'flex-start',
  },
  statValue: {
    fontSize: 24,
    fontWeight: '800',
    color: '#ffffff',
  },
  statLabel: {
    ...typography.eyebrow,
    color: 'rgba(255,255,255,0.6)',
  },

  actionBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: c.page,
    borderBottomWidth: 1,
    borderBottomColor: c.divider,
  },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    backgroundColor: c.card,
    borderWidth: 1,
    borderColor: c.divider,
    borderRadius: radii.md,
    paddingHorizontal: spacing.sm,
    height: 36,
  },
  searchInput: {
    flex: 1,
    ...typography.body,
    color: c.ink,
  },

  emptyBlock: {
    padding: spacing.xl,
    gap: spacing.xs,
  },
  emptyText: {
    ...typography.body,
    color: c.inkFaded,
    textAlign: 'center',
    marginTop: spacing.xl,
  },

  listContent: {
    padding: spacing.lg,
    paddingTop: spacing.md,
    gap: spacing.sm,
  },
  queueLabel: {
    ...typography.eyebrow,
    color: c.inkMuted,
    marginBottom: spacing.sm,
  },
  endOfList: {
    ...typography.meta,
    color: c.inkFaded,
    textAlign: 'center',
    marginVertical: spacing.md,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.card,
    borderRadius: radii.md,
    padding: spacing.md,
  },
  rowCheckedIn: {
    borderLeftWidth: 3,
    borderLeftColor: c.success,
  },
  rowText: { flex: 1, gap: spacing.xs },
  rowName: { ...typography.cardTitle, color: c.ink },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

