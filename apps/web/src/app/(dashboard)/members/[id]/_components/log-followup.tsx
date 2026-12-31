'use client';

import { useMemo, useState } from 'react';
import { toast } from 'sonner';
import { Button, CustomSelect } from '@kairos/ui';
import { MessageSquarePlus } from 'lucide-react';
import type { CreateFellowshipFollowupRequest } from '@kairos/types';
import { FollowupForm } from '@/components/followup-form';
import { useCreateBranchFollowup } from '@/hooks/use-followups';
import { useCreateFellowshipFollowup, useFellowships } from '@/hooks/use-fellowships';
import { useCreateDepartmentFollowup, useDepartments } from '@/hooks/use-departments';

/**
 * The context a follow-up is recorded under. `branch` is pastoral contact
 * made outside any group, and is the only context available for somebody in no
 * fellowship and no department.
 */
const PASTORAL = 'branch';

interface LogFollowupProps {
  memberId: string;
  /** For the confirmation, so the toast names who it was recorded against. */
  memberName: string;
  /**
   * The member's ACTIVE branch, which is the one their groups are listed
   * under. Not the branch they are registered at: see `activeBranchIdOrNull`.
   */
  branchId: string | undefined;
}

/**
 * Log a follow-up on this member, in whichever context the contact happened.
 *
 * Two decisions shape this, both the user's (09/12/2026):
 *
 * 1. **The control lives on the member's page**, not only inside a queue, so
 *    you can record contact with anybody rather than only with somebody who
 *    has surfaced in a list. Before this nothing in either app could call
 *    `POST /api/followups` at all, so the three queues named people needing
 *    contact and nothing could record that the contact happened.
 *
 * 2. **The logger declares the context every time.** It is not inferred from
 *    the groups the member happens to be in, because a pastor ringing somebody
 *    who is also in a K-Group has made pastoral contact, not fellowship
 *    contact, and the two records are visible to different people. Inferring
 *    it would file the call where the pastor did not mean it to go.
 *
 * The form itself is shared with the fellowship and department tabs, and knows
 * none of this: it hands back a member id and a payload, and the context
 * choice here decides which route that payload goes to.
 */
export function LogFollowup({ memberId, memberName, branchId }: LogFollowupProps) {
  const [open, setOpen] = useState(false);
  const [context, setContext] = useState<string>(PASTORAL);

  // The groups this member is in, which is what the context picker offers.
  // Same query key the page already uses for the fellowships list, so this is
  // a cache hit rather than a second request.
  const { data: fellowshipsData } = useFellowships({ branchId, memberId, limit: 20 });
  const { data: departmentsData } = useDepartments({ branchId, memberId, limit: 20 });

  const createBranch = useCreateBranchFollowup();
  const createFellowship = useCreateFellowshipFollowup();
  const createDepartment = useCreateDepartmentFollowup();

  const isPending =
    createBranch.isPending || createFellowship.isPending || createDepartment.isPending;

  /**
   * Pastoral always first and always present. The groups follow, prefixed so
   * a fellowship and a department sharing a name stay distinguishable, which
   * happens more than you would think: "Media" is often both.
   */
  const contextOptions = useMemo(
    () => [
      { value: PASTORAL, label: 'Pastoral (no group)' },
      ...(fellowshipsData?.data ?? []).map((f) => ({
        value: `fellowship:${f.id}`,
        label: `Fellowship: ${f.fellowshipName}`,
      })),
      ...(departmentsData?.data ?? []).map((d) => ({
        value: `department:${d.id}`,
        label: `Department: ${d.departmentName}`,
      })),
    ],
    [fellowshipsData, departmentsData],
  );

  function handleSubmit(_submittedMemberId: string, data: CreateFellowshipFollowupRequest) {
    const done = () => {
      toast.success(`Follow-up recorded for ${memberName}`);
      setOpen(false);
      setContext(PASTORAL);
    };
    const failed = (error: unknown) =>
      toast.error(error instanceof Error ? error.message : 'Could not record the follow-up');

    if (context === PASTORAL) {
      createBranch.mutate({ ...data, memberId }, { onSuccess: done, onError: failed });
      return;
    }

    const [kind, id] = context.split(':');
    if (kind === 'fellowship') {
      createFellowship.mutate(
        { fellowshipId: id!, memberId, data },
        { onSuccess: done, onError: failed },
      );
      return;
    }
    createDepartment.mutate(
      { branchDeptId: id!, memberId, data },
      { onSuccess: done, onError: failed },
    );
  }

  if (!open) {
    return (
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="log-followup-open">
        <MessageSquarePlus className="mr-2 h-4 w-4" strokeWidth={1.75} />
        Log a follow-up
      </Button>
    );
  }

  return (
    <FollowupForm
      idPrefix="member"
      submitLabel={`Log a follow-up for ${memberName}`}
      // The subject is the page, so there is nothing to pick. `members` is the
      // companion list, and on this screen the only person we can name is the
      // subject, who cannot accompany themselves.
      members={[]}
      memberOptions={[]}
      fixedMember={{ memberId }}
      contextField={
        <CustomSelect
          id="member-fu-context"
          value={context}
          onValueChange={setContext}
          options={contextOptions}
          placeholder="Pick a context"
        />
      }
      isPending={isPending}
      onCancel={() => {
        setOpen(false);
        setContext(PASTORAL);
      }}
      onSubmit={handleSubmit}
    />
  );
}
