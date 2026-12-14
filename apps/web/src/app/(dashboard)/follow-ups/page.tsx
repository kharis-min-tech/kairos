'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import type { FollowupQueueRow } from '@kairos/types';
import { useCapabilities } from '@/hooks/use-capabilities';
import { useFirstTimerQueue, useNoGroupQueue, useDueFollowups } from '@/hooks/use-followups';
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

type Queue = 'first-timers' | 'no-group' | 'due';

const QUEUES: Array<{ value: Queue; label: string }> = [
  { value: 'first-timers', label: 'First-timers' },
  { value: 'no-group', label: 'No group' },
  { value: 'due', label: 'Due' },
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
    : 'first-timers';
  const [queue, setQueue] = useState<Queue>(initial);

  useEffect(() => {
    if (!canSeeQueues) router.replace('/dashboard');
  }, [canSeeQueues, router]);

  const firstTimers = useFirstTimerQueue();
  const noGroup = useNoGroupQueue();
  const due = useDueFollowups();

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

  if (!canSeeQueues) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Follow-ups</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          People who need contact and belong to no fellowship or department. Group
          follow-ups live on each fellowship and department page.
        </p>
      </div>

      <DateFilterCalendar
        key={queue}
        state={active.state as never}
        label="Filter follow-ups by date"
        noun={active.noun}
      />

      <Tabs
        value={queue}
        onValueChange={(v) => {
          setQueue(v as Queue);
          router.replace(`/follow-ups?queue=${v}`);
        }}
      >
        <TabsList aria-label="Follow-up queues">
          {QUEUES.map((q) => (
            <TabsTrigger key={q.value} value={q.value}>
              {q.label}
            </TabsTrigger>
          ))}
        </TabsList>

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
      </Tabs>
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
