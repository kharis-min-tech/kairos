import { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  Check,
  Clock,
  Plus,
  ChevronRight,
  X,
} from 'lucide-react-native';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  DatePicker,
  EmptyState,
  TimePicker,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type {
  FellowshipFollowupWithDetails,
  FellowshipMemberWithDetails,
  FollowupMethod,
  OverdueFollowupRow,
} from '@kairos/types';
import { ContactMethod, ContactStatus } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { alert } from '@/lib/alert';
// One sheet, three callers: this screen, the department twin, and the
// member's page. See its props.
import {
  FollowupCreateSheet,
  MemberPickSheet,
} from '@/components/followup-create-sheet';
import { formatShortDate } from '@kairos/core';
import { FollowupAssignments } from '@/components/followup-assignments';

/**
 * `assignments` is who follows up whom, not a third list of follow-ups.
 *
 * It is a tab rather than a separate screen because dividing the list up and
 * working through it are the same job on the same people, and a lead who has
 * to go and find another screen will not do it.
 */
type Tab = 'overdue' | 'all' | 'assignments';

export default function FellowshipFollowups() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const qc = useQueryClient();
  const { id } = useLocalSearchParams<{ id: string }>();
  const fellowshipId = id!;

  const [tab, setTab] = useState<Tab>('overdue');
  const [createFor, setCreateFor] = useState<{
    memberId: string;
    memberName: string;
  } | null>(null);
  const [memberPickerOpen, setMemberPickerOpen] = useState(false);

  const fellowship = useQuery({
    queryKey: ['fellowships', fellowshipId],
    enabled: !!fellowshipId,
    queryFn: async () => (await api.fellowships.get(fellowshipId)).data ?? null,
  });

  const caps = useCapabilities();
  const canAccess =
    !fellowship.data
      ? true
      : caps.systemRole === 'admin' ||
        caps.has('fellowship:write', {
          kind: 'fellowship',
          id: fellowshipId,
          branchId: fellowship.data.branchId,
        }) ||
        caps.has('branch:write', { kind: 'branch', id: fellowship.data.branchId });
  useRequireCapability(canAccess);

  const members = useQuery({
    queryKey: ['fellowships', fellowshipId, 'members'],
    enabled: !!fellowshipId,
    queryFn: async () => (await api.fellowships.members.list(fellowshipId)).data ?? [],
  });

  const overdue = useQuery({
    queryKey: ['fellowships', fellowshipId, 'followups', 'overdue'],
    enabled: !!fellowshipId && tab === 'overdue',
    queryFn: async () =>
      (await api.fellowships.followups.listOverdue(fellowshipId)).data ?? [],
  });

  const all = useQuery({
    queryKey: ['fellowships', fellowshipId, 'followups', 'all'],
    enabled: !!fellowshipId && tab === 'all',
    queryFn: async () =>
      (await api.fellowships.followups.listForFellowship(fellowshipId)).data ?? [],
  });

  const invalidate = () =>
    qc.invalidateQueries({ queryKey: ['fellowships', fellowshipId, 'followups'] });

  const allRows = useMemo(
    () =>
      (all.data ?? [])
        .slice()
        .sort((a, b) =>
          new Date(b.contactedAt).getTime() - new Date(a.contactedAt).getTime(),
        ),
    [all.data],
  );

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          Follow-ups
        </Text>
        <Pressable
          onPress={() => setMemberPickerOpen(true)}
          hitSlop={8}
          accessibilityLabel="New follow-up"
        >
          <Plus color={c.primary} size={22} strokeWidth={1.5} />
        </Pressable>
      </View>

      <View style={styles.tabs}>
        {(['overdue', 'all', 'assignments'] as Tab[]).map((t) => {
          const active = t === tab;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[styles.tab, active && styles.tabActive]}
            >
              <Text style={[styles.tabLabel, active && styles.tabLabelActive]}>
                {t === 'overdue'
                  ? 'Overdue'
                  : t === 'all'
                    ? 'All follow-ups'
                    : 'Assignments'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={tab === 'overdue' ? overdue.isFetching : all.isFetching}
            onRefresh={() => (tab === 'overdue' ? overdue.refetch() : all.refetch())}
            tintColor={c.primary}
          />
        }
      >
        {fellowship.data ? (
          <Text style={styles.contextLine}>
            {fellowship.data.fellowshipName}
            {fellowship.data.branchName ? ` · ${fellowship.data.branchName}` : ''}
          </Text>
        ) : null}

        {tab === 'assignments' ? (
          <FollowupAssignments
            context={{ kind: 'fellowship', fellowshipId }}
            pickerBranchId={fellowship.data?.branchId}
            enabled={tab === 'assignments'}
          />
        ) : tab === 'overdue' ? (
          overdue.isLoading ? (
            <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
          ) : (overdue.data ?? []).length === 0 ? (
            <Card padding="md">
              <EmptyState message="Nothing overdue. Nicely kept up." />
            </Card>
          ) : (
            (overdue.data ?? []).map((row) => (
              <OverdueCard
                key={row.memberId}
                row={row}
                onNewFollowup={() =>
                  setCreateFor({
                    memberId: row.memberId,
                    memberName: `${row.firstName} ${row.lastName}`,
                  })
                }
              />
            ))
          )
        ) : all.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : allRows.length === 0 ? (
          <Card padding="md">
            <EmptyState message="No follow-ups recorded yet. Tap + to record one." />
          </Card>
        ) : (
          allRows.map((row) => <FollowupCard key={row.id} row={row} />)
        )}
      </ScrollView>

      {createFor && fellowship.data ? (
        <FollowupCreateSheet
          branchId={fellowship.data.branchId}
          member={createFor}
          onSubmit={async (payload) =>
            (await api.fellowships.followups.create(fellowshipId, createFor.memberId, payload))
              .data!
          }
          onClose={() => setCreateFor(null)}
          onDone={() => {
            invalidate();
            setCreateFor(null);
          }}
        />
      ) : null}

      <MemberPickSheet
        open={memberPickerOpen}
        members={members.data ?? []}
        onClose={() => setMemberPickerOpen(false)}
        onPick={(m) => {
          setMemberPickerOpen(false);
          setCreateFor({
            memberId: m.memberId,
            memberName: `${m.memberFirstName} ${m.memberLastName}`,
          });
        }}
      />
    </SafeAreaView>
  );
}

function OverdueCard({
  row,
  onNewFollowup,
}: {
  row: OverdueFollowupRow;
  onNewFollowup: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const router = useRouter();
  return (
    <Card padding="md" style={{ gap: spacing.sm }}>
      <Pressable style={styles.row} onPress={() => router.push(`/members/${row.memberId}`)}>
        <Avatar
          size="md"
          photoUrl={row.photoUrl ?? undefined}
          firstName={row.firstName}
          lastName={row.lastName}
        />
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>
            {row.firstName} {row.lastName}
          </Text>
          <Text style={styles.metaFaded}>{row.email ?? 'No email'}</Text>
        </View>
        <Badge
          label={
            row.daysSinceFollowup == null
              ? 'Never'
              : `${row.daysSinceFollowup}d`
          }
          variant={row.isOverdue ? 'danger' : 'gold'}
          size="sm"
        />
      </Pressable>
      <View style={styles.actionRow}>
        <Pressable style={styles.recordBtn} onPress={onNewFollowup}>
          <Plus color="#ffffff" size={14} strokeWidth={2} />
          <Text style={styles.recordLabel}>Record follow-up</Text>
        </Pressable>
      </View>
    </Card>
  );
}

function FollowupCard({ row }: { row: FellowshipFollowupWithDetails }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const stamp = formatShortDate(row.contactedAt);
  return (
    <Card padding="md" style={{ gap: 6 }}>
      <Pressable style={styles.row} onPress={() => router.push(`/members/${row.memberId}`)}>
        <Avatar size="sm" firstName={row.memberFirstName} lastName={row.memberLastName} />
        <View style={{ flex: 1 }}>
          <Text style={styles.name}>
            {row.memberFirstName} {row.memberLastName}
          </Text>
          <Text style={styles.metaFaded}>
            {stamp} · {row.contactMethod} · {row.contactStatus}
          </Text>
        </View>
        <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
      </Pressable>
      {row.notes ? <Text style={styles.notesText}>{row.notes}</Text> : null}
      {row.nextFollowUpDate ? (
        <View style={styles.nextRow}>
          <Clock color={c.gold} size={12} strokeWidth={1.5} />
          <Text style={styles.nextText}>
            Next follow-up {formatShortDate(row.nextFollowUpDate)}
          </Text>
        </View>
      ) : null}
    </Card>
  );
}

// ── CreateSheet — Type-driven follow-up form ─────────────────
// Top-level Type picker (Contact | Visit). Rest of the form swaps to the
// matching field set. Legacy contactMethod/contactStatus stay populated so old
// readers keep working.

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
    headerTitle: { ...typography.cardTitle, color: c.ink, flex: 1, textAlign: 'center' },
    tabs: {
      flexDirection: 'row',
      paddingHorizontal: spacing.lg,
      gap: spacing.xs,
      paddingBottom: spacing.sm,
    },
    tab: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.xs,
      borderRadius: radii.pill,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
    },
    tabActive: {
      backgroundColor: 'rgba(93,63,211,0.1)',
      borderColor: c.primary,
    },
    tabLabel: { ...typography.body, color: c.inkMuted, fontWeight: '600' },
    tabLabelActive: { color: c.primary, fontWeight: '700' },
    container: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.md,
    },
    contextLine: { ...typography.meta, color: c.inkMuted },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    name: { ...typography.body, color: c.ink, fontWeight: '700' },
    metaFaded: { ...typography.meta, color: c.inkMuted },
    notesText: { ...typography.body, color: c.ink, lineHeight: 18 },
    nextRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
    nextText: { ...typography.meta, color: c.goldDark, fontWeight: '600' },
    actionRow: { flexDirection: 'row' },
    recordBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: c.primary,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radii.pill,
    },
    recordLabel: { ...typography.meta, color: '#ffffff', fontWeight: '700' },
  });
}
