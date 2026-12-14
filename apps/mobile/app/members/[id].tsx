import { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
  Linking,
  Modal,
} from 'react-native';
import { alert } from '@/lib/alert';
import { formatDate, roleScopeLabel } from '@kairos/core';
import { SafeAreaView } from 'react-native-safe-area-context';
import { LinearGradient } from 'expo-linear-gradient';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ChevronLeft,
  Mail,
  Phone,
  MapPin,
  Calendar,
  UsersRound,
  Building2,
  Shield,
  BadgeCheck,
  ShieldAlert,
  Sparkles,
  Pencil,
  Check,
  X,
  UserX,
  UserCheck,
  Award,
  Settings,
  Plus,
  ChevronRight,
  Clock,
  MessageCircle,
  Home,
  History,
  UsersRound as GuardianIcon,
} from 'lucide-react-native';
import {
  Avatar,
  Badge,
  Button,
  Card,
  Chip,
  ChipRow,
  EmptyState,
  Input,
  gradients,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { MemberPickerSheet } from '@/components/member-picker-sheet';
// The same sheet the fellowship and department follow-up screens use.
import { FollowupCreateSheet } from '@/components/followup-create-sheet';
import { useCapabilities } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';

/**
 * The spelled-out form, "21 May 2026", as distinct from the numeric
 * dd/mm/yyyy that `formatShortDate` gives. Named `longDate` rather than
 * `formatDate` because that name now belongs to the shared helper, and a
 * local one shadowing it is how this file ended up calling itself.
 *
 * The null and NaN guards this used to carry are in the shared helper, which
 * returns the fallback for both.
 */
function longDate(iso: string | Date | null | undefined): string {
  return formatDate(iso, { day: 'numeric', month: 'long', year: 'numeric' });
}

export default function MemberProfile() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const qc = useQueryClient();
  const params = useLocalSearchParams<{ id: string }>();
  const id = params.id!;

  const member = useQuery({
    queryKey: ['members', id],
    enabled: !!id,
    queryFn: async () => (await api.members.get(id)).data ?? null,
  });

  // Write authority on this member's row. Members can always edit themselves
  // via the pencil; everyone else needs branch:write on the member's branch.
  // Approvals + role-assign are separately-gated below.
  const caps = useCapabilities();
  const selfId = useAuthStore((s) => s.user?.id ?? null);
  const isSelf = !!selfId && selfId === id;
  const memberBranchId = member.data?.homeBranchId ?? null;
  const canEditProfile =
    isSelf ||
    caps.systemRole === 'admin' ||
    (!!memberBranchId && caps.has('branch:write', { kind: 'branch', id: memberBranchId }));
  const canApprove =
    caps.systemRole === 'admin' ||
    caps.has('signup:approve') ||
    (!!memberBranchId && caps.has('branch:write', { kind: 'branch', id: memberBranchId }));
  // `branch:rbac` is the capability whose whole purpose is "may manage roles
  // in this branch", and BranchAdmin is the only role that carries it. This
  // condition was already right and the SERVER was the one refusing: every
  // roles route was `requireRole('admin')`, so a branch administrator saw the
  // + and the long-press-to-revoke and got a 403 from both. The server now
  // agrees with this line rather than this line being narrowed to the server.
  const canManageRoles =
    caps.systemRole === 'admin' ||
    (!!memberBranchId && caps.has('branch:rbac', { kind: 'branch', id: memberBranchId }));
  // The three church-wide roles are head-office only, so a branch
  // administrator is not offered them rather than offered them and refused.
  const canAssignChurchRoles = caps.systemRole === 'admin';
  /**
   * Guardians: who holds this child's record.
   *
   * `safeguarding:read` over the CHILD's branch, which is what the API gates
   * the list on. The API also admits an active guardian of the child, so a
   * parent sees who else holds their record on the web; that is deliberately
   * not reproduced here, because it would mean fetching the caller's children
   * on every member page to answer a question the My Children screen already
   * answers for them.
   */
  const canSeeGuardians =
    caps.systemRole === 'admin' ||
    (!!memberBranchId && caps.has('safeguarding:read', { kind: 'branch', id: memberBranchId }));
  // Attaching or removing is the access DECISION, so it takes the write half.
  const canManageGuardians =
    caps.systemRole === 'admin' ||
    (!!memberBranchId && caps.has('safeguarding:write', { kind: 'branch', id: memberBranchId }));

  // Everything else in the Manage section (deactivate / reactivate / class
  // completion / honorific) is branch-admin authority.
  const canManageMember =
    caps.systemRole === 'admin' ||
    (!!memberBranchId && caps.has('branch:write', { kind: 'branch', id: memberBranchId }));

  const approve = useMutation({
    mutationFn: (approved: boolean) => api.members.approve(id, { approved }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['members', id] });
    },
  });

  const deactivate = useMutation({
    mutationFn: () => api.members.deactivate(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['members', id] });
    },
  });

  const reactivate = useMutation({
    mutationFn: () => api.members.reactivate(id),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['members', id] });
    },
  });

  const setClassComplete = useMutation({
    // `completed` is the signal, `completedAt` only the date. See the api-client
    // method: a date alone used to carry both meanings, so dropping it
    // un-certified somebody.
    mutationFn: (completion: { completed: boolean; completedAt?: string | null }) =>
      api.members.setMembershipClass(id, completion),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members'] });
      qc.invalidateQueries({ queryKey: ['members', id] });
    },
  });

  async function confirmDeactivate(name: string) {
    const ok = await alert.confirm({
      title: 'Deactivate member?',
      message: `Deactivate ${name}. They lose access and stop appearing in the directory. You can reactivate them later.`,
      confirmLabel: 'Deactivate',
      destructive: true,
    });
    if (!ok) return;
    deactivate.mutate(undefined, {
      onError: (err) =>
        alert.info(
          'Deactivate failed',
          err instanceof Error ? err.message : 'Please try again.',
        ),
    });
  }

  async function confirmReject(name: string) {
    const ok = await alert.confirm({
      title: 'Reject signup?',
      message: `Reject ${name}'s signup. Their account stays but is marked rejected, and a branch admin can undo this later.`,
      confirmLabel: 'Reject',
      destructive: true,
    });
    if (!ok) return;
    approve.mutate(false, {
      onError: (err) =>
        alert.info(
          'Reject failed',
          err instanceof Error ? err.message : 'Please try again.',
        ),
    });
  }

  function markClassComplete() {
    const iso = new Date().toISOString();
    setClassComplete.mutate({ completed: true, completedAt: iso }, {
      onError: (err) =>
        alert.info(
          'Save failed',
          err instanceof Error ? err.message : 'Please try again.',
        ),
    });
  }

  const assignRole = useMutation({
    // `branchId` optional: a church-scoped role has no branch to name and the
    // server files the row under the member's home branch. Sending the branch
    // sitting in picker state would put the filing handle somewhere arbitrary.
    mutationFn: (data: { roleId: string; branchId?: string }) =>
      api.members.roles.assign(id, data),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members', id, 'roles'] });
    },
  });

  const removeRole = useMutation({
    mutationFn: (assignmentId: string) => api.members.roles.remove(id, assignmentId),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['members', id, 'roles'] });
    },
  });

  const guardians = useQuery({
    queryKey: ['members', id, 'guardians'],
    enabled: !!id && !!member.data?.isMinor && canSeeGuardians,
    queryFn: async () => (await api.members.guardians.list(id)).data ?? [],
  });

  /**
   * Both mutations invalidate the unguarded queue as well as this record.
   * That list is computed from exactly this link, so leaving it stale means a
   * child who now has a guardian is still sitting in the branch's safeguarding
   * queue in red.
   */
  function invalidateGuardians() {
    qc.invalidateQueries({ queryKey: ['members', id, 'guardians'] });
    qc.invalidateQueries({ queryKey: ['members', 'safeguarding', 'unguarded'] });
    qc.invalidateQueries({ queryKey: ['members', id] });
  }

  const attachGuardian = useMutation({
    mutationFn: (data: { guardianMemberId: string; relationship?: string }) =>
      api.members.guardians.attach(id, data),
    onSuccess: invalidateGuardians,
  });

  const detachGuardian = useMutation({
    mutationFn: (guardianMemberId: string) => api.members.guardians.detach(id, guardianMemberId),
    onSuccess: invalidateGuardians,
  });

  const [guardianPickerOpen, setGuardianPickerOpen] = useState(false);
  /** The member picked, held while the relationship is asked for. */
  const [guardianPicked, setGuardianPicked] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [guardianRelationship, setGuardianRelationship] = useState('');

  async function confirmRemoveGuardian(
    guardianMemberId: string,
    guardianName: string,
    childName: string,
  ) {
    const ok = await alert.confirm({
      title: `Remove ${guardianName} as a guardian?`,
      // Names the consequence rather than asking "are you sure?". The link is
      // an access grant: removing it revokes sight of the record and the
      // health details, which is a safeguarding decision either way round.
      message: `They lose access to ${childName}'s record and health details straight away, and ${childName} comes off their account. It is logged.`,
      confirmLabel: 'Remove',
      destructive: true,
    });
    if (!ok) return;
    detachGuardian.mutate(guardianMemberId, {
      onError: (err) =>
        alert.info('Remove failed', err instanceof Error ? err.message : 'Please try again.'),
    });
  }

  const [rolePickerOpen, setRolePickerOpen] = useState(false);

  async function confirmRemoveRole(
    assignmentId: string,
    roleName: string,
    scopeLabel?: string,
  ) {
    const ok = await alert.confirm({
      title: 'Revoke role?',
      // `scopeLabel`, not `branchName`. A church-scoped role reaches every
      // branch, and this read "Remove the Gift Aid Admin role for London
      // Central" about a grant covering the whole church — a confirmation
      // dialog describing something narrower than what the button does.
      message: `Remove the ${roleName} role${scopeLabel ? ` for ${scopeLabel}` : ''}. The member keeps everything else.`,
      confirmLabel: 'Revoke',
      destructive: true,
    });
    if (!ok) return;
    removeRole.mutate(assignmentId, {
      onError: (err) =>
        alert.info(
          'Revoke failed',
          err instanceof Error ? err.message : 'Please try again.',
        ),
    });
  }

  const fellowships = useQuery({
    queryKey: ['fellowships', 'for-member', id],
    enabled: !!id,
    queryFn: async () => {
      const res = await api.fellowships.list({ memberId: id, limit: 10 });
      return res.data?.data ?? [];
    },
  });

  const departments = useQuery({
    queryKey: ['departments', 'for-member', id],
    enabled: !!id,
    queryFn: async () => {
      const res = await api.departments.list({ memberId: id, limit: 10 });
      return res.data?.data ?? [];
    },
  });

  const roles = useQuery({
    queryKey: ['members', id, 'roles'],
    enabled: !!id,
    queryFn: async () => (await api.members.roles.list(id)).data ?? [],
  });

  // Follow-up history (0046). Self-view always allowed; branch admins see any
  // member on their branch. The API returns 403 for non-privileged non-self
  // callers, which react-query surfaces as `.isError` — the section just
  // shows a friendly empty state in that case rather than crashing.
  const followupHistory = useQuery({
    queryKey: ['members', id, 'followup-history'],
    enabled: !!id && (isSelf || canManageMember),
    queryFn: async () => (await api.members.followupHistory(id)).data ?? [],
    retry: false,
  });

  // Logging is the same gate as reading, minus self: `createBranchFollowup`
  // wants branch:write on the SUBJECT's branch, so a member reading their own
  // history has nothing to record against themselves and a control there
  // would only produce a 403.
  const canLogFollowup = !isSelf && canManageMember;
  const [logFollowupOpen, setLogFollowupOpen] = useState(false);
  /** `'branch'` is pastoral; otherwise `fellowship:<id>` or `department:<id>`. */
  const [followupContext, setFollowupContext] = useState('branch');

  const refresh = () => {
    member.refetch();
    fellowships.refetch();
    departments.refetch();
    roles.refetch();
    followupHistory.refetch();
  };

  if (member.isLoading) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.headerBar}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
          </Pressable>
          <Text style={styles.headerTitle}>Member</Text>
          <View style={{ width: 24 }} />
        </View>
        <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
      </SafeAreaView>
    );
  }

  if (member.isError || !member.data) {
    return (
      <SafeAreaView style={styles.safe} edges={['top']}>
        <View style={styles.headerBar}>
          <Pressable onPress={() => router.back()} hitSlop={8}>
            <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
          </Pressable>
          <Text style={styles.headerTitle}>Member</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={styles.centered}>
          <Text style={styles.errorTitle}>Couldn&apos;t load member</Text>
          <Text style={styles.errorMeta}>
            {member.error instanceof Error ? member.error.message : 'Please try again.'}
          </Text>
        </View>
      </SafeAreaView>
    );
  }

  const m = member.data;
  const fullName = `${m.honorific ? `${m.honorific} ` : ''}${m.firstName} ${m.lastName}`;
  const typeLabel =
    m.memberType === 'attendee'
      ? 'Attendee'
      : m.memberType === 'child'
        ? 'Child'
        : m.memberType === 'visitor'
          ? 'Visitor'
          : 'Member';
  // The FLAG, not the date. A Member the onboarding backfill recorded has the
  // certification and no date.
  const isConfirmed = m.membershipClassCompleted && m.memberType === 'member';

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {m.firstName} {m.lastName}
        </Text>
        {canEditProfile ? (
          <Pressable
            onPress={() => router.push(`/members/edit/${m.id}`)}
            hitSlop={8}
            accessibilityLabel="Edit member"
          >
            <Pencil color={c.primary} size={20} strokeWidth={1.5} />
          </Pressable>
        ) : (
          <View style={{ width: 24 }} />
        )}
      </View>

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={
              member.isFetching || fellowships.isFetching || departments.isFetching
            }
            onRefresh={refresh}
            tintColor={c.primary}
          />
        }
      >
        <LinearGradient
          colors={gradients.brand}
          start={{ x: 0, y: 0 }}
          end={{ x: 1, y: 1 }}
          style={styles.heroCard}
        >
          <Avatar
            size="lg"
            photoUrl={m.photoUrl ?? undefined}
            firstName={m.firstName}
            lastName={m.lastName}
          />
          <View style={styles.heroBadgeRow}>
            <View style={styles.heroBadgePill}>
              <Text style={styles.heroBadgePillLabel}>{typeLabel.toUpperCase()}</Text>
            </View>
            {isConfirmed ? (
              <View style={styles.heroBadgePillGold}>
                <BadgeCheck color={c.gold} size={10} strokeWidth={2} />
                <Text style={styles.heroBadgePillGoldLabel}>CONFIRMED</Text>
              </View>
            ) : null}
            {m.redacted ? (
              <View style={styles.heroBadgePillRed}>
                <ShieldAlert color="#ffffff" size={10} strokeWidth={2} />
                <Text style={styles.heroBadgePillRedLabel}>PROTECTED</Text>
              </View>
            ) : null}
          </View>
          <Text style={styles.heroName}>{fullName}</Text>
          {m.branchName ? <Text style={styles.heroBranch}>{m.branchName}</Text> : null}
        </LinearGradient>

        {m.redacted ? (
          <Card padding="md" style={styles.redactedBanner}>
            <Shield color={c.info} size={16} strokeWidth={1.5} />
            <Text style={styles.redactedLabel}>
              Contact details are redacted because this record is protected. Reach out to a
              branch admin if you need more information.
            </Text>
          </Card>
        ) : null}

        {!m.redacted &&
        (m.email || m.phone || m.address || m.city) ? (
          <Card padding="md" style={{ gap: spacing.sm }}>
            <Text style={styles.sectionEyebrow}>CONTACT</Text>
            {m.email ? (
              <Pressable
                onPress={() => Linking.openURL(`mailto:${m.email}`)}
                style={styles.contactRow}
              >
                <View style={styles.contactIconTile}>
                  <Mail color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.contactValue} numberOfLines={1}>
                  {m.email}
                </Text>
              </Pressable>
            ) : null}
            {m.phone ? (
              <Pressable
                onPress={() => Linking.openURL(`tel:${m.phone}`)}
                style={styles.contactRow}
              >
                <View style={styles.contactIconTile}>
                  <Phone color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.contactValue}>{m.phone}</Text>
              </Pressable>
            ) : null}
            {m.address || m.city ? (
              <Pressable
                onPress={() =>
                  Linking.openURL(
                    `https://maps.google.com/?q=${encodeURIComponent(
                      [m.address, m.city, m.postalCode].filter(Boolean).join(', '),
                    )}`,
                  )
                }
                style={styles.contactRow}
              >
                <View style={styles.contactIconTile}>
                  <MapPin color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.contactValue}>
                  {[m.address, m.city, m.postalCode].filter(Boolean).join(', ') || '—'}
                </Text>
              </Pressable>
            ) : null}
          </Card>
        ) : null}

        <Card padding="md" style={{ gap: spacing.sm }}>
          <Text style={styles.sectionEyebrow}>MEMBERSHIP</Text>
          <InfoRow
            icon={<Calendar color={c.primary} size={14} strokeWidth={1.5} />}
            label="Member since"
            value={longDate(m.membershipDate)}
          />
          {m.membershipClassCompleted ? (
            <InfoRow
              icon={<BadgeCheck color={c.gold} size={14} strokeWidth={1.5} />}
              label="Class completed"
              value={
                m.membershipClassCompletedAt
                  ? longDate(m.membershipClassCompletedAt)
                  : 'Date not recorded'
              }
            />
          ) : null}
          {m.secondaryBranchId ? (
            <InfoRow
              icon={<Building2 color={c.primary} size={14} strokeWidth={1.5} />}
              label="Secondary branch"
              value={m.isAtSecondaryBranch ? 'Currently visiting' : 'Registered'}
            />
          ) : null}
          {!m.redacted && m.dateOfBirth ? (
            <InfoRow
              icon={<Calendar color={c.primary} size={14} strokeWidth={1.5} />}
              label="Date of birth"
              value={longDate(m.dateOfBirth)}
            />
          ) : null}
        </Card>

        <Section title="Fellowships" icon={UsersRound} loading={fellowships.isLoading}>
          {(fellowships.data ?? []).length === 0 ? (
            <EmptyState message="Not in any fellowships yet." />
          ) : (
            (fellowships.data ?? []).map((f) => (
              <Pressable
                key={f.id}
                onPress={() => router.push(`/fellowships/${f.id}`)}
                style={styles.linkRow}
              >
                <Text style={styles.linkRowLabel}>{f.fellowshipName}</Text>
                {f.branchName ? (
                  <Text style={styles.linkRowMeta}>{f.branchName}</Text>
                ) : null}
              </Pressable>
            ))
          )}
        </Section>

        <Section title="Departments" icon={Building2} loading={departments.isLoading}>
          {(departments.data ?? []).length === 0 ? (
            <EmptyState message="Not in any departments yet." />
          ) : (
            (departments.data ?? []).map((d) => (
              <Pressable
                key={d.id}
                onPress={() => router.push(`/departments/${d.id}`)}
                style={styles.linkRow}
              >
                <Text style={styles.linkRowLabel}>{d.departmentName}</Text>
                {d.branchName ? (
                  <Text style={styles.linkRowMeta}>{d.branchName}</Text>
                ) : null}
              </Pressable>
            ))
          )}
        </Section>

        {(isSelf || canManageMember) ? (
          <Section
            title="Follow-up history"
            icon={History}
            loading={followupHistory.isLoading}
          >
            {(followupHistory.data ?? []).length === 0 ? (
              <EmptyState
                message={
                  isSelf
                    ? 'No follow-ups recorded on you yet.'
                    : 'No follow-ups recorded for this member yet.'
                }
              />
            ) : (
              (followupHistory.data ?? []).map((h) => (
                <FollowupHistoryRow key={h.id} row={h} />
              ))
            )}
            {canLogFollowup ? (
              <Button
                variant="secondary"
                label="Log a follow-up"
                onPress={() => setLogFollowupOpen(true)}
                testID="log-followup-open"
              />
            ) : null}
          </Section>
        ) : null}

        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconTile}>
              <Sparkles color={c.primary} size={14} strokeWidth={1.5} />
            </View>
            <Text style={styles.sectionTitle}>Roles</Text>
            {canManageRoles ? (
              <Pressable
                onPress={() => setRolePickerOpen(true)}
                style={styles.addRoleBtn}
                hitSlop={6}
                accessibilityLabel="Add role"
              >
                <Plus color={c.primary} size={16} strokeWidth={1.5} />
              </Pressable>
            ) : null}
          </View>
          <Card padding="md" style={{ gap: spacing.xs }}>
            {roles.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.sm }} />
            ) : (roles.data ?? []).length === 0 ? (
              <EmptyState message={canManageRoles ? 'No roles assigned. Tap + to add one.' : 'No roles assigned.'} />
            ) : (
              <>
                {(roles.data ?? []).map((r) => (
                  <Pressable
                    key={r.id}
                    onLongPress={
                      canManageRoles
                        ? () => confirmRemoveRole(r.id, r.roleName, roleScopeLabel(r))
                        : undefined
                    }
                    delayLongPress={350}
                    style={styles.roleRow}
                  >
                    <Badge label={r.roleName} variant="primary" size="sm" />
                    {roleScopeLabel(r) ? (
                      <Text style={styles.linkRowMeta}>{roleScopeLabel(r)}</Text>
                    ) : null}
                  </Pressable>
                ))}
                {canManageRoles ? (
                  <Text style={styles.longPressHint}>
                    Long-press a role to revoke it.
                  </Text>
                ) : null}
              </>
            )}
          </Card>
        </View>

        {/*
          Guardians, beside the emergency contact on purpose: the two answer
          different questions and the screen used to carry only one of them.

          A GUARDIAN is an account. The link hands that adult this child's
          record and their health details, and puts the child on their own My
          Children screen, so the person has to be a member here.

          An EMERGENCY CONTACT is the three fields below. No login, no access,
          just somebody to ring, which is the right place for a parent who
          worships at another church.

          Minors only. Guardianship over an adult is not a modelled concept and
          the API refuses it: it would let a safeguarding holder give a third
          party standing access to an adult member's health record.
        */}
        {m.isMinor && canSeeGuardians ? (
          <View style={styles.section}>
            <View style={styles.sectionHeader}>
              <View style={styles.sectionIconTile}>
                <GuardianIcon color={c.primary} size={14} strokeWidth={1.5} />
              </View>
              <Text style={styles.sectionTitle}>Guardians</Text>
              {canManageGuardians ? (
                <Pressable
                  onPress={() => setGuardianPickerOpen(true)}
                  style={styles.addRoleBtn}
                  hitSlop={6}
                  accessibilityLabel="Attach guardian"
                >
                  <Plus color={c.primary} size={16} strokeWidth={1.5} />
                </Pressable>
              ) : null}
            </View>
            <Card padding="md" style={{ gap: spacing.xs }}>
              {guardians.isLoading ? (
                <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.sm }} />
              ) : (guardians.data ?? []).length === 0 ? (
                <EmptyState
                  message={
                    canManageGuardians
                      ? 'Nobody holds this record. Tap + to attach a guardian, or put a name and number on the emergency contact if they are not a member here.'
                      : 'Nobody is recorded as a guardian.'
                  }
                />
              ) : (
                <>
                  {(guardians.data ?? []).map((g) => (
                    <Pressable
                      key={g.id}
                      onLongPress={
                        canManageGuardians
                          ? () =>
                              confirmRemoveGuardian(
                                g.guardianMemberId,
                                `${g.guardianFirstName} ${g.guardianLastName}`,
                                m.firstName,
                              )
                          : undefined
                      }
                      delayLongPress={350}
                      style={styles.guardianRow}
                    >
                      <Avatar
                        photoUrl={g.guardianPhotoUrl}
                        firstName={g.guardianFirstName}
                        lastName={g.guardianLastName}
                        size="sm"
                      />
                      <View style={{ flex: 1, minWidth: 0 }}>
                        <Text style={styles.guardianName} numberOfLines={1}>
                          {g.guardianFirstName} {g.guardianLastName}
                          {g.relationship ? ` · ${g.relationship}` : ''}
                        </Text>
                        <Text style={styles.linkRowMeta} numberOfLines={1}>
                          {g.guardianBranchName}
                        </Text>
                        {/*
                          A live link whose adult has been deactivated. Grant
                          resolution needs both sides active, so this link
                          reaches nobody and the row has to say so rather than
                          looking like the child is covered.
                        */}
                        {!g.guardianIsActive ? (
                          <Text style={styles.guardianStoodDown} numberOfLines={2}>
                            Deactivated, so this link reaches nobody
                          </Text>
                        ) : null}
                      </View>
                    </Pressable>
                  ))}
                  {canManageGuardians ? (
                    <Text style={styles.longPressHint}>
                      Long-press a guardian to remove their access.
                    </Text>
                  ) : null}
                </>
              )}
            </Card>
          </View>
        ) : null}

        {!m.redacted &&
        (m.emergencyContactName || m.emergencyContactPhone) ? (
          <Card padding="md" style={{ gap: spacing.sm }}>
            <Text style={styles.sectionEyebrow}>EMERGENCY CONTACT</Text>
            {m.emergencyContactName ? (
              <Text style={styles.emergencyName}>
                {m.emergencyContactName}
                {m.emergencyContactRelationship ? ` · ${m.emergencyContactRelationship}` : ''}
              </Text>
            ) : null}
            {m.emergencyContactPhone ? (
              <Pressable
                onPress={() => Linking.openURL(`tel:${m.emergencyContactPhone}`)}
                style={styles.contactRow}
              >
                <View style={styles.contactIconTile}>
                  <Phone color={c.primary} size={16} strokeWidth={1.5} />
                </View>
                <Text style={styles.contactValue}>{m.emergencyContactPhone}</Text>
              </Pressable>
            ) : null}
          </Card>
        ) : null}

        {canApprove || canManageMember ? (
        <View style={styles.section}>
          <View style={styles.sectionHeader}>
            <View style={styles.sectionIconTile}>
              <Settings color={c.primary} size={14} strokeWidth={1.5} />
            </View>
            <Text style={styles.sectionTitle}>Manage</Text>
          </View>
          <Card padding="md" style={{ gap: spacing.sm }}>
            {m.approvalStatus === 'pending' && canApprove ? (
              <>
                <Text style={styles.manageBlurb}>
                  This member signup is waiting for review.
                </Text>
                <View style={styles.manageRow}>
                  <Pressable
                    style={[styles.manageBtn, styles.manageBtnPrimary]}
                    onPress={() =>
                      approve.mutate(true, {
                        onError: (err) =>
                          alert.info(
                            'Approve failed',
                            err instanceof Error ? err.message : 'Please try again.',
                          ),
                      })
                    }
                    disabled={approve.isPending}
                  >
                    <Check color="#ffffff" size={14} strokeWidth={2} />
                    <Text style={styles.manageBtnLabelPrimary}>
                      {approve.isPending ? 'Working…' : 'Approve'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={[styles.manageBtn, styles.manageBtnOutline]}
                    onPress={() => confirmReject(`${m.firstName} ${m.lastName}`)}
                    disabled={approve.isPending}
                  >
                    <X color={c.danger} size={14} strokeWidth={2} />
                    <Text style={[styles.manageBtnLabel, { color: c.danger }]}>
                      Reject
                    </Text>
                  </Pressable>
                </View>
                <View style={styles.manageDivider} />
              </>
            ) : null}

            {m.memberType === 'member' && !m.membershipClassCompleted && canManageMember ? (
              <Pressable
                style={[styles.manageBtn, styles.manageBtnOutline]}
                onPress={markClassComplete}
                disabled={setClassComplete.isPending}
              >
                <Award color={c.gold} size={14} strokeWidth={1.5} />
                <Text style={[styles.manageBtnLabel, { color: c.goldDark }]}>
                  {setClassComplete.isPending
                    ? 'Saving…'
                    : 'Mark 4-week class complete'}
                </Text>
              </Pressable>
            ) : null}

            {m.membershipClassCompleted ? (
              <View style={styles.confirmedRow}>
                <BadgeCheck color={c.gold} size={14} strokeWidth={1.5} />
                <Text style={styles.confirmedLabel}>
                  {m.membershipClassCompletedAt
                    ? `Membership class completed ${longDate(m.membershipClassCompletedAt)}`
                    : 'Membership class completed. The date was not recorded.'}
                </Text>
              </View>
            ) : null}

            {canManageMember ? (
              m.isActive ? (
                <Pressable
                  style={[styles.manageBtn, styles.manageBtnDanger]}
                  onPress={() => confirmDeactivate(`${m.firstName} ${m.lastName}`)}
                  disabled={deactivate.isPending}
                >
                  <UserX color={c.danger} size={14} strokeWidth={1.5} />
                  <Text style={[styles.manageBtnLabel, { color: c.danger }]}>
                    {deactivate.isPending ? 'Deactivating…' : 'Deactivate member'}
                  </Text>
                </Pressable>
              ) : (
                <Pressable
                  style={[styles.manageBtn, styles.manageBtnPrimary]}
                  onPress={() =>
                    reactivate.mutate(undefined, {
                      onError: (err) =>
                        alert.info(
                          'Reactivate failed',
                          err instanceof Error ? err.message : 'Please try again.',
                        ),
                    })
                  }
                  disabled={reactivate.isPending}
                >
                  <UserCheck color="#ffffff" size={14} strokeWidth={1.5} />
                  <Text style={styles.manageBtnLabelPrimary}>
                    {reactivate.isPending ? 'Reactivating…' : 'Reactivate member'}
                  </Text>
                </Pressable>
              )
            ) : null}

            <Text style={styles.manageFootnote}>
              Actions require admin or branch-admin access. The API will refuse if you
              don&apos;t.
            </Text>
          </Card>
        </View>
        ) : null}
      </ScrollView>

      {/*
        No `branchId`, so the search spans every branch the caller's grants
        reach. A guardian link is branch-independent by design, because a
        parent who attends another branch must still reach their own child, and
        scoping this to the child's branch would hide the correct answer.
      */}
      <MemberPickerSheet
        open={guardianPickerOpen}
        onClose={() => setGuardianPickerOpen(false)}
        title="Attach a guardian"
        subtitle={`They will get ${m.firstName}'s full record and health details. Only pick someone who should hold that.`}
        excludeMemberIds={
          new Set([id, ...(guardians.data ?? []).map((g) => g.guardianMemberId)])
        }
        onPick={(memberId, picked) => {
          setGuardianPickerOpen(false);
          setGuardianRelationship('');
          setGuardianPicked({
            id: memberId,
            name: picked ? `${picked.firstName} ${picked.lastName}` : 'This member',
          });
        }}
      />

      {/*
        The relationship is asked for after the person is picked rather than
        alongside, because the picker is a search and this is one short answer
        about somebody already chosen. Free text and skippable: families do not
        fit a closed list, and the field is optional on the API.
      */}
      <GuardianRelationshipSheet
        picked={guardianPicked}
        childName={m.firstName}
        value={guardianRelationship}
        onChangeValue={setGuardianRelationship}
        submitting={attachGuardian.isPending}
        onCancel={() => setGuardianPicked(null)}
        onConfirm={() => {
          if (!guardianPicked) return;
          const relationship = guardianRelationship.trim();
          attachGuardian.mutate(
            {
              guardianMemberId: guardianPicked.id,
              ...(relationship ? { relationship } : {}),
            },
            {
              onSuccess: () => setGuardianPicked(null),
              onError: (err) =>
                alert.info(
                  'Attach failed',
                  err instanceof Error ? err.message : 'Please try again.',
                ),
            },
          );
        }}
      />

      <RolePickerSheet
        open={rolePickerOpen}
        onClose={() => setRolePickerOpen(false)}
        defaultBranchId={m.homeBranchId}
        allowChurchRoles={canAssignChurchRoles}
        canAssignInBranch={(branchId) =>
          caps.systemRole === 'admin' || caps.has('branch:rbac', { kind: 'branch', id: branchId })
        }
        onPick={(roleId, branchId) => {
          setRolePickerOpen(false);
          assignRole.mutate(
            branchId ? { roleId, branchId } : { roleId },
            {
              onError: (err) =>
                alert.info(
                  'Assign failed',
                  err instanceof Error ? err.message : 'Please try again.',
                ),
            },
          );
        }}
      />

      {logFollowupOpen && memberBranchId ? (
        <FollowupCreateSheet
          branchId={memberBranchId}
          member={{ memberId: id, memberName: `${m.firstName} ${m.lastName}` }}
          contextField={
            <FollowupContextPicker
              value={followupContext}
              onChange={setFollowupContext}
              fellowships={(fellowships.data ?? []).map((f) => ({
                id: f.id,
                name: f.fellowshipName,
              }))}
              departments={(departments.data ?? []).map((d) => ({
                id: d.id,
                name: d.departmentName,
              }))}
            />
          }
          onSubmit={async (payload) => {
            if (followupContext === 'branch') {
              return (await api.followups.createBranchFollowup({ ...payload, memberId: id })).data!;
            }
            const [kind, groupId] = followupContext.split(':');
            if (kind === 'fellowship') {
              return (await api.fellowships.followups.create(groupId!, id, payload)).data!;
            }
            return (await api.departments.followups.create(groupId!, id, payload)).data!;
          }}
          onClose={() => {
            setLogFollowupOpen(false);
            setFollowupContext('branch');
          }}
          onDone={() => {
            followupHistory.refetch();
            qc.invalidateQueries({ queryKey: ['followups'] });
            setLogFollowupOpen(false);
            setFollowupContext('branch');
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}

/**
 * "What are they to this child?", asked once somebody has been picked.
 *
 * Free text rather than a list, matching the column: families do not fit a
 * closed set, and the safeguarding page needs to show a reader something
 * truthful rather than the word "guardian" five times over. Skippable, because
 * the field is optional on the API and an unknown relationship should not stop
 * a child being given a guardian.
 */
function GuardianRelationshipSheet({
  picked,
  childName,
  value,
  onChangeValue,
  submitting,
  onCancel,
  onConfirm,
}: {
  picked: { id: string; name: string } | null;
  childName: string;
  value: string;
  onChangeValue: (v: string) => void;
  submitting: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  const styles = useThemedStyles(makeStyles);

  return (
    <Modal visible={!!picked} animationType="slide" transparent onRequestClose={onCancel}>
      <Pressable style={styles.modalBackdrop} onPress={onCancel}>
        <Pressable style={styles.rolePickerSheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.rolePickerHandle} />
          <Text style={styles.rolePickerTitle}>{picked?.name}</Text>
          <Text style={styles.rolePickerSub}>
            What are they to {childName}? You can leave this blank.
          </Text>
          <Input
            value={value}
            onChangeText={onChangeValue}
            placeholder="Mother, Father, Grandparent, Carer"
            maxLength={40}
            autoCapitalize="words"
          />
          <View style={{ gap: spacing.sm, marginTop: spacing.md }}>
            <Button
              label={submitting ? 'Attaching...' : 'Attach guardian'}
              onPress={onConfirm}
              disabled={submitting}
            />
            <Button label="Cancel" variant="secondary" onPress={onCancel} disabled={submitting} />
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function RolePickerSheet({
  open,
  onClose,
  defaultBranchId,
  allowChurchRoles,
  canAssignInBranch,
  onPick,
}: {
  open: boolean;
  onClose: () => void;
  defaultBranchId: string;
  /** Platform admins only. A church-wide role covers every branch. */
  allowChurchRoles: boolean;
  /** Does the caller hold `branch:rbac` over this branch? */
  canAssignInBranch: (branchId: string) => boolean;
  onPick: (roleId: string, branchId?: string) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const allRoles = useQuery({
    queryKey: ['members', 'roles', 'listAll'],
    enabled: open,
    queryFn: async () => (await api.members.roles.listAll()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });
  // `listWritable`, not `listPublic`. The public list is mounted before auth
  // and returns every active branch with no grant filtering, so this picker
  // offered a branch administrator every branch in the church and the server
  // now refuses all but theirs. Then narrowed again by `canAssignInBranch`,
  // because writable is `branch:write`, which a Branch DATA Admin holds
  // without holding `branch:rbac`.
  const branches = useQuery({
    queryKey: ['branches', 'listWritable'],
    enabled: open,
    queryFn: async () => (await api.branches.listWritable()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });

  const [pickedRoleId, setPickedRoleId] = useState<string | null>(null);
  const [branchId, setBranchId] = useState(defaultBranchId);

  // A church-scoped role (Safeguarding Head, Membership Admin, Gift Aid
  // Admin) reaches every branch, so the branch question has no answer. The
  // sheet asked it for every role and refused to enable Assign until it was
  // answered, so granting Gift Aid Admin meant naming a branch the grant then
  // ignored.
  const offeredRoles = (allRoles.data ?? []).filter(
    (r) => allowChurchRoles || r.scopeKind !== 'church',
  );
  const offeredBranches = (branches.data ?? []).filter((b) => canAssignInBranch(b.id));
  const pickedRole = offeredRoles.find((r) => r.id === pickedRoleId);
  const pickedRoleIsChurchWide = pickedRole?.scopeKind === 'church';

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <Pressable style={styles.modalBackdrop} onPress={onClose}>
        <Pressable style={styles.rolePickerSheet} onPress={(e) => e.stopPropagation()}>
          <View style={styles.rolePickerHandle} />
          <Text style={styles.rolePickerTitle}>Assign a role</Text>
          <Text style={styles.rolePickerSub}>
            {pickedRoleIsChurchWide
              ? 'This role covers the whole church, so there is no branch to pick.'
              : 'Pick a role and the branch it applies to.'}
          </Text>

          <ScrollView style={{ maxHeight: 380 }}>
            {allRoles.isLoading ? (
              <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.md }} />
            ) : (
              offeredRoles.map((r) => {
                const isSelected = pickedRoleId === r.id;
                return (
                  <Pressable
                    key={r.id}
                    onPress={() => setPickedRoleId(r.id)}
                    style={[
                      styles.rolePickerOption,
                      isSelected && styles.rolePickerOptionActive,
                    ]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={styles.rolePickerOptionLabel}>{r.roleName}</Text>
                      {r.description ? (
                        <Text style={styles.rolePickerOptionMeta} numberOfLines={2}>
                          {r.description}
                        </Text>
                      ) : null}
                    </View>
                    {isSelected ? (
                      <Check color={c.primary} size={16} strokeWidth={2} />
                    ) : (
                      <ChevronRight
                        color={c.inkVeryFaded}
                        size={16}
                        strokeWidth={1.5}
                      />
                    )}
                  </Pressable>
                );
              })
            )}
          </ScrollView>

          {pickedRoleId && !pickedRoleIsChurchWide ? (
            <View style={styles.branchPickerRow}>
              <Text style={styles.branchPickerLabel}>Branch</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={{ flexGrow: 0, flexShrink: 0 }}
                contentContainerStyle={{ flexDirection: 'row', gap: spacing.xs }}
              >
                {offeredBranches.map((b) => {
                  const active = branchId === b.id;
                  return (
                    <Pressable
                      key={b.id}
                      onPress={() => setBranchId(b.id)}
                      style={[
                        styles.branchChip,
                        active && styles.branchChipActive,
                      ]}
                    >
                      <Text
                        style={[
                          styles.branchChipLabel,
                          active && styles.branchChipLabelActive,
                        ]}
                        numberOfLines={1}
                      >
                        {b.branchName}
                      </Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </View>
          ) : null}

          <View style={styles.rolePickerActions}>
            <Pressable style={styles.rolePickerCancel} onPress={onClose}>
              <Text style={styles.rolePickerCancelLabel}>Cancel</Text>
            </Pressable>
            <Pressable
              style={[
                styles.rolePickerAssign,
                (!pickedRoleId || (!pickedRoleIsChurchWide && !branchId)) && { opacity: 0.5 },
              ]}
              disabled={!pickedRoleId || (!pickedRoleIsChurchWide && !branchId)}
              onPress={() => {
                if (!pickedRoleId) return;
                onPick(pickedRoleId, pickedRoleIsChurchWide ? undefined : branchId);
              }}
            >
              <Text style={styles.rolePickerAssignLabel}>Assign</Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

function InfoRow({
  icon,
  label,
  value,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.infoRow}>
      <View style={styles.infoIcon}>{icon}</View>
      <Text style={styles.infoLabel}>{label}</Text>
      <Text style={styles.infoValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Section({
  title,
  icon: Icon,
  loading,
  children,
}: {
  title: string;
  icon: typeof UsersRound;
  loading?: boolean;
  children: React.ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <View style={styles.section}>
      <View style={styles.sectionHeader}>
        <View style={styles.sectionIconTile}>
          <Icon color={c.primary} size={14} strokeWidth={1.5} />
        </View>
        <Text style={styles.sectionTitle}>{title}</Text>
      </View>
      <Card padding="md" style={{ gap: spacing.xs }}>
        {loading ? (
          <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.sm }} />
        ) : (
          children
        )}
      </Card>
    </View>
  );
}

/**
 * Which context this follow-up is being recorded under.
 *
 * Pastoral first and always offered: it is the only context a member in no
 * fellowship and no department has, and it is a deliberate choice for a
 * pastor following up somebody who is in both. The logger declares it every
 * time rather than it being inferred from the groups the member happens to
 * belong to (09/12/2026), because the records are visible to different people
 * and inferring it would file the call somewhere the caller did not mean.
 *
 * Chips rather than a dropdown: `packages/ui-native` has no Select, and the
 * list is short enough that every option being on screen is better anyway.
 */
function FollowupContextPicker({
  value,
  onChange,
  fellowships,
  departments,
}: {
  value: string;
  onChange: (next: string) => void;
  fellowships: { id: string; name: string }[];
  departments: { id: string; name: string }[];
}) {
  const options = [
    { id: 'branch', label: 'Pastoral' },
    ...fellowships.map((f) => ({ id: `fellowship:${f.id}`, label: f.name })),
    ...departments.map((d) => ({ id: `department:${d.id}`, label: d.name })),
  ];
  return (
    <View style={{ gap: 4 }}>
      <ChipRow>
        {options.map((o) => (
          <Chip
            key={o.id}
            label={o.label}
            selected={o.id === value}
            onPress={() => onChange(o.id)}
            testID={`followup-context-${o.id}`}
          />
        ))}
      </ChipRow>
    </View>
  );
}

// One row per follow-up in the history section. Shows method icon, scope,
// outcome badge, date, note preview, and welfare/safeguarding chips when
// flagged. Compact so 5-10 rows fit without dominating the profile.
function FollowupHistoryRow({
  row,
}: {
  row: {
    id: string;
    // 'branch' = a pastoral follow-up made outside any group, so it carries
    // no scope name — see member_followups in @kairos/database.
    source: 'fellowship' | 'department' | 'branch';
    scopeName: string | null;
    contactedAt: string;
    type: 'contact' | 'visit';
    methods: string[] | null;
    contactMethod: string;
    contactReached: boolean | null;
    interestLevel: string | null;
    visitKind: 'in_person' | 'virtual' | null;
    visitOutcome: 'present' | 'not_present' | 'rescheduled' | null;
    notes: string | null;
    welfareConcern: boolean;
    safeguardingConcern: boolean;
    recordedByFirstName: string;
    recordedByLastName: string;
  };
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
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
      ? row.interestLevel === 'interested'
      ? 'Interested'
        : row.interestLevel === 'not_interested'
          ? 'Not interested'
          : 'Reached'
      : row.contactReached === false
        ? 'No answer'
        : null;
  const outcomeVariant: 'primary' | 'neutral' | 'gold' | 'success' =
    outcomeLabel === 'Present' || outcomeLabel === 'Interested'
      ? 'success'
      : outcomeLabel === 'Not present' || outcomeLabel === 'No answer'
        ? 'gold'
        : 'primary';

  const methodLabel = isVisit
    ? row.visitKind === 'virtual'
      ? 'Virtual visit'
      : 'Home visit'
    : (row.methods ?? [row.contactMethod])
        .map((m) =>
          m === 'phone_call'
            ? 'Call'
            : m === 'text_message'
              ? 'Text'
              : m === 'whatsapp'
                ? 'WhatsApp'
                : m === 'email'
                  ? 'Email'
                  : m,
        )
        .join(' · ');

  return (
    <View style={styles.historyRow}>
      <View style={styles.historyIconTile}>
        <Icon color={c.primary} size={14} strokeWidth={1.5} />
      </View>
      <View style={{ flex: 1, gap: 4 }}>
        <View style={styles.historyTopRow}>
          <Text style={styles.historyMethod} numberOfLines={1}>
            {methodLabel}
          </Text>
          {outcomeLabel ? (
            <Badge label={outcomeLabel} variant={outcomeVariant} size="sm" />
          ) : null}
        </View>
        <Text style={styles.historyMeta} numberOfLines={1}>
          {dateLabel} · {row.scopeName ?? 'Branch'} · by {row.recordedByFirstName}{' '}
          {row.recordedByLastName}
        </Text>
        {row.notes ? (
          <Text style={styles.historyNotes} numberOfLines={2}>
            {row.notes}
          </Text>
        ) : null}
        {(row.welfareConcern || row.safeguardingConcern) ? (
          <View style={styles.historyChipRow}>
            {row.welfareConcern ? (
              <Badge label="Welfare" variant="gold" size="sm" />
            ) : null}
            {row.safeguardingConcern ? (
              <Badge label="Safeguarding" variant="danger" size="sm" />
            ) : null}
          </View>
        ) : null}
      </View>
    </View>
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
  headerTitle: { ...typography.cardTitle, color: c.ink, flex: 1, textAlign: 'center' },
  container: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  centered: {
    padding: spacing.xl,
    alignItems: 'center',
    gap: spacing.sm,
  },
  errorTitle: { ...typography.cardTitle, color: c.ink },
  errorMeta: { ...typography.body, color: c.inkMuted, textAlign: 'center' },
  heroCard: {
    borderRadius: radii.lg,
    padding: spacing.lg,
    alignItems: 'center',
    gap: spacing.sm,
  },
  heroBadgeRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
    justifyContent: 'center',
  },
  heroBadgePill: {
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(255,255,255,0.2)',
  },
  heroBadgePillLabel: {
    ...typography.eyebrow,
    color: '#ffffff',
    fontSize: 9,
  },
  heroBadgePillGold: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(248,181,55,0.25)',
  },
  heroBadgePillGoldLabel: {
    ...typography.eyebrow,
    color: c.gold,
    fontSize: 9,
  },
  heroBadgePillRed: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: spacing.sm,
    paddingVertical: 3,
    borderRadius: radii.pill,
    backgroundColor: 'rgba(225,29,72,0.35)',
  },
  heroBadgePillRedLabel: {
    ...typography.eyebrow,
    color: '#ffffff',
    fontSize: 9,
  },
  heroName: {
    ...typography.screenTitle,
    color: '#ffffff',
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  heroBranch: {
    ...typography.body,
    color: 'rgba(255,255,255,0.85)',
  },
  redactedBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    backgroundColor: 'rgba(59,130,246,0.08)',
  },
  redactedLabel: {
    ...typography.meta,
    color: c.ink,
    flex: 1,
    lineHeight: 15,
  },
  sectionEyebrow: {
    ...typography.eyebrow,
    color: c.inkMuted,
  },
  contactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  contactIconTile: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(93,63,211,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contactValue: {
    ...typography.body,
    color: c.ink,
    flex: 1,
  },
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: 3,
  },
  infoIcon: {
    width: 20,
    alignItems: 'center',
  },
  infoLabel: {
    ...typography.meta,
    color: c.inkMuted,
    flex: 1,
  },
  infoValue: {
    ...typography.body,
    color: c.ink,
    fontWeight: '500',
    flexShrink: 1,
    maxWidth: '60%',
    textAlign: 'right',
  },
  section: { gap: spacing.sm },
  sectionHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  sectionIconTile: {
    width: 24,
    height: 24,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(93,63,211,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  sectionTitle: { ...typography.cardTitle, color: c.ink, flex: 1 },
  linkRow: {
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.divider,
    gap: 2,
  },
  linkRowLabel: { ...typography.body, color: c.ink, fontWeight: '500' },
  linkRowMeta: { ...typography.meta, color: c.inkMuted },
  roleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  guardianRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.xs,
  },
  guardianName: { ...typography.body, color: c.ink, fontWeight: '500' },
  // The gold warning tone, not the red one. A deactivated guardian is a gap to
  // close, not a breach: somebody held this child and has left.
  guardianStoodDown: { ...typography.meta, color: c.goldDark, fontWeight: '500' },
  historyRow: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: c.divider,
  },
  historyIconTile: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: 'rgba(93,63,211,0.10)',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  historyTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: spacing.sm,
  },
  historyMethod: {
    ...typography.body,
    color: c.ink,
    fontWeight: '600',
    flex: 1,
  },
  historyMeta: {
    ...typography.meta,
    color: c.inkMuted,
  },
  historyNotes: {
    ...typography.meta,
    color: c.inkMuted,
    lineHeight: 18,
  },
  historyChipRow: {
    flexDirection: 'row',
    gap: 6,
    marginTop: 2,
  },
  emergencyName: {
    ...typography.body,
    color: c.ink,
    fontWeight: '500',
  },
  manageBlurb: {
    ...typography.meta,
    color: c.inkMuted,
    lineHeight: 16,
  },
  manageRow: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  manageDivider: {
    height: StyleSheet.hairlineWidth,
    backgroundColor: c.divider,
    marginVertical: spacing.xs,
  },
  manageBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.sm + 2,
    borderRadius: radii.md,
  },
  manageBtnPrimary: {
    backgroundColor: c.primary,
  },
  manageBtnOutline: {
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
  },
  manageBtnDanger: {
    borderWidth: 1.5,
    borderColor: 'rgba(225,29,72,0.4)',
    backgroundColor: c.card,
  },
  manageBtnLabel: {
    ...typography.button,
    fontSize: 13,
  },
  manageBtnLabelPrimary: {
    ...typography.button,
    fontSize: 13,
    color: '#ffffff',
  },
  confirmedRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
    paddingVertical: spacing.xs,
  },
  confirmedLabel: {
    ...typography.meta,
    color: c.goldDark,
    fontWeight: '600',
  },
  manageFootnote: {
    ...typography.meta,
    color: c.inkFaded,
    marginTop: spacing.xs,
    lineHeight: 15,
  },
  addRoleBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(93,63,211,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  longPressHint: {
    ...typography.meta,
    color: c.inkFaded,
    textAlign: 'center',
    marginTop: spacing.xs,
  },
  modalBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(10,10,15,0.5)',
    justifyContent: 'flex-end',
  },
  rolePickerSheet: {
    backgroundColor: c.card,
    borderTopLeftRadius: radii.lg,
    borderTopRightRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.xl,
    paddingTop: spacing.md,
    gap: spacing.md,
  },
  rolePickerHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    backgroundColor: c.inkGhost,
    alignSelf: 'center',
  },
  rolePickerTitle: {
    ...typography.cardTitle,
    color: c.ink,
  },
  rolePickerSub: {
    ...typography.meta,
    color: c.inkMuted,
    marginTop: -6,
  },
  rolePickerOption: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingVertical: spacing.md,
    paddingHorizontal: spacing.sm,
    borderRadius: radii.md,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.divider,
  },
  rolePickerOptionActive: {
    backgroundColor: 'rgba(93,63,211,0.06)',
  },
  rolePickerOptionLabel: {
    ...typography.body,
    color: c.ink,
    fontWeight: '600',
  },
  rolePickerOptionMeta: {
    ...typography.meta,
    color: c.inkMuted,
    marginTop: 2,
    lineHeight: 15,
  },
  branchPickerRow: {
    gap: spacing.xs,
  },
  branchPickerLabel: {
    ...typography.eyebrow,
    color: c.inkMuted,
  },
  branchChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: c.subtle,
  },
  branchChipActive: {
    backgroundColor: c.primary,
  },
  branchChipLabel: {
    ...typography.meta,
    color: c.ink,
    fontWeight: '600',
  },
  branchChipLabelActive: {
    color: '#ffffff',
  },
  rolePickerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    marginTop: spacing.sm,
  },
  rolePickerCancel: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    borderWidth: 1,
    borderColor: c.border,
    backgroundColor: c.card,
  },
  rolePickerCancelLabel: {
    ...typography.button,
    color: c.ink,
    fontSize: 14,
  },
  rolePickerAssign: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: spacing.md,
    borderRadius: radii.md,
    backgroundColor: c.primary,
  },
  rolePickerAssignLabel: {
    ...typography.button,
    color: '#ffffff',
    fontSize: 14,
  },
});
}

