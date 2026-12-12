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
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ShieldAlert, HeartHandshake, Home, Phone, MessageCircle } from 'lucide-react-native';
import {
  Badge,
  Card,
  spacing,
  typography,
  radii,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type { ConcernInboxItem } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';
import { formatDate } from '@kairos/core';

type Tab = 'welfare' | 'safeguarding';

/**
 * Concerns inbox — 0046. Leader tool that surfaces follow-ups flagged
 * `welfare_concern` or `safeguarding_concern`.
 *
 * The two tabs are gated separately, because the two queues are deliberately
 * held by different people: welfare is pastoral care (`welfare:read`, branch
 * leadership) and safeguarding is protection (`safeguarding:read`, the
 * branch's Safeguarding Lead, the church-wide Head, or the Main Pastor —
 * never a Minister or a Branch Data Admin). Someone who holds both sees both
 * tabs; someone who holds one sees one. Endpoints:
 *   /api/me/followups/welfare
 *   /api/me/followups/safeguarding
 */
export default function ConcernsInbox() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const caps = useCapabilities();
  const branchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  const scope = branchId ? ({ kind: 'branch', id: branchId } as const) : undefined;
  const canSeeWelfare = caps.has('welfare:read', scope);
  const canSeeSafeguarding = caps.has('safeguarding:read', scope);
  const visibleTabs = ([] as Tab[]).concat(
    canSeeWelfare ? ['welfare'] : [],
    canSeeSafeguarding ? ['safeguarding'] : [],
  );
  const canAccess = visibleTabs.length > 0;

  // Open on the tab the caller asked for.
  //
  // The home digest shows welfare and safeguarding as separate rows — "2
  // welfare concerns", "1 safeguarding matter" — and both pushed a bare
  // `/concerns`. Anyone holding both capabilities therefore tapped
  // "safeguarding" and landed on welfare, then had to find the tab
  // themselves. The row said which queue it meant and the destination never
  // heard it.
  //
  // Falls back to the first tab the caller can actually see, which is what it
  // did before, and refuses a requested tab they hold no capability for
  // rather than opening an empty one.
  const params = useLocalSearchParams<{ tab?: Tab }>();
  const requested = params.tab && visibleTabs.includes(params.tab) ? params.tab : null;
  const [tab, setTab] = useState<Tab>(
    requested ?? (canSeeWelfare ? 'welfare' : 'safeguarding'),
  );
  useRequireCapability(canAccess);

  const welfare = useQuery({
    queryKey: ['concerns', 'welfare'],
    enabled: canAccess && tab === 'welfare',
    queryFn: async () => (await api.me.welfareInbox()).data ?? [],
  });
  const safeguarding = useQuery({
    queryKey: ['concerns', 'safeguarding'],
    enabled: canAccess && tab === 'safeguarding',
    queryFn: async () => (await api.me.safeguardingInbox()).data ?? [],
  });

  const active = tab === 'welfare' ? welfare : safeguarding;
  const items = active.data ?? [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Concerns</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.tabs}>
        {visibleTabs.map((t) => {
          const isActive = t === tab;
          const Icon = t === 'welfare' ? HeartHandshake : ShieldAlert;
          return (
            <Pressable
              key={t}
              onPress={() => setTab(t)}
              style={[styles.tab, isActive && styles.tabActive]}
            >
              <Icon
                color={isActive ? c.primary : c.inkFaded}
                size={14}
                strokeWidth={1.5}
              />
              <Text style={[styles.tabLabel, isActive && styles.tabLabelActive]}>
                {t === 'welfare' ? 'Welfare' : 'Safeguarding'}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={active.isFetching}
            onRefresh={() => active.refetch()}
            tintColor={c.primary}
          />
        }
      >
        <Text style={styles.subtitle}>
          {tab === 'welfare'
            ? 'Follow-ups flagged as welfare concerns. Reach out to the pastoral team.'
            : 'Follow-ups flagged as safeguarding matters. Escalate to the branch safeguarding lead.'}
        </Text>

        {active.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : items.length === 0 ? (
          <Card padding="md">
            <Text style={styles.emptyLine}>
              {tab === 'welfare'
                ? 'No welfare concerns flagged. All quiet.'
                : 'No safeguarding matters flagged.'}
            </Text>
          </Card>
        ) : (
          items.map((row) => <ConcernRow key={row.id} row={row} />)
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function ConcernRow({ row }: { row: ConcernInboxItem }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const isVisit = row.type === 'visit';
  const Icon = isVisit ? Home : row.methods?.includes('phone_call') ? Phone : MessageCircle;
  const dateLabel = formatDate(row.contactedAt, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  const outcomeLabel = isVisit
    ? row.visitOutcome === 'present'
      ? 'Present'
      : row.visitOutcome === 'not_present'
        ? 'Not present'
        : row.visitOutcome === 'rescheduled'
          ? 'Rescheduled'
          : null
    : row.contactReached === true
      ? 'Reached'
      : row.contactReached === false
        ? 'No answer'
        : null;

  return (
    <Pressable
      onPress={() => router.push(`/members/${row.memberId}`)}
      style={styles.rowPressable}
    >
      <Card padding="md" style={{ gap: spacing.sm }}>
        <View style={styles.rowTop}>
          <View style={styles.iconTile}>
            <Icon color={c.inkFaded} size={14} strokeWidth={1.5} />
          </View>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.memberName} numberOfLines={1}>
              {row.memberFirstName} {row.memberLastName}
            </Text>
            <Text style={styles.metaLine} numberOfLines={1}>
              {dateLabel} · {row.scopeName} · by {row.recordedByFirstName}{' '}
              {row.recordedByLastName}
            </Text>
          </View>
          {outcomeLabel ? (
            <Badge label={outcomeLabel} variant="primary" size="sm" />
          ) : null}
        </View>
        {row.notes ? (
          <Text style={styles.notesText} numberOfLines={4}>
            {row.notes}
          </Text>
        ) : (
          <Text style={styles.noNotesText}>No notes recorded on this follow-up.</Text>
        )}
        <View style={styles.chipRow}>
          {row.welfareConcern ? (
            <Badge label="Welfare" variant="gold" size="sm" />
          ) : null}
          {row.safeguardingConcern ? (
            <Badge label="Safeguarding" variant="danger" size="sm" />
          ) : null}
        </View>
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
    tabs: {
      flexDirection: 'row',
      gap: spacing.sm,
      paddingHorizontal: spacing.lg,
      marginBottom: spacing.sm,
    },
    tab: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.sm,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.divider,
      backgroundColor: c.card,
    },
    tabActive: {
      borderColor: c.primary,
      backgroundColor: 'rgba(93,63,211,0.06)',
    },
    tabLabel: { ...typography.button, color: c.inkFaded },
    tabLabelActive: { color: c.primary },
    container: {
      paddingHorizontal: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.md,
    },
    subtitle: {
      ...typography.body,
      color: c.inkMuted,
      lineHeight: 20,
    },
    emptyLine: {
      ...typography.body,
      color: c.inkMuted,
    },
    rowPressable: {},
    rowTop: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    iconTile: {
      width: 28,
      height: 28,
      alignItems: 'center',
      justifyContent: 'center',
    },
    memberName: { ...typography.cardTitle, color: c.ink },
    metaLine: { ...typography.meta, color: c.inkMuted },
    notesText: {
      ...typography.body,
      color: c.ink,
      lineHeight: 20,
    },
    noNotesText: {
      ...typography.meta,
      color: c.inkFaded,
      fontStyle: 'italic',
    },
    chipRow: {
      flexDirection: 'row',
      gap: 6,
    },
  });
}
