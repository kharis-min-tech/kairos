'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  CustomSelect,
  Label,
  StatusText,
} from '@kairos/ui';
import { MemberAvatar } from '@/components/member-avatar';
import { FollowupAssignmentsPanel } from '@/components/followup-assignments';
import { formatDate, formatShortDateTime } from '@kairos/core';
import {
  useCreateFellowshipFollowup,
  useUpdateFellowshipFollowup,
  useFellowshipFollowups,
  useOverdueFellowshipFollowups,
} from '@/hooks/use-fellowships';
import { isAwaitingAction } from '@kairos/types';
import type {
  FellowshipFollowupWithDetails,
  FellowshipMemberWithDetails,
} from '@kairos/types';
import { useConfirm } from '@/components/confirm-dialog';
// One form, three callers. See the note on its props: the fellowship tab, the
// department tab and the member's page all used to carry their own ~470-line
// copy, identical but for a DOM id prefix.
import { FollowupForm } from '@/components/followup-form';

interface FellowshipFollowupsTabProps {
  fellowshipId: string;
  members: FellowshipMemberWithDetails[];
  canManage: boolean;
}

export function FellowshipFollowupsTab({
  fellowshipId,
  members,
  canManage,
}: FellowshipFollowupsTabProps) {
  const [overdueBucket, setOverdueBucket] = useState<'never' | '7' | '14' | null>(null);
  const [showAssignments, setShowAssignments] = useState(false);
  const [memberFilter, setMemberFilter] = useState('');
  const [showForm, setShowForm] = useState(false);
  // The row being corrected. Correction is the only way a mistake is fixed:
  // follow-ups cannot be deleted (12/12/2026) and the Delete control that
  // used to sit on each row went with that decision.
  const [editing, setEditing] = useState<FellowshipFollowupWithDetails | null>(null);

  const { data: followups, isLoading } = useFellowshipFollowups(
    fellowshipId,
    memberFilter ? { memberId: memberFilter } : undefined,
  );
  const { data: overdue } = useOverdueFellowshipFollowups(fellowshipId, 1);
  const createFollowup = useCreateFellowshipFollowup();
  const updateFollowup = useUpdateFellowshipFollowup();
  const { dialog: confirmDialog } = useConfirm();

  const memberOptions = useMemo(
    () =>
      members.map((member) => ({
        value: member.memberId,
        label: `${member.memberFirstName} ${member.memberLastName}`,
      })),
    [members],
  );

  const buckets = useMemo(() => {
    const list = overdue ?? [];
    return {
      never: list.filter((row) => row.daysSinceFollowup === null),
      d7: list.filter(
        (row) => row.daysSinceFollowup !== null && row.daysSinceFollowup >= 7,
      ),
      d14: list.filter(
        (row) => row.daysSinceFollowup !== null && row.daysSinceFollowup >= 14,
      ),
    };
  }, [overdue]);

  const visibleOverdue =
    overdueBucket === 'never'
      ? buckets.never
      : overdueBucket === '7'
        ? buckets.d7
        : overdueBucket === '14'
          ? buckets.d14
          : [];

  if (!canManage) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center py-12 text-center">
          <p className="font-medium">Followups are restricted</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Only fellowship leaders, pastors, and admins can view or log fellowship followups.
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {confirmDialog}
      <Card className="border-[#f8b537]/40 bg-[#f8b537]/5">
        <CardHeader className="space-y-3 pb-3">
          <div>
            <CardTitle className="text-base">Overdue Followups</CardTitle>
            <CardDescription>
              Filter members by how long since their last contact.
            </CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <BucketFilter
              label="Never contacted"
              count={buckets.never.length}
              active={overdueBucket === 'never'}
              onClick={() => setOverdueBucket((bucket) => (bucket === 'never' ? null : 'never'))}
            />
            <BucketFilter
              label="7+ days"
              count={buckets.d7.length}
              active={overdueBucket === '7'}
              onClick={() => setOverdueBucket((bucket) => (bucket === '7' ? null : '7'))}
            />
            <BucketFilter
              label="14+ days"
              count={buckets.d14.length}
              active={overdueBucket === '14'}
              onClick={() => setOverdueBucket((bucket) => (bucket === '14' ? null : '14'))}
            />
          </div>
        </CardHeader>
        {overdueBucket && (
          <CardContent className="pt-0">
            {visibleOverdue.length === 0 ? (
              <p className="py-3 text-center text-sm text-muted-foreground">
                No members in this bucket.
              </p>
            ) : (
              <div className="max-h-64 space-y-1 overflow-y-auto rounded-md border border-white/10 bg-white/5 p-1.5 backdrop-blur-md">
                {visibleOverdue.map((row) => (
                  <button
                    key={row.memberId}
                    type="button"
                    onClick={() => setMemberFilter(row.memberId)}
                    className="flex w-full items-center justify-between gap-3 rounded-sm px-2.5 py-2 text-left text-sm transition-colors hover:bg-[#f8b537]/10"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <MemberAvatar
                        firstName={row.firstName}
                        lastName={row.lastName}
                        size="sm"
                      />
                      <span className="truncate font-medium">
                        {row.firstName} {row.lastName}
                      </span>
                    </div>
                    <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                      {row.daysSinceFollowup === null
                        ? 'Never contacted'
                        : `${row.daysSinceFollowup} days ago`}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </CardContent>
        )}
      </Card>

      {/*
        Who is following up whom. Collapsed by default: a lead opens this when
        they are dividing the list up, not every time they log a call.

        Assigning is what GRANTS the right to follow somebody up, which is why
        it sits in its own card with its own explanation rather than as a
        dropdown on the log form. The server refuses anyone but the lead, the
        deputy and the branch Main Pastor, so a Branch Data Admin who reaches
        this tab sees the panel and gets a refusal, which is the honest
        outcome: the capability they hold is not the authority this needs.
      */}
      <Card>
        <CardHeader className="pb-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Who is following up whom</CardTitle>
              <CardDescription>
                Share the list out so no one person carries everybody.
              </CardDescription>
            </div>
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowAssignments((v) => !v)}
              aria-expanded={showAssignments}
            >
              {showAssignments ? 'Hide' : 'Manage'}
            </Button>
          </div>
        </CardHeader>
        {showAssignments && (
          <CardContent className="pt-0">
            <FollowupAssignmentsPanel
              context={{ kind: 'fellowship', fellowshipId }}
              rosterNoun="members in this fellowship"
              enabled={showAssignments}
            />
          </CardContent>
        )}
      </Card>

      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="fellowshipMemberFilter" className="text-xs text-muted-foreground">
              Filter by member
            </Label>
            <CustomSelect
              id="fellowshipMemberFilter"
              size="sm"
              value={memberFilter}
              onValueChange={(value) => setMemberFilter(value)}
              placeholder="All members"
              options={memberOptions}
            />
          </div>
          {memberFilter && (
            <Button variant="outline" size="sm" onClick={() => setMemberFilter('')}>
              Clear
            </Button>
          )}
        </div>
        <Button size="sm" onClick={() => setShowForm((value) => !value)}>
          {showForm ? 'Cancel' : '+ Log Followup'}
        </Button>
      </div>

      {editing && (
        <FollowupForm
          idPrefix="fellowship"
          key={editing.id}
          members={members}
          memberOptions={memberOptions}
          initial={editing}
          isPending={updateFollowup.isPending}
          onCancel={() => setEditing(null)}
          onSubmit={(_memberId, data) =>
            updateFollowup.mutate(
              { fellowshipId, followupId: editing.id, data },
              {
                onSuccess: () => {
                  toast.success('Follow-up corrected.');
                  setEditing(null);
                },
                onError: (error) => {
                  toast.error(error instanceof Error ? error.message : 'Failed to save.');
                },
              },
            )
          }
        />
      )}

      {showForm && (
        <FollowupForm
          idPrefix="fellowship"
          members={members}
          memberOptions={memberOptions}
          defaultMemberId={memberFilter}
          isPending={createFollowup.isPending}
          onSubmit={(memberId, data) =>
            createFollowup.mutate(
              { fellowshipId, memberId, data },
              {
                onSuccess: () => {
                  toast.success('Followup logged.');
                  setShowForm(false);
                },
                onError: (error) => {
                  toast.error(error instanceof Error ? error.message : 'Failed to log followup.');
                },
              },
            )
          }
        />
      )}

      {isLoading ? (
        <Card>
          <CardContent className="flex items-center justify-center py-10">
            <p className="text-sm text-muted-foreground">Loading followups...</p>
          </CardContent>
        </Card>
      ) : !followups || followups.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center justify-center gap-2 py-10">
            <p className="text-sm text-muted-foreground">No followups logged yet.</p>
            <p className="text-xs text-muted-foreground">
              Click <span className="font-medium">Log Followup</span> to record one.
            </p>
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {followups.map((followup) => (
            <Card key={followup.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <MemberAvatar
                      firstName={followup.memberFirstName}
                      lastName={followup.memberLastName}
                      size="sm"
                    />
                    <div>
                      <p className="text-sm font-medium">
                        {followup.memberFirstName} {followup.memberLastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        By {followup.recordedByFirstName} {followup.recordedByLastName} &middot;{' '}
                        {formatShortDateTime(followup.contactedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <Badge variant="outline">{followup.contactMethod}</Badge>
                    <StatusText
                      label={followup.contactStatus}
                      awaiting={isAwaitingAction('contactOutcome', followup.contactStatus)}
                      className="text-[11px]"
                    />
                  </div>
                </div>
                {followup.notes && (
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                    {followup.notes}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap gap-3">
                    {followup.durationMinutes !== null && followup.durationMinutes !== undefined && (
                      <span>{followup.durationMinutes} min</span>
                    )}
                    {followup.nextFollowUpDate && (
                      <span>
                        Next:{' '}
                        {formatDate(followup.nextFollowUpDate, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    )}
                    {followup.assignedToFirstName && (
                      <span>
                        Assigned to {followup.assignedToFirstName} {followup.assignedToLastName}
                      </span>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setEditing(followup);
                      setShowForm(false);
                    }}
                    className="text-xs text-[#5D3FD3] hover:underline"
                  >
                    Correct
                  </button>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}

function BucketFilter({
  label,
  count,
  active,
  onClick,
}: {
  label: string;
  count: number;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'inline-flex h-9 items-center gap-2 rounded-md border px-3.5 text-xs font-medium shadow-sm backdrop-blur-md transition-colors ' +
        (active
          ? 'border-[#f8b537]/70 bg-[#f8b537]/15 text-foreground'
          : 'border-white/10 bg-white/5 text-foreground hover:border-[#f8b537]/40 hover:bg-[#f8b537]/10')
      }
    >
      <span>{label}</span>
      <span
        className={
          'rounded-sm px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ' +
          (active ? 'bg-[#f8b537]/30 text-[#f8b537]' : 'bg-white/10 text-muted-foreground')
        }
      >
        {count}
      </span>
    </button>
  );
}

