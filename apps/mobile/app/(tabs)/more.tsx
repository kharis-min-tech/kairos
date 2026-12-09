import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Pressable, Linking } from 'react-native';
import { alert } from '@/lib/alert';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import {
  LogOut,
  ChevronRight,
  Bell,
  BookOpen,
  Calendar,
  ClipboardList,
  Users,
  UsersRound,
  Building2,
  Sparkles,
  GraduationCap,
  CalendarClock,
  UserPlus,
  Handshake,
  HeartHandshake,
  CheckSquare,
  Repeat,
  BarChart3,
  PieChart,
  Map,
  FileText,
  Shield,
  ShieldAlert,
  Lock,
  History,
  Download,
  Palette,
  HelpCircle,
  Info,
} from 'lucide-react-native';
import type { LucideIcon } from 'lucide-react-native';
import {
  Card,
  Avatar,
  spacing,
  typography,
  radii,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { useAuthStore } from '@/store/auth';
import { DIRECTORY_CAPABILITIES, useCapabilities } from '@/lib/capabilities';

const HELP_URL = 'https://docs.kairos.kharis.org';
const ABOUT_URL = 'https://docs.kairos.kharis.org/getting-started/what-is-kairos';

export default function More() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const user = useAuthStore((s) => s.user);
  const clearSession = useAuthStore((s) => s.clearSession);
  const caps = useCapabilities();

  // Section-level gates.
  //
  // `hasAnyLeadership` means "holds any grant at all", which is not the
  // question any single destination asks. It drove four rows — Approvals,
  // Follow-ups, Rota and Fellowship attendance — so a Membership Admin, a New
  // Believers mentor and a Safeguarding Lead were each offered all four and
  // reached an empty screen in every one. It now gates nothing on its own;
  // each row below asks for what its own destination requires.
  const branchScope = user?.homeBranchId
    ? { kind: 'branch' as const, id: user.homeBranchId }
    : null;
  const canWriteBranch = !!branchScope && caps.has('branch:write', branchScope);
  const canSeeAdminSection = caps.systemRole === 'admin' || canWriteBranch;
  // Mirrors the gate inside apps/mobile/app/members/index.tsx, which mirrors
  // the capabilities GET /api/members accepts. All three must agree: a row
  // that leads straight to a redirect is worse than no row.
  const canSeeDirectory = DIRECTORY_CAPABILITIES.some((cap) => caps.has(cap));
  const canSeeReports =
    caps.systemRole === 'admin' || (!!branchScope && caps.has('branch:read', branchScope));
  // Whoever can approve something. Mirrors what `listMyApprovals` actually
  // resolves per grant: branch-wide signups need `signup:approve`, and the
  // join-request queues need a fellowship or department grant. Holders of
  // membership, gift-aid, safeguarding or new-believers grants can approve
  // nothing, and used to be shown a permanent "All caught up".
  const canApproveSomething =
    caps.systemRole === 'admin' ||
    caps.has('signup:approve') ||
    caps.grants.some((g) => g.scope.kind === 'fellowship' || g.scope.kind === 'department');
  // Taking a register is a fellowship-leader act, or a branch admin acting over
  // one. Matches /rollcall, /rollcall/[id] and the API, which all require
  // `fellowship:write`.
  const canTakeRegister =
    caps.systemRole === 'admin' || caps.grantsOf('FellowshipLeader').length > 0 || canWriteBranch;
  // Lifted verbatim from app/concerns.tsx's own `canAccess`. This row was
  // gated on `branch:write`, which matches NEITHER capability — so a Branch
  // Data Admin saw it and was redirected, while the Safeguarding Lead and
  // Safeguarding Head, the two roles the screen exists for, never saw the row
  // at all. They hold `safeguarding:read` and not `branch:write`, by design:
  // safeguarding is deliberately independent of branch leadership.
  const canSeeConcerns =
    !!branchScope &&
    (caps.has('welfare:read', branchScope) || caps.has('safeguarding:read', branchScope));
  // New Believers team = mentors, teachers, or branch admins. Plain members
  // only see their own journey (already surfaced under "For you"), not the
  // full pipeline or the sessions scheduling surface.
  const canSeeNewBelieversTeam =
    caps.systemRole === 'admin' ||
    caps.has('newbelievers:mentor') ||
    caps.has('newbelievers:teach') ||
    (user?.homeBranchId ? caps.has('branch:write', { kind: 'branch', id: user.homeBranchId }) : false);

  const handleSignOut = async () => {
    const confirmed = await alert.confirm({
      title: 'Sign out',
      message: 'You will need to sign in again to use the app.',
      confirmLabel: 'Sign out',
      destructive: true,
    });
    if (!confirmed) return;
    await clearSession();
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scroll}>
        <Text style={styles.pageTitle}>More</Text>

        <Pressable onPress={() => router.push('/profile')}>
          <Card padding="md" style={styles.profileCard}>
            <Avatar
              size="md"
              photoUrl={user?.photoUrl}
              firstName={user?.firstName}
              lastName={user?.lastName}
            />
            <View style={styles.profileText}>
              <Text style={styles.profileName}>
                {user ? `${user.firstName} ${user.lastName}` : 'Signed in'}
              </Text>
              <Text style={styles.profileMeta}>{user?.email ?? ''}</Text>
            </View>
            <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
          </Card>
        </Pressable>

        {/* Nav taxonomy: plain nouns, one vocabulary shared with the web
            sidebar and both control centres. Clusters are named for what
            they contain, so a new module has an obvious home and nobody has
            to learn a scheme. Row-level capability gates are unchanged from
            the previous grouping — only the grouping moved. */}

        <Section label="For you">
          {/* "Notifications" is hidden until it has something to show.
              Nothing is wired into `/notifications` yet, so the row led to an
              empty screen — a dead end of exactly the kind this nav was just
              audited for, and one we put there ourselves.

              The screen and its route stay; only the way in is withheld.
              "Notification preferences" under Settings is a different thing
              and works, so it remains. Restore this row in the same change
              that gives it something to list. */}
          <NavRow
            icon={Calendar}
            label="My attendance"
            onPress={() => router.push('/my-attendance')}
          />
          <NavRow
            icon={UsersRound}
            label="My fellowship"
            onPress={() => router.push('/my-fellowship')}
          />
          <NavRow
            icon={Building2}
            label="My department"
            onPress={() => router.push('/my-department')}
          />
          <NavRow icon={Map} label="My branch" onPress={() => router.push('/my-branch')} />
          <NavRow
            icon={BookOpen}
            label="My New Believer journey"
            onPress={() => router.push('/new-believers?scope=mine')}
          />
          <NavRow
            icon={FileText}
            label="My form submissions"
            onPress={() => router.push('/my-form-submissions')}
          />
          {/* Donor-facing and gated on nothing but being signed in, like the
              rest of this cluster. The Gift Aid ADMIN surface (register,
              matching, HMRC export) stays on web — it is desk work with a CSV
              export at the end of it. */}
          <NavRow
            icon={HeartHandshake}
            label="Gift Aid"
            onPress={() => router.push('/gift-aid' as never)}
          />
        </Section>

        <Section label="People">
          <NavRow
            icon={Users}
            label="Members directory"
            show={canSeeDirectory}
            onPress={() => router.push('/members')}
          />
          <NavRow
            icon={CheckSquare}
            label="Approvals"
            show={canApproveSomething}
            onPress={() => router.push('/approvals')}
          />
          {/* Personal inbox for everyone; the branch-wide queues inside are
              gated on branch:write by the screen itself. */}
          <NavRow
            icon={Handshake}
            label="Follow-ups"
            onPress={() => router.push('/follow-ups')}
          />
          <NavRow
            icon={ShieldAlert}
            label="Concerns"
            show={canSeeConcerns}
            onPress={() => router.push('/concerns' as never)}
          />
          {/* Membership classes are church-wide, so this is open to every
              member: they browse cohorts, join the interest pool and track
              their own progress. Enrolment is not self-service — an admin
              admits from the pool — and membership admins get the pool and
              register surfaces on the same screen. */}
          <NavRow
            icon={GraduationCap}
            label="Membership classes"
            onPress={() => router.push('/membership' as never)}
          />
          <NavRow
            icon={Sparkles}
            label="New Believers pipeline"
            show={canSeeNewBelieversTeam}
            onPress={() => router.push('/new-believers')}
          />
          {/* Scheduling sessions is a branch-admin act — the screen's own
              gate is branch:write. Mentors and teachers get the pipeline row
              above, not this one. */}
          <NavRow
            icon={CalendarClock}
            label="New Believers sessions"
            show={canSeeAdminSection}
            onPress={() => router.push('/new-believers/sessions' as never)}
          />
          <NavRow icon={Handshake} label="Souls" onPress={() => router.push('/souls')} />
          <NavRow
            icon={UserPlus}
            label="Outreach programs"
            onPress={() => router.push('/outreach')}
          />
          <NavRow
            icon={Users}
            label="Dormant attendees"
            show={canSeeAdminSection}
            onPress={() => router.push('/forms/attendees' as never)}
          />
          <NavRow icon={FileText} label="Fill a form" onPress={() => router.push('/forms')} />
          <NavRow
            icon={ClipboardList}
            label="Form submissions"
            show={canSeeAdminSection}
            onPress={() => router.push('/forms/submissions' as never)}
          />
        </Section>

        <Section label="Groups">
          <NavRow
            icon={UsersRound}
            label="Fellowships"
            onPress={() => router.push('/fellowships')}
          />
          <NavRow
            icon={Building2}
            label="Departments"
            onPress={() => router.push('/departments')}
          />
          {/* `/rota` is api.me.rota() — the caller's OWN serving duties. It was
              gated on holding a grant, so a rostered department member could
              not see their own duty while a Gift Aid Admin, who serves on
              nothing, could. */}
          <NavRow icon={Repeat} label="Rota" onPress={() => router.push('/rota')} />
        </Section>

        <Section label="Services">
          <NavRow
            icon={BarChart3}
            label="Services"
            show={canSeeReports}
            onPress={() => router.push('/attendance' as never)}
          />
          <NavRow
            icon={ClipboardList}
            label="Check-in desk"
            show={canSeeAdminSection}
            onPress={() => router.push('/admin/checkin')}
          />
          <NavRow
            icon={ClipboardList}
            label="Fellowship attendance"
            show={canTakeRegister}
            onPress={() => router.push('/rollcall')}
          />
        </Section>

        <Section label="Insights">
          <NavRow
            icon={PieChart}
            label="Reports"
            show={canSeeReports}
            onPress={() => router.push('/reports')}
          />
          <NavRow
            icon={PieChart}
            label="Souls dashboard"
            onPress={() => router.push('/souls-dashboard' as never)}
          />
        </Section>

        <Section label="Organisation">
          <NavRow
            icon={Building2}
            label="Branch settings"
            show={canSeeAdminSection}
            onPress={() => router.push('/branches')}
          />
          <NavRow
            icon={Map}
            label="Regions"
            show={caps.systemRole === 'admin'}
            onPress={() => router.push('/regions')}
          />
        </Section>

        <Section label="Settings">
          <NavRow
            icon={Bell}
            label="Notification preferences"
            onPress={() => router.push('/notification-preferences')}
          />
          <NavRow
            icon={Shield}
            label="Privacy & consent"
            onPress={() => router.push('/privacy-consent')}
          />
          <NavRow
            icon={Download}
            label="Data & privacy"
            onPress={() => router.push('/data-privacy')}
          />
          <NavRow icon={Lock} label="Security" onPress={() => router.push('/security')} />
          <NavRow
            icon={History}
            label="Recent activity"
            onPress={() => router.push('/recent-activity')}
          />
          <NavRow
            icon={Palette}
            label="Appearance"
            onPress={() => router.push('/appearance' as never)}
          />
        </Section>

        <Section label="Help">
          <NavRow
            icon={HelpCircle}
            label="Help & Guides"
            onPress={() => Linking.openURL(HELP_URL)}
          />
          <NavRow
            icon={Info}
            label="About iKharis"
            onPress={() => Linking.openURL(ABOUT_URL)}
          />
        </Section>

        <Pressable onPress={handleSignOut} style={styles.signOutRow}>
          <LogOut color={c.danger} size={18} strokeWidth={1.5} />
          <Text style={styles.signOutLabel}>Sign out</Text>
        </Pressable>

        <Text style={styles.footerLabel}>iKharis v1.0 · Kharis Church</Text>
      </ScrollView>
    </SafeAreaView>
  );
}

/**
 * A collapsible nav cluster, collapsed by default. With 37 rows across eight
 * clusters the flat list was a long scroll, and it only grows as modules land
 * — collapsed headers keep the whole taxonomy on one screen.
 *
 * Renders nothing when every row inside is gated out — React.Children.toArray
 * drops the `null`s a capability check leaves behind, so a plain member never
 * sees an empty "Organisation" heading. Gated rows must therefore be written
 * as `{cond ? <NavRow/> : null}` siblings, not wrapped in a fragment, or the
 * fragment counts as one present child.
 */
function Section({
  label,
  defaultOpen = false,
  children,
}: {
  label: string;
  defaultOpen?: boolean;
  children: React.ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const [open, setOpen] = useState(defaultOpen);

  // Count the rows that will actually RENDER, not the elements passed in.
  //
  // `React.Children.toArray` drops `null`, which is why the original
  // `{cond ? <NavRow/> : null}` form let a fully gated-out cluster disappear.
  // The declarative `show={cond}` form is better in every other way — a gate
  // on the row cannot be forgotten the way one wrapped around it can — but it
  // changes this: `<NavRow show={false} />` is still a child element, and
  // NavRow only returns null once it renders, deeper down. So the length check
  // saw rows that were never going to appear.
  //
  // Caught on an emulator, as a plain member: "Services 3" and
  // "Organisation 2" headers that expanded to nothing. Neither the capability
  // logic nor the row-level tests were wrong — only this count, which no test
  // was looking at.
  const visible = React.Children.toArray(children).filter(
    (child) =>
      !React.isValidElement(child) ||
      (child.props as { show?: boolean }).show !== false,
  );
  if (visible.length === 0) return null;
  return (
    <View style={styles.group}>
      <Pressable
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={label}
        style={styles.groupHeader}
      >
        <ChevronRight
          color={c.inkFaded}
          size={14}
          strokeWidth={2}
          style={{ transform: [{ rotate: open ? '90deg' : '0deg' }] }}
        />
        <Text style={styles.groupLabel}>{label}</Text>
        <Text style={styles.groupCount}>{visible.length}</Text>
      </Pressable>
      {open ? children : null}
    </View>
  );
}

function NavRow({
  icon: Icon,
  label,
  onPress,
  show = true,
}: {
  icon: LucideIcon;
  label: string;
  onPress: () => void;
  /**
   * Whether the caller may reach the destination. Declared on the row rather
   * than left to a ternary wrapped around it: two rows pointing at guarded
   * pages were rendered for everyone, so a plain member tapped them and was
   * bounced straight back. A gate that lives on the row cannot be forgotten
   * as easily as one that lives around it.
   */
  show?: boolean;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  if (!show) return null;
  return (
    <Pressable
      onPress={onPress}
      style={styles.row}
      accessibilityRole="button"
      // Rows are addressed by testID in the persona tests, not by their text:
      // "Services" is both a cluster heading and a row inside it, so a text
      // query cannot tell the heading from the row and a plain member read as
      // though they could see the leadership row.
      testID={`nav-row-${label}`}
    >
      <View style={styles.rowIcon}>
        <Icon color={c.inkFaded} size={18} strokeWidth={1.5} />
      </View>
      <Text style={styles.rowLabel}>{label}</Text>
      <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
    </Pressable>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  scroll: {
    padding: spacing.lg,
    gap: spacing.lg,
  },
  pageTitle: {
    ...typography.screenTitle,
    color: c.ink,
  },
  profileCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
  },
  profileText: { flex: 1, gap: 2 },
  profileName: { ...typography.cardTitle, color: c.ink },
  profileMeta: { ...typography.meta, color: c.inkMuted },
  group: { gap: spacing.xs },
  groupHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
  },
  groupLabel: {
    ...typography.eyebrow,
    color: c.inkFaded,
    flex: 1,
  },
  groupCount: {
    ...typography.meta,
    color: c.inkVeryFaded,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    backgroundColor: c.card,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.md,
  },
  rowIcon: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowLabel: { ...typography.body, color: c.ink, flex: 1 },
  rowLabelSoon: { color: c.inkMuted },
  signOutRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.md,
  },
  signOutLabel: {
    ...typography.body,
    color: c.danger,
    fontWeight: '600',
  },
  footerLabel: {
    ...typography.meta,
    color: c.inkFaded,
    textAlign: 'center',
    marginTop: spacing.lg,
  },
});
}

