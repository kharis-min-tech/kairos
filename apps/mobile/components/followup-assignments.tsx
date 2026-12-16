import { useState } from 'react';
import { View, Text, StyleSheet, Pressable, ActivityIndicator } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus, X } from 'lucide-react-native';
import {
  Avatar,
  Button,
  Card,
  DatePicker,
  EmptyState,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import type {
  FollowupAssignmentQueueParams,
  FollowupAssignmentQueueRow,
} from '@kairos/types';
import { formatShortDate } from '@kairos/core';
import { api } from '@/lib/api-client';
import { alert } from '@/lib/alert';
import { MemberPickerSheet } from '@/components/member-picker-sheet';

/**
 * ── What an assignment is, and what it is not ──────────────────────────────
 *
 * Assigning somebody is an ACCESS DECISION, not a note about who will phone
 * whom. It is what lets the assignee log a follow-up on that person at all,
 * and it hands them that person's telephone number while everybody else in the
 * branch sees name, photo and branch (ruled 09/12/2026). The copy says so,
 * because a control that reads like "record who is calling Grace" gets fifty
 * boxes ticked.
 *
 * Before this, a group's lead and deputy could act and nobody else could: in a
 * 50-person ushers department that was two people for 50.
 *
 * One component for all three contexts, matching the web twin at
 * apps/web/src/components/followup-assignments.tsx. The context travels in the
 * props rather than being inferred from the screen, because an assignment made
 * in one relationship must not grant reach in another.
 */

export interface MobileAssignmentContext {
  kind: 'branch' | 'fellowship' | 'department';
  fellowshipId?: string;
  departmentId?: string;
  branchId?: string;
}

function queueParams(ctx: MobileAssignmentContext): FollowupAssignmentQueueParams {
  return {
    contextKind: ctx.kind,
    ...(ctx.fellowshipId ? { fellowshipId: ctx.fellowshipId } : {}),
    ...(ctx.departmentId ? { departmentId: ctx.departmentId } : {}),
    ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
  };
}

/**
 * Earliest end date offered. Tomorrow, not today: the server refuses an expiry
 * already past, and a campaign is measured in days.
 */
function tomorrow(): Date {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d;
}

/** What the sheet is choosing from, named for the context the reader is in. */
function candidateSubtitle(ctx: MobileAssignmentContext): string {
  if (ctx.kind === 'branch') {
    // Week to week the Follow-Up Team; during a campaign anybody. The subtitle
    // has to say both or the search box looks broken.
    return 'The Follow-Up Team, or search anyone in the branch. They will be able to log follow-ups and will see the telephone number.';
  }
  const who =
    ctx.kind === 'fellowship'
      ? 'another member of this fellowship'
      : 'another member of this department';
  return `Choose ${who}. They will be able to log follow-ups and will see the telephone number.`;
}

export function FollowupAssignments({
  context,
  enabled = true,
}: {
  context: MobileAssignmentContext;
  enabled?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const qc = useQueryClient();
  const params = queueParams(context);

  const [assignTo, setAssignTo] = useState<FollowupAssignmentQueueRow | null>(null);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  /**
   * One end date for everything assigned from here, rather than one per person.
   *
   * Deliberately different from web, where the date sits in the assign dialog
   * beside the notes. This screen has no dialog: picking somebody assigns them
   * straight away, which is also why it has never sent notes. A campaign has
   * one end date for two hundred people, so setting it once at the top and then
   * assigning is the shape that actually fits, and typing a date two hundred
   * times is the shape that does not.
   */
  const [endsOn, setEndsOn] = useState('');

  const queue = useQuery({
    queryKey: ['followups', 'assignments', params],
    enabled,
    queryFn: async () => (await api.followups.assignments.queue(params)).data ?? [],
  });

  /**
   * In a group, the eligible set exactly: its own roster, which is all the
   * server will accept, so the sheet offers this and nothing wider. On the
   * branch queue a shortlist only, the Follow-Up Team, because anyone in the
   * branch may be assigned there during a campaign and the sheet falls back to
   * a branch search. Loaded only while the sheet is open.
   */
  const candidates = useQuery({
    queryKey: ['followups', 'assignments', 'candidates', params],
    enabled: enabled && !!assignTo,
    queryFn: async () => (await api.followups.assignments.candidates(params)).data ?? [],
  });

  const invalidate = () => {
    qc.invalidateQueries({ queryKey: ['followups'] });
    qc.invalidateQueries({ queryKey: ['me', 'followups'] });
  };

  const assign = useMutation({
    mutationFn: async (vars: { memberId: string; assignedToId: string }) =>
      (
        await api.followups.assignments.assign({
          ...params,
          memberId: vars.memberId,
          assignedToId: vars.assignedToId,
          // End of the chosen day, not its midnight: an assignment set to end
          // "on Friday" must last through Friday.
          ...(endsOn ? { expiresAt: `${endsOn}T23:59:59.000Z` } : {}),
        })
      ).data!,
    onSuccess: () => {
      invalidate();
      setAssignTo(null);
    },
    onError: (err) =>
      alert.show({
        title: 'Could not assign',
        message: err instanceof Error ? err.message : 'Please try again.',
      }),
  });

  const end = useMutation({
    mutationFn: async (assignmentId: string) =>
      (await api.followups.assignments.end(assignmentId)).data!,
    onSuccess: invalidate,
    onError: (err) =>
      alert.show({
        title: 'Could not end the assignment',
        message: err instanceof Error ? err.message : 'Please try again.',
      }),
  });

  if (queue.isLoading) {
    return <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />;
  }

  if (queue.isError) {
    return (
      <Card padding="md">
        {/*
          A Branch Data Admin reaches this tab and is refused the read. Showing
          an empty roster instead would read as a data problem rather than as
          "the capability you hold is not the authority this needs".
        */}
        <Text style={styles.error}>
          {queue.error instanceof Error
            ? queue.error.message
            : 'Could not load who is following up whom.'}
        </Text>
      </Card>
    );
  }

  const rows = queue.data ?? [];
  const unheld = rows.filter((r) => r.isUnassigned).length;
  const shown = unassignedOnly ? rows.filter((r) => r.isUnassigned) : rows;

  return (
    <View style={{ gap: spacing.md }}>
      <Card padding="md" style={styles.note}>
        <Text style={styles.noteText}>
          Assigning someone lets them log follow-ups on that person and shows them their
          telephone number. Everyone else sees only a name, photo and branch.
        </Text>
      </Card>

      {/*
        The count before the list. A lead opening a fifty-person department
        needs the number first: "twenty nobody holds" is what makes them act.
      */}
      <View style={styles.countRow}>
        <Text style={styles.countText}>
          {rows.length === 0
            ? 'Nobody here yet.'
            : unheld === 0
              ? 'Everyone here is assigned to somebody.'
              : `${unheld} of ${rows.length} assigned to nobody.`}
        </Text>
        {unheld > 0 ? (
          <Pressable
            onPress={() => setUnassignedOnly((v) => !v)}
            accessibilityRole="button"
            accessibilityState={{ selected: unassignedOnly }}
          >
            <Text style={styles.filterLink}>
              {unassignedOnly ? 'Show everyone' : 'Only unassigned'}
            </Text>
          </Pressable>
        ) : null}
      </View>

      <Card padding="md" style={{ gap: spacing.xs }}>
        <DatePicker
          label="New assignments end on (optional)"
          value={endsOn}
          onChange={setEndsOn}
          minimumDate={tomorrow()}
          placeholder="They run until you end them"
        />
        <Text style={styles.endsOnHint}>
          {endsOn
            ? `Anyone you assign below stops seeing contact details after ${formatShortDate(endsOn)}.`
            : 'Set a date for a short campaign and the assignments end themselves. Leave it empty for ordinary follow-up.'}
        </Text>
      </Card>

      {shown.length === 0 && rows.length === 0 ? (
        <Card padding="md">
          <EmptyState message="Nobody to assign yet." />
        </Card>
      ) : null}

      {shown.map((row) => (
        <Card key={row.memberId} padding="md" style={styles.row}>
          <Avatar
            size="sm"
            photoUrl={row.photoUrl ?? undefined}
            firstName={row.firstName}
            lastName={row.lastName}
          />
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.rowTitle} numberOfLines={1}>
              {row.firstName} {row.lastName}
            </Text>
            {row.isUnassigned ? (
              <Text style={styles.unassigned}>Assigned to nobody</Text>
            ) : (
              <View style={styles.chips}>
                {row.assignments.map((a) => (
                  <View key={a.id} style={styles.chip}>
                    <Text style={styles.chipText} numberOfLines={1}>
                      {a.assignedToFirstName} {a.assignedToLastName}
                      {a.expiresAt ? ` · until ${formatShortDate(a.expiresAt)}` : ''}
                    </Text>
                    <Pressable
                      hitSlop={8}
                      accessibilityRole="button"
                      accessibilityLabel={`Stop ${a.assignedToFirstName} ${a.assignedToLastName} following up ${row.firstName} ${row.lastName}`}
                      onPress={() =>
                        alert.show({
                          title: 'End this assignment?',
                          // Said plainly: the control is an X, and an X
                          // usually means delete. Nothing here is deleted.
                          message: `${a.assignedToFirstName} will stop seeing ${row.firstName}'s contact details and will no longer be able to log follow-ups on them. Everything they already recorded stays on ${row.firstName}'s profile.`,
                          buttons: [
                            { label: 'Keep it', variant: 'cancel' },
                            {
                              label: 'End assignment',
                              variant: 'destructive',
                              onPress: () => end.mutate(a.id),
                            },
                          ],
                        })
                      }
                    >
                      <X color={c.inkFaded} size={14} strokeWidth={2} />
                    </Pressable>
                  </View>
                ))}
              </View>
            )}
          </View>
          <Button
            label="Assign"
            size="sm"
            variant="outline"
            onPress={() => setAssignTo(row)}
            iconLeft={<UserPlus color={c.primary} size={14} strokeWidth={1.5} />}
          />
        </Card>
      ))}

      <MemberPickerSheet
        open={!!assignTo}
        title={assignTo ? `Who will follow up ${assignTo.firstName}?` : 'Assign'}
        subtitle={candidateSubtitle(context)}
        // In a group this list IS the gate. On the branch queue it is a
        // shortcut: `searchBeyond` lets the sheet reach the whole branch, which
        // is what a mass campaign needs.
        candidates={(candidates.data ?? []).map((m) => ({
          id: m.memberId,
          firstName: m.firstName,
          lastName: m.lastName,
          phone: null,
          photoUrl: m.photoUrl,
          meta: null,
        }))}
        searchBeyond={context.kind === 'branch'}
        branchId={context.kind === 'branch' ? context.branchId : undefined}
        emptyMessage={
          assignTo
            ? `There is nobody else here to assign ${assignTo.firstName} to.`
            : 'Nobody here to assign.'
        }
        // The subject themselves, and anyone already following them up: the
        // server rejects both, so offering them would produce a refusal the
        // reader cannot act on.
        excludeMemberIds={
          assignTo
            ? new Set([assignTo.memberId, ...assignTo.assignments.map((a) => a.assignedToId)])
            : undefined
        }
        onClose={() => setAssignTo(null)}
        onPick={(memberId) => {
          if (!assignTo) return;
          assign.mutate({ memberId: assignTo.memberId, assignedToId: memberId });
        }}
      />
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    note: { backgroundColor: c.primaryTint, borderColor: c.primary, borderWidth: 1 },
    noteText: { ...typography.body, color: c.ink },
    error: { ...typography.body, color: c.danger },
    countRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
    },
    countText: { ...typography.body, color: c.inkFaded, flexShrink: 1 },
    filterLink: { ...typography.body, color: c.primary, fontWeight: '600' },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.md },
    rowTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
    unassigned: { ...typography.meta, color: c.danger },
    endsOnHint: { ...typography.meta, color: c.inkFaded },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      borderRadius: radii.pill,
      borderWidth: 1,
      borderColor: c.primary,
      backgroundColor: c.primaryTint,
      paddingVertical: 2,
      paddingLeft: spacing.sm,
      paddingRight: 6,
    },
    chipText: { ...typography.meta, color: c.ink },
  });
}
