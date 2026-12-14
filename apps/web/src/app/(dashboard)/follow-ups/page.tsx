'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import type { FollowupQueueRow, MeFollowupItem } from '@kairos/types';
import { useCapabilities } from '@/hooks/use-capabilities';
import { useFirstTimerQueue, useNoGroupQueue, useDueFollowups } from '@/hooks/use-followups';
import { useMyAssignedPeople } from '@/hooks/use-followup-assignments';
import { FollowupAssignmentsPanel } from '@/components/followup-assignments';
import { MemberAvatar } from '@/components/member-avatar';
import { formatShortDate } from '@kairos/core';
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@kairos/ui';
import {
  DateFilterCalendar,
  useDateFilter,
  localDay,
} from '@/components/date-filter-calendar';

/**
 * The follow-up surface for people who belong to no group.
 *
 * Two queues rather than one list, because they are different motions: a
 * first-timer is a welcome on a clock of hours to days, a member in no
 * fellowship or department is drifting on a clock of weeks. Same record
 * behind both — a branch-context follow-up — but mixing them would bury the
 * urgent one.
 *
 * Fellowship and department follow-ups are not here; they live on their own
 * group pages, where the context is implicit in the page you are on.
 */
const CONTEXT_LABEL: Record<string, string> = {
  branch: 'Pastoral',
  fellowship: 'Fellowship',
  department: 'Department',
};

type Queue = 'mine' | 'first-timers' | 'no-group' | 'due' | 'assignments';

/**
 * `mine` needs no capability and the other four need `branch:write`.
 *
 * That split is the assignment model arriving on this page. Until now the
 * whole page was branch-level work and a member with no grant was redirected
 * away; now an ordinary member can be handed people to follow up, and their
 * own list has to live somewhere. It lives here, first, because this is the
 * page called Follow-ups.
 */
const PERSONAL_QUEUE: Queue = 'mine';

const QUEUES: Array<{ value: Queue; label: string; personal?: boolean }> = [
  { value: 'mine', label: 'My people', personal: true },
  { value: 'first-timers', label: 'First-timers' },
  { value: 'no-group', label: 'No group' },
  { value: 'due', label: 'Due' },
  { value: 'assignments', label: 'Assignments' },
];

export default function FollowUpsPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const caps = useCapabilities();
  // Mirrors the server gate: these queues are branch-level work.
  const canSeeQueues = caps.has('branch:write');

  const requested = searchParams.get('queue');
  const initial: Queue = QUEUES.some((q) => q.value === requested)
    ? (requested as Queue)
    : canSeeQueues
      ? 'first-timers'
      : PERSONAL_QUEUE;
  const [queue, setQueue] = useState<Queue>(initial);

  // A member with no branch grant is no longer redirected away: they may have
  // been assigned people, and "My people" is theirs. What they must not land
  // on is a branch queue the server will refuse.
  useEffect(() => {
    if (!canSeeQueues && queue !== PERSONAL_QUEUE) setQueue(PERSONAL_QUEUE);
  }, [canSeeQueues, queue]);

  const mine = useMyAssignedPeople();
  const firstTimers = useFirstTimerQueue(undefined, canSeeQueues);
  const noGroup = useNoGroupQueue(undefined, canSeeQueues);
  const due = useDueFollowups(undefined, canSeeQueues);

  /**
   * One filter over all three queues, not one calendar each.
   *
   * Each queue dates its rows differently — a first-timer by when they
   * appeared, a due follow-up by when the next contact is owed — so the
   * calendar reads whichever queue is open and dots the days in THAT queue.
   * Switching tab re-dots the same control rather than swapping it for
   * another, which is what makes it a filter rather than a fourth view.
   */
  const firstTimersFilter = useDateFilter(firstTimers.data ?? [], (r) => localDay(r.since));
  const noGroupFilter = useDateFilter(noGroup.data ?? [], (r) => localDay(r.since));
  const dueFilter = useDateFilter(due.data ?? [], (r) => localDay(r.nextFollowUpDate));

  const active =
    queue === 'first-timers'
      ? { state: firstTimersFilter, noun: 'first-timers' }
      : queue === 'no-group'
        ? { state: noGroupFilter, noun: 'people' }
        : { state: dueFilter, noun: 'follow-ups' };


  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Follow-ups</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          People who need contact and belong to no fellowship or department. Group
          follow-ups live on each fellowship and department page.
        </p>
      </div>

      {/*
        The calendar filters the three dated queues. "My people" is a list of
        people rather than of dated events and "Assignments" is a roster, so
        neither has days to dot.
      */}
      {queue !== 'mine' && queue !== 'assignments' && (
        <DateFilterCalendar
          key={queue}
          state={active.state as never}
          label="Filter follow-ups by date"
          noun={active.noun}
        />
      )}

      <Tabs
        value={queue}
        onValueChange={(v) => {
          setQueue(v as Queue);
          router.replace(`/follow-ups?queue=${v}`);
        }}
      >
        <TabsList aria-label="Follow-up queues">
          {QUEUES.filter((q) => q.personal || canSeeQueues).map((q) => (
            <TabsTrigger key={q.value} value={q.value}>
              {q.label}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="mine">
          <MyPeople
            rows={mine.data ?? []}
            isLoading={mine.isLoading}
          />
        </TabsContent>

        <TabsContent value="first-timers">
          <QueueList
            rows={firstTimersFilter.filtered}
            isLoading={firstTimers.isLoading}
            emptyText="No first-timers waiting on a first visit."
            showInviter
          />
        </TabsContent>

        <TabsContent value="no-group">
          <QueueList
            rows={noGroupFilter.filtered}
            isLoading={noGroup.isLoading}
            emptyText="Everyone in this branch belongs to a fellowship or department."
          />
        </TabsContent>

        <TabsContent value="due">
          {due.isLoading ? (
            <Skeleton />
          ) : dueFilter.filtered.length === 0 ? (
            <Empty text="Nothing due." />
          ) : (
            <div className="rounded-lg border border-primary/20 bg-card shadow-ambient">
              <div className="divide-y divide-border">
                {dueFilter.filtered.map((row) => (
                  <Link
                    key={row.id}
                    href={`/members/${row.memberId}`}
                    className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.04]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-medium text-foreground">
                        {row.firstName} {row.lastName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {/* `contextKind` is the raw column value, so a
                            branch-context row said "branch". Pastoral is the
                            word the rest of the product uses. The date was a
                            raw ISO string, the one format nobody in the UK
                            reads. */}
                        {CONTEXT_LABEL[row.contextKind] ?? row.contextKind}
                        {row.nextFollowUpDate
                          ? ` · due ${formatShortDate(row.nextFollowUpDate)}`
                          : null}
                      </p>
                    </div>
                    <span aria-hidden className="text-muted-foreground">
                      &rarr;
                    </span>
                  </Link>
                ))}
              </div>
            </div>
          )}
        </TabsContent>
        <TabsContent value="assignments">
          {/*
            The branch queue: people in no fellowship and no department, which
            is exactly who the Follow-Up Team exists for. Assigning is gated on
            the Follow-Up Team's own lead and the branch Main Pastor, so a
            branch admin who can see this tab will be refused the write. That
            is the ruling, not an oversight: handing one member's contact
            details to another is a pastoral act, not an administrative one.
          */}
          <FollowupAssignmentsPanel
            context={{ kind: 'branch' }}
            rosterNoun="people outside a fellowship or department"
            enabled={queue === 'assignments'}
          />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/**
 * The people assigned to the caller.
 *
 * Produced by the ASSIGNMENT rather than by a follow-up row, so somebody
 * nobody has rung yet still appears. That is the whole point: the queue exists
 * so people do not go missing.
 *
 * It shows the telephone number, because an active assignment widens the
 * directory for that one person. Everybody else in the branch still shows
 * name, photo and branch.
 */
function MyPeople({
  rows,
  isLoading,
}: {
  rows: Array<Extract<MeFollowupItem, { kind: 'assigned_member' }>>;
  isLoading: boolean;
}) {
  if (isLoading) return <Skeleton />;
  if (rows.length === 0) {
    return (
      <Empty text="Nobody is assigned to you. Your fellowship or department lead, or the branch pastor, can hand people to you." />
    );
  }

  return (
    <div className="rounded-lg border border-primary/20 bg-card shadow-ambient">
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.id} className="flex items-start gap-3 px-4 py-3">
            <MemberAvatar
              photoUrl={row.photoUrl}
              firstName={row.subjectName.split(' ')[0] ?? ''}
              lastName={row.subjectName.split(' ').slice(1).join(' ')}
            />
            <div className="min-w-0 flex-1">
              <Link
                href={`/members/${row.memberId}`}
                className="truncate text-sm font-medium text-foreground hover:underline"
              >
                {row.subjectName}
              </Link>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  row.phone ?? row.email,
                  row.contextName ?? (row.contextKind === 'branch' ? 'Pastoral' : null),
                  row.lastContactedAt
                    ? `last contacted ${formatShortDate(row.lastContactedAt)}`
                    : 'never contacted',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <Link
              href={`/members/${row.memberId}`}
              className="shrink-0 text-xs font-medium text-[#5D3FD3] hover:underline"
            >
              Log a follow-up
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

function QueueList({
  rows,
  isLoading,
  emptyText,
  showInviter,
}: {
  rows: FollowupQueueRow[];
  isLoading: boolean;
  emptyText: string;
  showInviter?: boolean;
}) {
  if (isLoading) return <Skeleton />;
  if (rows.length === 0) return <Empty text={emptyText} />;

  return (
    <div className="rounded-lg border border-primary/20 bg-card shadow-ambient">
      <div className="divide-y divide-border">
        {rows.map((row) => (
          <Link
            key={row.memberId}
            href={`/members/${row.memberId}`}
            className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-foreground/[0.04]"
          >
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-foreground">
                {row.firstName} {row.lastName}
              </p>
              <p className="truncate text-xs text-muted-foreground">
                {[
                  row.phone ?? row.email,
                  showInviter && row.invitedByName ? `invited by ${row.invitedByName}` : null,
                  row.branchName,
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
            <span aria-hidden className="text-muted-foreground">
              &rarr;
            </span>
          </Link>
        ))}
      </div>
    </div>
  );
}

function Skeleton() {
  return (
    <div className="space-y-2" aria-busy="true">
      {[0, 1, 2].map((i) => (
        <div
          key={i}
          className="h-16 animate-pulse rounded-lg border border-primary/20 bg-muted"
        />
      ))}
    </div>
  );
}

function Empty({ text }: { text: string }) {
  return (
    <div className="rounded-lg border border-primary/20 bg-card p-6 text-center shadow-ambient">
      <p className="text-sm text-muted-foreground">{text}</p>
    </div>
  );
}
