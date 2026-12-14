'use client';

export const runtime = 'edge';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { toast } from 'sonner';
import { useMember, useMemberRoles, useRemoveRole, useDeactivateMember, useApproveMember, useReactivateMember, useResetMemberMfa, useAssignRole, useAllRoles, useSetMembershipClass, useMemberFollowupHistory } from '@/hooks/use-members';
import { useCapabilities } from '@/hooks/use-capabilities';
import { useMyChildren } from '@/hooks/use-me';
import { useFellowships, useAddFellowshipMember } from '@/hooks/use-fellowships';
import { useWritableBranches } from '@/hooks/use-branches';
import { CHURCH_SCOPE_LABEL, formatDate, formatShortDate, roleScopeLabel } from '@kairos/core';
import { Button, CustomSelect, Badge } from '@kairos/ui';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@kairos/ui';
import { DateSelect } from '@/components/date-select';
import { useAuthStore } from '@/lib/auth-store';
import { MemberAvatar } from '@/components/member-avatar';
import { Lock, BadgeCheck, Phone, MessageCircle, Home, History } from 'lucide-react';
import { SafeguardingSection } from './_components/safeguarding-section';
import { GuardianLinks } from '@/components/guardian-links';
import { useConfirm } from '@/components/confirm-dialog';
import type { MemberFollowupHistoryItem } from '@kairos/types';
import { LogFollowup } from './_components/log-followup';
import { activeBranchIdOrNull } from '@kairos/types';

export default function MemberDetailPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const { data: member, isLoading, error } = useMember(id);
  const { data: roles } = useMemberRoles(id);
  const removeRole = useRemoveRole();
  const deactivate = useDeactivateMember();
  const reactivate = useReactivateMember();
  const resetMfa = useResetMemberMfa();
  const approve = useApproveMember();
  const assignRole = useAssignRole();
  const setMembershipClass = useSetMembershipClass();
  const [classDateDraft, setClassDateDraft] = useState('');
  const user = useAuthStore((s) => s.user);
  const caps = useCapabilities();
  const isAdmin = user?.systemRole === 'admin';
  const isPastor = caps.has('branch:write');
  const canManage = isAdmin || isPastor;
  const isSelf = user?.id === id;
  const { confirm, dialog: confirmDialog } = useConfirm();

  const [selectedFellowshipId, setSelectedFellowshipId] = useState('');
  const [selectedRoleId, setSelectedRoleId] = useState('');
  const [selectedBranchId, setSelectedBranchId] = useState('');
  const { data: allRoles } = useAllRoles();
  const { data: branchesData } = useWritableBranches();

  // Role assignment is no longer platform-admin only: a Branch System Admin
  // may assign in the branch they administer, which is what `branch:rbac`
  // means. This page showed the controls to nobody else, so a branch admin had
  // to ask head office to make someone an usher.
  const canManageRoles =
    isAdmin || caps.has('branch:rbac', { kind: 'branch', id: member?.homeBranchId ?? '' });

  // The branches this caller may actually assign in. `useWritableBranches` is
  // `branch:write`, which a Branch DATA Admin holds without holding
  // `branch:rbac`, so offering that list unfiltered would put branches in the
  // picker that the server refuses. Platform admins hold everything, so the
  // filter is a no-op for them.
  const assignableBranches = (branchesData ?? []).filter(
    (b) => isAdmin || caps.has('branch:rbac', { kind: 'branch', id: b.id }),
  );

  // A church-scoped role (Safeguarding Head, Membership Admin, Gift Aid
  // Admin) reaches every branch, so there is no branch to ask for. The picker
  // used to be mandatory for every role, which meant granting Gift Aid Admin
  // required naming a branch the grant then ignored: a required question with
  // no right answer, and an answer that silently did nothing.
  //
  // Those three are also head-office only, so a branch administrator is not
  // offered them at all rather than offered them and refused.
  const assignableRoles = (allRoles ?? []).filter((r) => isAdmin || r.scopeKind !== 'church');
  const selectedRole = assignableRoles.find((r) => r.id === selectedRoleId);
  const selectedRoleIsChurchWide = selectedRole?.scopeKind === 'church';
  // The member's ACTIVE branch, not the one they are registered at. Both are
  // the same for most people, and for someone visiting another branch the
  // active one is both where they actually are and the only one the caller
  // can be sure of reaching: `listFellowships` accepts the branches the
  // caller's token reaches, so asking for a visiting member's home branch
  // 403'd this page, including for that member viewing their own profile.
  const memberBranchId = activeBranchIdOrNull(member) ?? undefined;
  const { data: currentFellowshipsData, isLoading: currentFellowshipsLoading } = useFellowships(
    member ? { branchId: memberBranchId, memberId: member.id, limit: 20 } : undefined
  );
  const { data: fellowshipsData } = useFellowships(
    member ? { branchId: memberBranchId, limit: 100 } : undefined
  );
  const addToFellowship = useAddFellowshipMember();
  const currentFellowships = currentFellowshipsData?.data ?? [];
  const alreadyInFellowship = currentFellowships.length > 0;

  // Follow-up history — API 403s unless self OR branch:write on the member's
  // home branch. Compute once we've resolved the member so we can gate on
  // homeBranchId; leave the query disabled otherwise to skip the error.
  const canSeeFollowupHistory =
    isSelf ||
    (!!member?.homeBranchId &&
      caps.has('branch:write', { kind: 'branch', id: member.homeBranchId }));
  const { data: followupHistory, isLoading: followupHistoryLoading } =
    useMemberFollowupHistory(id, canSeeFollowupHistory);

  // Logging is the same gate as reading, minus self: `createBranchFollowup`
  // requires branch:write on the SUBJECT's branch, so a member looking at
  // their own page can read their history and has nothing to record against
  // themselves. Offering the control there would only produce a 403.
  //
  // A fellowship or department lead holds neither gate and so sees no
  // follow-up section on this page at all, which is pre-existing and is what
  // the assignment model changes. Not widened here.
  const canLogFollowup = !isSelf && canSeeFollowupHistory;

  // Health records are a safeguarding surface now, not a branch-admin one: the
  // API gates them on `safeguarding:read` scoped to the SUBJECT's home branch
  // (see the split in members/service.ts). A branch admin still reads the
  // directory record, so `member.redacted` is false for them and the section
  // would have rendered, fetched and 403'd. Gate the render on the same thing
  // the server checks, plus guardianship — a parent holds no grant at all and
  // must still reach their own child's record.
  const { data: myChildren } = useMyChildren();
  const isGuardianOfMember = (myChildren ?? []).some((c) => c.id === id);
  const canSeeSafeguarding =
    isGuardianOfMember ||
    (!!member?.homeBranchId &&
      caps.has('safeguarding:read', { kind: 'branch', id: member.homeBranchId }));

  if (isLoading) {
    return <MemberDetailSkeleton />;
  }

  if (error || !member) {
    const message = error instanceof Error ? error.message : 'Member not found or access denied.';
    return (
      <div role="alert" className="rounded-lg bg-destructive/10 p-4">
        <p className="text-sm text-destructive">{message}</p>
      </div>
    );
  }

  const statusCls =
    member.approvalStatus === 'approved' ? 'bg-emerald-100 text-emerald-700'
    : member.approvalStatus === 'pending' ? 'bg-[#f8b537]/15 text-[#9a6b04] dark:text-[#f8b537]'
    : 'bg-rose-100 text-rose-700';

  // When the member is a minor and the viewer lacks safeguarding access, the API
  // returns the sensitive fields as null. Show a locked notice rather than blanks.
  const hidden = member.isMinor && member.redacted;

  return (
    <div className="space-y-6">
      {confirmDialog}
      {/* Page header */}
      <div className="flex items-start justify-between pb-6">
        <div className="flex-1">
          <Link href="/members" className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground mb-1">
            <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 19l-7-7m0 0l7-7m-7 7h18" />
            </svg>
            Back to Members
          </Link>
          <div className="mt-2 flex items-center gap-4">
            <MemberAvatar
              photoUrl={member.photoUrl}
              firstName={member.firstName}
              lastName={member.lastName}
              size="lg"
            />
            <div className="flex-1">
              <h1 className="text-2xl font-bold tracking-tight">
                {member.firstName} {member.lastName}
              </h1>
              <div className="mt-1 flex items-center gap-2">
                <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium capitalize ${statusCls}`}>
                  {member.approvalStatus}
                </span>
                {member.isMinor && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-[#f8b537]/15 px-2.5 py-0.5 text-xs font-medium text-[#5D3FD3]">
                    <Lock className="h-3 w-3" strokeWidth={2} />
                    Minor, protected
                  </span>
                )}
                {/* systemRole is 'admin' or 'member' — the latter just means
                    "not a platform admin", not a membership signal. Rendering
                    the raw value read as a Membership indicator, so only
                    surface the Admin case as a chip. The confirmed-Member
                    status has its own dedicated card below. */}
                {member.systemRole === 'admin' && (
                  <span className="inline-flex items-center rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                    Admin
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
        <div className="flex gap-2">
          {isSelf && (
            <Link href="/profile">
              <Button size="sm" variant="outline">Edit my profile</Button>
            </Link>
          )}
          {canManage && (
            <>
              {member.approvalStatus === 'pending' && (
                <Button
                  size="sm"
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Approve ${member.firstName} ${member.lastName}?`,
                      description: 'They will be able to sign in once approved.',
                      confirmLabel: 'Approve',
                    });
                    if (!ok) return;
                    approve.mutate(
                      { id, data: { approved: true } },
                      {
                        onSuccess: () => toast.success('Member approved.'),
                        onError: () => toast.error('Failed to approve. Please try again.'),
                      },
                    );
                  }}
                >
                  Approve
                </Button>
              )}
              {/*
                The recovery path for a member who lost the phone holding
                their authenticator AND never saved their backup codes. They
                are locked out permanently otherwise.

                Deliberately not hidden behind "does this member have MFA" -
                that would need a second request per member to answer, and a
                locked-out leader is on the phone asking for help, not waiting
                for a page to decide whether the button applies. The server
                says which of the two happened and the toast repeats it.
              */}
              {member.isActive !== false && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Reset two-step sign-in for ${member.firstName} ${member.lastName}?`,
                      description:
                        'Only do this if you have confirmed who you are speaking to. Their password alone will get into the account until they set it up again, and they will be emailed to say you did this.',
                      confirmLabel: 'Reset it',
                      variant: 'destructive',
                    });
                    if (!ok) return;
                    resetMfa.mutate(member.id, {
                      onSuccess: (result) =>
                        toast.success(
                          result.hadFactor
                            ? 'Two-step sign-in removed. They can sign in with their password now.'
                            : 'This member did not have two-step sign-in set up.',
                        ),
                      onError: (err) =>
                        toast.error(
                          err instanceof Error ? err.message : 'Could not reset two-step sign-in.',
                        ),
                    });
                  }}
                >
                  Reset two-step
                </Button>
              )}
              {member.isActive !== false && (
                <Button
                  size="sm"
                  variant="destructive"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Deactivate ${member.firstName} ${member.lastName}?`,
                      description: 'They will be removed from the active directory. You can reactivate them later.',
                      confirmLabel: 'Deactivate',
                      variant: 'destructive',
                    });
                    if (!ok) return;
                    deactivate.mutate(member.id, {
                      onSuccess: () => router.push('/members'),
                      onError: () => toast.error('Failed to deactivate member. Please try again.'),
                    });
                  }}
                >
                  Deactivate
                </Button>
              )}
              {member.isActive === false && (
                <Button
                  size="sm"
                  className="bg-emerald-600 text-white hover:bg-emerald-700"
                  onClick={async () => {
                    const ok = await confirm({
                      title: `Reactivate ${member.firstName} ${member.lastName}?`,
                      description: 'They will appear back in the active directory.',
                      confirmLabel: 'Reactivate',
                    });
                    if (!ok) return;
                    reactivate.mutate(member.id, {
                      onSuccess: () => toast.success('Member reactivated.'),
                      onError: () => toast.error('Failed to reactivate. Please try again.'),
                    });
                  }}
                >
                  Reactivate
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {/* Profile Info */}
      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <CardHeader>
            <CardTitle>Personal Information</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <InfoRow label="Email" value={member.email} redacted={hidden} />
            <InfoRow label="Phone" value={member.phone} redacted={hidden} />
            <InfoRow label="Gender" value={member.gender} />
            {/* Both arrive as bare `YYYY-MM-DD` and were rendered raw, so a
                date of birth read "2012-03-04". `formatShortDate` parses a bare
                date as LOCAL, not UTC, so a DOB cannot slip a day either way.
                It returns the same em dash InfoRow already uses for an absent
                value, so nothing changes for a member with no date on file. */}
            <InfoRow
              label="Date of Birth"
              value={formatShortDate(member.dateOfBirth)}
              redacted={hidden}
            />
            <InfoRow label="Membership Date" value={formatShortDate(member.membershipDate)} />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Contact & Location</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3 text-sm">
            <InfoRow label="Address" value={member.address} redacted={hidden} />
            <InfoRow label="City" value={member.city} redacted={hidden} />
            <InfoRow label="Postal Code" value={member.postalCode} redacted={hidden} />
            <InfoRow label="Emergency Contact" value={member.emergencyContactName} redacted={hidden} />
            <InfoRow label="Relationship" value={member.emergencyContactRelationship} redacted={hidden} />
            <InfoRow label="Emergency Phone" value={member.emergencyContactPhone} redacted={hidden} />
          </CardContent>
        </Card>
      </div>

      {/* Membership status — the real "confirmed Member" signal */}
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <BadgeCheck
              className={`h-5 w-5 ${member.membershipClassCompleted ? 'text-emerald-600' : 'text-muted-foreground'}`}
              strokeWidth={2}
            />
            Membership Class
          </CardTitle>
          <CardDescription>
            Membership in this church is conferred by completing the 4-week class. This is the
            formal status, separate from joining a fellowship or department.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          {/* The FLAG, not the date. A Member the onboarding backfill recorded
              has the certification and no date, and branching on the date
              would offer to certify them a second time. */}
          {member.membershipClassCompleted ? (
            <div className="flex items-start justify-between gap-4 rounded-lg border border-emerald-200 bg-emerald-50 p-4 dark:border-emerald-900/40 dark:bg-emerald-950/30">
              <div>
                <p className="text-sm font-medium text-emerald-900 dark:text-emerald-100">
                  Confirmed Member
                </p>
                <p className="mt-1 text-sm text-emerald-700 dark:text-emerald-300">
                  {member.membershipClassCompletedAt
                    ? `Completed the class on ${formatDate(member.membershipClassCompletedAt, {
                        year: 'numeric',
                        month: 'long',
                        day: 'numeric',
                      })}`
                    : 'Completed the class. The date was not recorded.'}
                </p>
              </div>
              {canManage && (
                <Button
                  size="sm"
                  variant="outline"
                  disabled={setMembershipClass.isPending}
                  onClick={async () => {
                    const ok = await confirm({
                      title: 'Clear membership certification?',
                      description: `${member.firstName} ${member.lastName} will revert to "not yet a confirmed Member."`,
                      confirmLabel: 'Clear',
                      variant: 'destructive',
                    });
                    if (!ok) return;
                    setMembershipClass.mutate(
                      { id, completed: false, completedAt: null },
                      {
                        onSuccess: () => toast.success('Membership cleared.'),
                        onError: () =>
                          toast.error('Failed to clear membership. Please try again.'),
                      },
                    );
                  }}
                >
                  Clear
                </Button>
              )}
            </div>
          ) : (
            <div className="rounded-lg border border-dashed border-border bg-muted/30 p-4 text-sm text-muted-foreground">
              Not yet a confirmed Member. Once they complete the 4-week class, mark the completion
              date here.
            </div>
          )}

          {canManage && !member.membershipClassCompleted && (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <label className="mb-1 block text-xs font-medium text-muted-foreground">
                  Date completed
                </label>
                <DateSelect value={classDateDraft} onChange={setClassDateDraft} />
                <p className="mt-1 text-xs text-muted-foreground">
                  Leave blank if nobody remembers the date. They are still recorded as a
                  confirmed Member.
                </p>
              </div>
              <Button
                disabled={setMembershipClass.isPending}
                onClick={async () => {
                  const ok = await confirm({
                    title: 'Mark membership class as completed?',
                    description: classDateDraft
                      ? `${member.firstName} ${member.lastName} will be recorded as a confirmed Member as of ${classDateDraft}.`
                      : `${member.firstName} ${member.lastName} will be recorded as a confirmed Member with no completion date.`,
                    confirmLabel: 'Confirm',
                  });
                  if (!ok) return;
                  setMembershipClass.mutate(
                    {
                      id,
                      completed: true,
                      completedAt: classDateDraft
                        ? new Date(`${classDateDraft}T00:00:00.000Z`).toISOString()
                        : null,
                    },
                    {
                      onSuccess: () => {
                        toast.success('Membership certified.');
                        setClassDateDraft('');
                      },
                      onError: () =>
                        toast.error('Failed to mark membership. Please try again.'),
                    },
                  );
                }}
              >
                {setMembershipClass.isPending ? 'Saving…' : 'Mark Membership Class Complete'}
              </Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Safeguarding & Health — minors only, and only for a viewer the API
          will actually serve the record to. */}
      {member.isMinor && canSeeSafeguarding && (
        <SafeguardingSection
          memberId={member.id}
          redacted={member.redacted}
          canEdit={canSeeSafeguarding}
        />
      )}

      {/*
        Guardians — minors only, behind the same read gate, because
        guardianship over an adult is not a modelled concept and the attach
        endpoint refuses it outright: it would let a safeguarding holder give a
        third party standing access to an adult member's health record.

        Managing takes the WRITE half, which a guardian does not hold. So a
        parent reaching their own child's page sees who else holds the record
        and cannot change it, which is the same asymmetry the API enforces:
        self-asserted guardianship over somebody else's record is the thing
        this has to refuse.

        Here rather than only on the safeguarding queue so a guardian can be
        attached to any child, not just one who happens to be in a queue.
      */}
      {member.isMinor && canSeeSafeguarding && (
        <GuardianLinks
          memberId={member.id}
          memberName={member.firstName}
          canManage={caps.has('safeguarding:write', { kind: 'branch', id: member.homeBranchId })}
        />
      )}

      {/* Roles */}
      <Card>
        <CardHeader>
          <CardTitle>Roles</CardTitle>
          <CardDescription>Current role assignments for this member</CardDescription>
        </CardHeader>
        <CardContent>
          {!roles || roles.length === 0 ? (
            <p className="text-sm text-muted-foreground">No roles assigned.</p>
          ) : (
            <div className="space-y-3">
              {roles.map((role) => (
                <div key={role.id} className="flex items-center justify-between rounded-lg bg-muted p-3">
                  <div>
                    <p className="font-medium">{role.roleName}</p>
                    <p className="text-sm text-muted-foreground">
                      {roleScopeLabel(role)} &middot; Since {role.assignedDate}
                    </p>
                  </div>
                  {canManageRoles && (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:text-destructive"
                      onClick={async () => {
                        const ok = await confirm({
                          title: `Remove "${role.roleName}"?`,
                          description:
                            role.scopeKind === 'church'
                              ? `This will revoke the ${role.roleName} role from ${member.firstName} ${member.lastName} across the whole church, not just one branch.`
                              : `This will revoke the ${role.roleName} role from ${member.firstName} ${member.lastName} at ${role.branchName}.`,
                          confirmLabel: 'Remove role',
                          variant: 'destructive',
                        });
                        if (!ok) return;
                        removeRole.mutate(
                          { memberId: id, roleAssignmentId: role.id },
                          {
                            onSuccess: () => toast.success('Role removed.'),
                            onError: () => toast.error('Failed to remove role. Please try again.'),
                          },
                        );
                      }}
                    >
                      Remove
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
          {canManageRoles && (
            <div className="mt-4 border-t pt-4">
              <p className="mb-2 text-sm font-medium">Assign Role</p>
              {assignRole.error && (
                <div className="mb-2 rounded-lg border border-rose-200 bg-rose-50 p-2 text-sm text-rose-700">
                  {assignRole.error instanceof Error ? assignRole.error.message : 'Failed to assign role.'}
                </div>
              )}
              <div className="flex gap-2">
                <CustomSelect
                  value={selectedRoleId}
                  onValueChange={setSelectedRoleId}
                  placeholder="Select role…"
                  options={assignableRoles.map((r) => ({ value: r.id, label: r.roleName }))}
                />
                {selectedRoleIsChurchWide ? (
                  <div className="flex min-w-[180px] items-center rounded-lg border border-dashed border-muted-foreground/40 px-3 py-2 text-sm text-muted-foreground">
                    {CHURCH_SCOPE_LABEL}
                  </div>
                ) : (
                  <CustomSelect
                    value={selectedBranchId}
                    onValueChange={setSelectedBranchId}
                    placeholder="Select branch…"
                    options={assignableBranches.map((b) => ({ value: b.id, label: b.branchName }))}
                  />
                )}
                <button
                  disabled={
                    !selectedRoleId ||
                    (!selectedRoleIsChurchWide && !selectedBranchId) ||
                    assignRole.isPending
                  }
                  onClick={() => {
                    assignRole.mutate(
                      {
                        memberId: id,
                        data: selectedRoleIsChurchWide
                          // No branchId at all, rather than the branch left
                          // over in state. The server files a church row under
                          // the member's home branch; sending whatever branch
                          // was last picked would put the filing handle
                          // somewhere arbitrary.
                          ? { roleId: selectedRoleId }
                          : { roleId: selectedRoleId, branchId: selectedBranchId },
                      },
                      { onSuccess: () => { setSelectedRoleId(''); setSelectedBranchId(''); } }
                    );
                  }}
                  className="inline-flex items-center rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                >
                  {assignRole.isPending ? 'Assigning…' : 'Assign'}
                </button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>
      {(canManage || isSelf) && (
        <Card>
          <CardHeader>
            <CardTitle>Fellowships</CardTitle>
            <CardDescription>
              {alreadyInFellowship
                ? (isSelf ? 'Your fellowship membership' : 'This member\'s fellowship membership')
                : canManage
                  ? 'Assign this member to a fellowship in their branch'
                  : 'You haven\'t joined a fellowship yet'}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            {currentFellowshipsLoading ? (
              <p className="text-sm text-muted-foreground">Loading…</p>
            ) : alreadyInFellowship ? (
              <div className="space-y-2">
                {currentFellowships.map((f) => (
                  <div key={f.id} className="flex items-center justify-between rounded-lg bg-muted p-3">
                    <div>
                      <p className="font-medium">{f.fellowshipName}</p>
                      <p className="text-sm text-muted-foreground">{f.fellowshipType}</p>
                    </div>
                    <a
                      href={`/fellowships/${f.id}`}
                      className="text-sm text-primary hover:underline font-medium"
                    >
                      View Fellowship →
                    </a>
                  </div>
                ))}
              </div>
            ) : canManage ? (
              <>
                {addToFellowship.isSuccess && (
                  <div className="rounded-lg bg-emerald-500/10 p-3 text-sm text-emerald-700 dark:text-emerald-300">
                    Member added to fellowship successfully.
                  </div>
                )}
                {addToFellowship.error && (
                  <div role="alert" className="rounded-lg bg-destructive/10 p-3 text-sm text-destructive">
                    {addToFellowship.error instanceof Error
                      ? addToFellowship.error.message
                      : 'Could not add member to fellowship.'}
                  </div>
                )}
                <div className="flex gap-2">
                  <CustomSelect
                    value={selectedFellowshipId}
                    onValueChange={setSelectedFellowshipId}
                    placeholder="Select a fellowship…"
                    options={(fellowshipsData?.data ?? []).filter((f) => f.isActive).map((f) => ({ value: f.id, label: f.fellowshipName }))}
                  />
                  <Button
                    variant="success"
                    disabled={!selectedFellowshipId || addToFellowship.isPending}
                    onClick={() => {
                      if (!selectedFellowshipId) return;
                      addToFellowship.mutate(
                        { fellowshipId: selectedFellowshipId, data: { memberId: member.id } },
                        { onSuccess: () => setSelectedFellowshipId('') }
                      );
                    }}
                  >
                    {addToFellowship.isPending ? 'Adding…' : 'Assign'}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  To view or remove fellowship memberships, open the fellowship&apos;s Members tab.
                </p>
              </>
            ) : (
              <div className="space-y-3 rounded-lg bg-[#5D3FD3]/5 p-4">
                <p className="text-sm text-muted-foreground">
                  Browse the fellowships at your branch and send a join request to one that fits your schedule.
                </p>
                <Link href="/fellowships">
                  <Button size="sm" variant="outline">Browse fellowships</Button>
                </Link>
              </div>
            )}
          </CardContent>
        </Card>
      )}

      {canSeeFollowupHistory && (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <History className="h-5 w-5 text-[#5D3FD3]" strokeWidth={1.75} />
              Follow-up history
            </CardTitle>
            <CardDescription>
              {isSelf
                ? 'Every follow-up recorded on you, pastoral and group alike.'
                : 'Pastoral, fellowship and department follow-ups, most recent first.'}
            </CardDescription>
          </CardHeader>
          <CardContent>
            {followupHistoryLoading ? (
              <p className="text-sm text-muted-foreground">Loading follow-ups…</p>
            ) : !followupHistory || followupHistory.length === 0 ? (
              <p className="rounded-md bg-muted/40 p-4 text-center text-sm text-muted-foreground">
                {isSelf
                  ? 'No follow-ups recorded on you yet.'
                  : 'No follow-ups recorded for this member yet.'}
              </p>
            ) : (
              <ul className="space-y-3">
                {followupHistory.map((row) => (
                  <FollowupHistoryRow key={row.id} row={row} />
                ))}
              </ul>
            )}
            {canLogFollowup && (
              <div className="mt-4 border-t pt-4">
                <LogFollowup
                  memberId={id}
                  memberName={`${member.firstName} ${member.lastName}`}
                  branchId={memberBranchId}
                />
              </div>
            )}
          </CardContent>
        </Card>
      )}
    </div>
  );
}

// Row in the unified follow-up timeline. Method icon + label, outcome badge,
// scope/date/recorder line, notes preview (2-line clamp), and welfare/
// safeguarding chips when flagged. Mirrors the mobile FollowupHistoryRow.
function FollowupHistoryRow({ row }: { row: MemberFollowupHistoryItem }) {
  const isVisit = row.type === 'visit';
  const Icon = isVisit
    ? Home
    : row.methods?.includes('phone_call')
      ? Phone
      : MessageCircle;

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

  const outcomeTone =
    outcomeLabel === 'Present' || outcomeLabel === 'Interested'
      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
      : outcomeLabel === 'Not present' ||
          outcomeLabel === 'No answer' ||
          outcomeLabel === 'Not interested'
        ? 'bg-[#f8b537]/20 text-[#9a6b04] dark:text-[#f8b537]'
        : 'bg-[#5D3FD3]/15 text-[#5D3FD3]';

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
    <li className="flex gap-3 rounded-md border border-border/60 bg-muted/30 p-3">
      <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center text-muted-foreground">
        <Icon className="h-4 w-4" strokeWidth={1.75} />
      </span>
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="truncate text-sm font-semibold">{methodLabel}</p>
          {outcomeLabel && (
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${outcomeTone}`}
            >
              {outcomeLabel}
            </span>
          )}
        </div>
        <p className="truncate text-xs text-muted-foreground">
          {dateLabel} · {row.scopeName ?? 'Branch'} · by {row.recordedByFirstName}{' '}
          {row.recordedByLastName}
        </p>
        {row.notes && (
          <p className="line-clamp-2 whitespace-pre-wrap text-sm text-foreground/90">
            {row.notes}
          </p>
        )}
        {(row.welfareConcern || row.safeguardingConcern) && (
          <div className="flex flex-wrap gap-1.5 pt-0.5">
            {row.welfareConcern && (
              <Badge variant="secondary" className="bg-[#f8b537]/20 text-[#9a6b04] dark:text-[#f8b537]">
                Welfare
              </Badge>
            )}
            {row.safeguardingConcern && (
              <Badge variant="destructive">Safeguarding</Badge>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

function MemberDetailSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-live="polite">
      <div className="flex items-center gap-4 pb-6">
        <div className="h-16 w-16 animate-pulse rounded-full bg-muted/60" />
        <div className="flex-1 space-y-2">
          <div className="h-6 w-1/3 animate-pulse rounded bg-muted/60" />
          <div className="h-4 w-24 animate-pulse rounded bg-muted/40" />
        </div>
      </div>
      <div className="grid gap-6 md:grid-cols-2">
        {Array.from({ length: 2 }).map((_, i) => (
          <div key={i} className="rounded-lg border border-border bg-card p-6 space-y-3">
            <div className="h-5 w-1/3 animate-pulse rounded bg-muted/60" />
            {Array.from({ length: 4 }).map((__, j) => (
              <div key={j} className="h-4 w-full animate-pulse rounded bg-muted/40" />
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}

function InfoRow({ label, value, redacted }: { label: string; value: string | null | undefined; redacted?: boolean }) {
  return (
    <div className="flex justify-between">
      <span className="text-muted-foreground">{label}</span>
      {redacted ? (
        <span className="inline-flex items-center gap-1 text-muted-foreground">
          <Lock className="h-3.5 w-3.5 text-[#5D3FD3]" strokeWidth={1.5} />
          {'Hidden, safeguarding protected'}
        </span>
      ) : (
        <span>{value ?? '\u2014'}</span>
      )}
    </div>
  );
}
