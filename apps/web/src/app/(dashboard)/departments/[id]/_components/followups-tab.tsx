'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
  CustomSelect,
  Label,
  Badge,
  StatusText,
} from '@kairos/ui';
import { MemberAvatar } from '@/components/member-avatar';
import { FollowupAssignmentsPanel } from '@/components/followup-assignments';
import { formatDate, formatShortDateTime } from '@kairos/core';
import {
  useDepartmentFollowups,
  useOverdueFollowups,
  useCreateDepartmentFollowup,
  useUpdateDepartmentFollowup,
} from '@/hooks/use-departments';
import { isAwaitingAction } from '@kairos/types';
import type {
  DepartmentFollowupWithDetails,
  DepartmentMemberWithDetails,
} from '@kairos/types';
import { useConfirm } from '@/components/confirm-dialog';
// The same form the fellowship tab and the member's page use. See its props.
import { FollowupForm } from '@/components/followup-form';


interface FollowupsTabProps {
  branchDeptId: string;
  members: DepartmentMemberWithDetails[];
  canManage: boolean;
}

export function FollowupsTab({ branchDeptId, members, canManage }: FollowupsTabProps) {
  const [overdueBucket, setOverdueBucket] = useState<'never' | '7' | '14' | null>(null);
  const [showAssignments, setShowAssignments] = useState(false);
  const [memberFilter, setMemberFilter] = useState<string>('');
  const [showForm, setShowForm] = useState(false);
  // The row being corrected. Correction is the only way a mistake is fixed:
  // follow-ups cannot be deleted (12/12/2026) and the Delete control that
  // used to sit on each row went with that decision.
  const [editing, setEditing] = useState<DepartmentFollowupWithDetails | null>(null);

  const { data: followups, isLoading } = useDepartmentFollowups(
    branchDeptId,
    memberFilter ? { memberId: memberFilter } : undefined,
  );
  // Fetch with threshold of 1 day so we get everyone overdue; bucket client-side.
  const { data: overdue } = useOverdueFollowups(branchDeptId, 1);
  const createFollowup = useCreateDepartmentFollowup();
  const updateFollowup = useUpdateDepartmentFollowup();
  const { dialog: confirmDialog } = useConfirm();

  const memberOptions = useMemo(
    () =>
      members.map((m) => ({
        value: m.memberId,
        label: `${m.memberFirstName} ${m.memberLastName}`,
      })),
    [members],
  );

  const buckets = useMemo(() => {
    const list = overdue ?? [];
    return {
      never: list.filter((r) => r.daysSinceFollowup === null),
      d7: list.filter(
        (r) => r.daysSinceFollowup !== null && r.daysSinceFollowup >= 7,
      ),
      d14: list.filter(
        (r) => r.daysSinceFollowup !== null && r.daysSinceFollowup >= 14,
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

  return (
    <div className="space-y-6">
      {confirmDialog}
      {/* Overdue panel */}
      {canManage && (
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
                onClick={() =>
                  setOverdueBucket((b) => (b === 'never' ? null : 'never'))
                }
              />
              <BucketFilter
                label="7+ days"
                count={buckets.d7.length}
                active={overdueBucket === '7'}
                onClick={() => setOverdueBucket((b) => (b === '7' ? null : '7'))}
              />
              <BucketFilter
                label="14+ days"
                count={buckets.d14.length}
                active={overdueBucket === '14'}
                onClick={() => setOverdueBucket((b) => (b === '14' ? null : '14'))}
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
                      <div className="flex items-center gap-3 min-w-0">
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
      )}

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
              context={{ kind: 'department', departmentId: branchDeptId }}
              rosterNoun="members in this department"
              enabled={showAssignments}
            />
          </CardContent>
        )}
      </Card>

      {/* Filter + log button */}
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex items-end gap-2">
          <div className="space-y-1">
            <Label htmlFor="memberFilter" className="text-xs text-muted-foreground">
              Filter by member
            </Label>
            <CustomSelect
              id="memberFilter"
              size="sm"
              value={memberFilter}
              onValueChange={(v) => setMemberFilter(v)}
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
        {canManage && (
          <Button size="sm" onClick={() => setShowForm((v) => !v)}>
            {showForm ? 'Cancel' : '+ Log Followup'}
          </Button>
        )}
      </div>

      {/* Correction form. Follow-ups cannot be deleted (12/12/2026), so this
          is the only way a mistake on one is fixed. */}
      {editing && canManage && (
        <FollowupForm
          idPrefix="dept"
          key={editing.id}
          members={members}
          memberOptions={memberOptions}
          initial={editing}
          isPending={updateFollowup.isPending}
          onCancel={() => setEditing(null)}
          onSubmit={(_memberId, data) =>
            updateFollowup.mutate(
              { branchDeptId, followupId: editing.id, data },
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

      {/* Log form */}
      {showForm && canManage && (
        <FollowupForm
          idPrefix="dept"
          members={members}
          memberOptions={memberOptions}
          defaultMemberId={memberFilter}
          isPending={createFollowup.isPending}
          onSubmit={(memberId, data) =>
            createFollowup.mutate(
              { branchDeptId, memberId, data },
              {
                onSuccess: () => {
                  toast.success('Followup logged.');
                  setShowForm(false);
                },
                onError: (err) => {
                  toast.error(
                    err instanceof Error ? err.message : 'Failed to log followup.',
                  );
                },
              },
            )
          }
        />
      )}

      {/* List */}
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
            {canManage && (
              <p className="text-xs text-muted-foreground">
                Click <span className="font-medium">Log Followup</span> to record one.
              </p>
            )}
          </CardContent>
        </Card>
      ) : (
        <div className="space-y-3">
          {followups.map((f) => (
            <Card key={f.id}>
              <CardContent className="space-y-3 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <MemberAvatar
                      firstName={f.memberFirstName}
                      lastName={f.memberLastName}
                      size="sm"
                    />
                    <div>
                      <p className="text-sm font-medium">
                        {f.memberFirstName} {f.memberLastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        By {f.recordedByFirstName} {f.recordedByLastName} &middot;{' '}
                        {formatShortDateTime(f.contactedAt)}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-shrink-0 items-center gap-2">
                    <Badge variant="outline">{f.contactMethod}</Badge>
                    <StatusText
                      label={f.contactStatus}
                      awaiting={isAwaitingAction('contactOutcome', f.contactStatus)}
                      className="text-[11px]"
                    />
                  </div>
                </div>
                {f.notes && (
                  <p className="whitespace-pre-wrap text-sm text-muted-foreground">
                    {f.notes}
                  </p>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                  <div className="flex flex-wrap gap-3">
                    {f.durationMinutes !== null && f.durationMinutes !== undefined && (
                      <span>{f.durationMinutes} min</span>
                    )}
                    {f.nextFollowUpDate && (
                      <span>
                        Next:{' '}
                        {formatDate(f.nextFollowUpDate, {
                          year: 'numeric',
                          month: 'short',
                          day: 'numeric',
                        })}
                      </span>
                    )}
                    {f.assignedToFirstName && (
                      <span>
                        Assigned to {f.assignedToFirstName} {f.assignedToLastName}
                      </span>
                    )}
                  </div>
                  {canManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditing(f);
                        setShowForm(false);
                      }}
                      className="text-xs text-[#5D3FD3] hover:underline"
                    >
                      Correct
                    </button>
                  )}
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
          (active
            ? 'bg-[#f8b537]/30 text-[#f8b537]'
            : 'bg-white/10 text-muted-foreground')
        }
      >
        {count}
      </span>
    </button>
  );
}
