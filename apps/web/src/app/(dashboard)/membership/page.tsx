'use client';

export const runtime = 'edge';

import { useState } from 'react';
import Link from 'next/link';
import { Card, CardContent, Badge, Button, cn, Pagination } from '@kairos/ui';
import { usePagination, type UsePaginationResult } from '@/hooks/use-pagination';
import {
  GraduationCap,
  CalendarDays,
  Users,
  Plus,
  CheckCircle2,
  Clock,
  ListChecks,
} from 'lucide-react';
import { formatShortDate } from '@kairos/core';
import { useCapabilities } from '@/hooks/use-capabilities';
import {
  useMembershipCohorts,
  useMyMembership,
  useExpressInterest,
  useWithdrawInterest,
  useMembershipBranchView,
} from '@/hooks/use-membership';
import { InterestDialog } from './_components/interest-dialog';
import { toast } from 'sonner';
import { CHURCH_SCOPE } from '@kairos/types';
import type {
  MembershipCohortStatus,
  MembershipCohortSummary,
  MembershipBranchViewResponse,
} from '@kairos/types';

/**
 * Membership classes.
 *
 * Cohorts are church-wide rather than branch-scoped, so this page has no
 * branch filter and every approved member can see it. Two audiences share it:
 *
 *   - Any member: their own progress, and a way to join the interest pool.
 *     Enrolment is NOT self-service — expressing interest is as far as a
 *     member can take themselves. An admin admits from the pool into a cohort.
 *   - Membership admins: the full list, the pool, and cohort creation. Gated
 *     on `membership:admin` at church scope, NOT on `systemRole === 'admin'`:
 *     the church has people who run this class and hold no platform authority.
 */
export default function MembershipPage() {
  const caps = useCapabilities();
  const isAdmin = caps.has('membership:admin', CHURCH_SCOPE);
  // A Champion holds `membership:branch:read` on at least one branch. We
  // don't need to name which branch here — the branch-view endpoint returns
  // the union of everything they cover, and admins see everything.
  const isChampion = caps.has('membership:branch:read');
  // A fellowship or department leader gets the same panel narrowed to their
  // own people — the endpoint does the narrowing, so the only question here
  // is whether to ask for it at all.
  const isGroupLeader = caps.has('fellowship:read') || caps.has('department:read');

  const [statusFilter, setStatusFilter] = useState<MembershipCohortStatus | 'all'>('all');

  const { data, isLoading } = useMembershipCohorts(
    statusFilter === 'all' ? undefined : { status: statusFilter },
    isAdmin,
  );
  const { data: mine } = useMyMembership();
  // The two lists on the champion view page independently, so each keeps its
  // own page state and moving one leaves the other where it was.
  const waitlistPaging = usePagination();
  const enrolledPaging = usePagination();
  const { data: branchView } = useMembershipBranchView(isChampion || isAdmin || isGroupLeader, {
    waitlistPage: waitlistPaging.page,
    enrolledPage: enrolledPaging.page,
    limit: waitlistPaging.limit,
  });

  const cohorts = data?.cohorts ?? [];

  return (
    <div className="space-y-6">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2 text-xl font-semibold text-foreground">
            <GraduationCap className="size-5 text-[#5D3FD3]" />
            Membership classes
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Four sessions, coursework, a final test and the induction ceremony. Completing
            all of it is what makes someone a confirmed Member.
          </p>
        </div>
        {isAdmin ? (
          <div className="flex flex-wrap gap-2">
            <Link
              href="/membership/interest"
              className="inline-flex h-9 items-center rounded-md border border-border px-4 text-sm font-medium text-foreground transition hover:bg-muted/60"
            >
              <ListChecks className="mr-1 size-4" />
              Interest pool
            </Link>
            <Link
              href="/membership/new"
              className="inline-flex h-9 items-center rounded-md bg-[#5D3FD3] px-4 text-sm font-medium text-white transition hover:bg-[#451ebb]"
            >
              <Plus className="mr-1 size-4" />
              New cohort
            </Link>
          </div>
        ) : null}
      </header>

      <MyMembershipCard mine={mine} />

      {/* Champion + admin liaison view of the branch: waitlist plus
          currently-admitted members from their branch. Read-only. Not shown
          to plain members. */}
      {branchView ? (
        <ChampionBranchView
          view={branchView}
          scope={isChampion || isAdmin ? 'branch' : 'group'}
          waitlistPaging={waitlistPaging}
          enrolledPaging={enrolledPaging}
        />
      ) : null}

      {/* Cohort list is admin-only. Waitlist members shouldn't be sizing up
          intakes they can't join themselves — the admission call is made by
          the church membership admin team, not by the candidate. Members
          currently enrolled in a cohort reach it via the link inside their
          MyMembershipCard. */}
      {isAdmin ? (
        <>
          <div className="flex flex-wrap gap-2">
            {(['all', 'planned', 'active', 'completed'] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setStatusFilter(s)}
                className={cn(
                  'rounded-full border px-3 py-1 text-xs font-medium capitalize transition',
                  statusFilter === s
                    ? 'border-[#5D3FD3] bg-[#5D3FD3] text-white'
                    : 'border-border text-muted-foreground hover:bg-muted/60',
                )}
              >
                {s}
              </button>
            ))}
          </div>

          {isLoading ? (
            <p className="text-sm text-muted-foreground">Loading cohorts…</p>
          ) : cohorts.length === 0 ? (
            <Card>
              <CardContent className="py-10 text-center text-sm text-muted-foreground">
                No cohorts yet. Create one to start admitting people.
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {cohorts.map((c) => (
                <CohortCard key={c.id} cohort={c} />
              ))}
            </div>
          )}
        </>
      ) : null}
    </div>
  );
}

/**
 * The caller's own state, in one card. Six cases, in priority order:
 * confirmed Member, enrolled in a cohort, waiting in the pool, an enrolment
 * that ended, a pool entry that ended (lapsed or withdrawn), or nothing yet.
 *
 * Cases four and five are why `me` reports entries of ANY status rather than
 * only live ones. Showing the join button again as though nothing had
 * happened is exactly the silent-drop the two-stage model exists to avoid.
 *
 * But "report it" and "report it in the SAME FIELD" are different things,
 * and that distinction is the whole of a bug that ran for three months. An
 * ended enrolment used to arrive in `enrollment`, where this component's
 * `if (mine.enrollment)` could not tell it from a live one and rendered it
 * as "In progress", outstanding requirements and all, to a member an admin
 * had already removed. It now arrives as `endedEnrollment` and `enrollment`
 * means only the cohort you are actually in. Keep it that way: the ordering
 * below is a product decision, but that split is load-bearing.
 *
 * A live pool entry outranks an ended enrolment on purpose. Somebody removed
 * from a cohort who has since rejoined the list should be told the current
 * thing — they are waiting for the next intake — not the older one.
 */
function MyMembershipCard({ mine }: { mine: ReturnType<typeof useMyMembership>['data'] }) {
  const express = useExpressInterest();
  const withdraw = useWithdrawInterest();
  const [interestOpen, setInterestOpen] = useState(false);

  if (!mine) return null;

  // `confirmed`, not `confirmedAt`. A Member recorded by the onboarding
  // backfill has the flag and no date, and branching on the date would show
  // them the sign-up path for a class they already sat.
  if (mine.confirmed) {
    return (
      <Card className="border-emerald-500/30 bg-emerald-500/5">
        <CardContent className="flex items-center gap-3 py-4">
          <CheckCircle2 className="size-5 shrink-0 text-emerald-600" />
          <div>
            <p className="text-sm font-medium text-foreground">You are a confirmed Member</p>
            <p className="text-xs text-muted-foreground">
              {mine.confirmedAt
                ? `Membership class completed on ${formatShortDate(mine.confirmedAt)}.`
                : 'Membership class completed. The date was not recorded.'}
            </p>
          </div>
        </CardContent>
      </Card>
    );
  }

  if (mine.enrollment) {
    const readiness = mine.readiness;
    return (
      <Card>
        <CardContent className="space-y-3 py-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-medium text-foreground">
              Your progress in {mine.enrollment.cohortName}
            </p>
            <Badge variant={readiness?.eligible ? 'default' : 'secondary'}>
              {readiness?.eligible ? 'Ready to graduate' : 'In progress'}
            </Badge>
          </div>
          {readiness && readiness.outstanding.length > 0 ? (
            <ul className="space-y-1 text-xs text-muted-foreground">
              {readiness.outstanding.map((o) => (
                <li key={o}>• {o}</li>
              ))}
            </ul>
          ) : null}
        </CardContent>
      </Card>
    );
  }

  const interest = mine.interest;

  if (interest?.status === 'waiting') {
    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex items-center gap-3">
            <Clock className="size-5 shrink-0 text-[#5D3FD3]" />
            <div>
              <p className="text-sm font-medium text-foreground">
                You are on the list for the next class
              </p>
              <p className="text-xs text-muted-foreground">
                Added {formatShortDate(interest.expressedAt)}. A membership admin will place
                you in a cohort. Your place holds until{' '}
                {formatShortDate(interest.expiresAt)}.
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            disabled={withdraw.isPending}
            onClick={() =>
              withdraw.mutate(undefined, {
                onSuccess: () => toast.success('Taken off the list.'),
                onError: (e: unknown) =>
                  toast.error(e instanceof Error ? e.message : 'Could not update the list.'),
              })
            }
          >
            {withdraw.isPending ? 'Removing…' : 'Take me off'}
          </Button>
        </CardContent>
      </Card>
    );
  }

  // An enrolment that has ended, and nothing queued behind it. Said plainly:
  // a member who was removed and is told nothing concludes the system lost
  // her, and the next thing she does is ask an admin who already did the
  // right thing.
  if (mine.endedEnrollment) {
    const past = mine.endedEnrollment;
    const deferred = past.status === 'deferred';
    const graduated = past.status === 'graduated';
    const selfWithdrawn = past.withdrawnReason === 'withdrew';

    return (
      <Card>
        <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
          <div className="flex items-center gap-3">
            <ListChecks className="size-5 shrink-0 text-muted-foreground" />
            <div>
              <p className="text-sm font-medium text-foreground">
                {graduated
                  ? `You completed ${past.cohortName}`
                  : deferred
                    ? 'You have been moved to a later class'
                    : `You are no longer in ${past.cohortName}`}
              </p>
              <p className="text-xs text-muted-foreground">
                {graduated
                  ? `Finished on ${formatShortDate(past.endedAt)}.`
                  : deferred
                    ? `Your place in ${past.cohortName} was moved on ${formatShortDate(past.endedAt)}. A membership admin will put you in the next intake.`
                    : selfWithdrawn
                      ? `You took yourself out on ${formatShortDate(past.endedAt)}. Join the list again whenever you are ready.`
                      : `Your place ended on ${formatShortDate(past.endedAt)}. Speak to a membership admin if that is not right.`}
              </p>
            </div>
          </div>
          {deferred ? null : (
            <Button size="sm" variant="outline" onClick={() => setInterestOpen(true)}>
              Join the list
            </Button>
          )}
          {interestOpen && (
            <InterestDialog
              isSubmitting={express.isPending}
              onCancel={() => setInterestOpen(false)}
              onSubmit={(data) =>
                express.mutate(data, {
                  onSuccess: () => {
                    setInterestOpen(false);
                    toast.success('You are on the list for the next class.');
                  },
                  onError: (e: unknown) =>
                    toast.error(e instanceof Error ? e.message : 'Could not join the list.'),
                })
              }
            />
          )}
        </CardContent>
      </Card>
    );
  }

  const ended = interest?.status === 'lapsed' || interest?.status === 'withdrawn';

  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3 py-4">
        <div>
          <p className="text-sm font-medium text-foreground">
            {ended ? 'Your place on the list has ended' : 'Interested in becoming a Member?'}
          </p>
          <p className="text-xs text-muted-foreground">
            {interest?.status === 'lapsed'
              ? `Your place lapsed on ${formatShortDate(interest.expiresAt)}. Join the list again and you will be considered for the next intake.`
              : interest?.status === 'withdrawn'
                ? 'You took yourself off the list. Join again whenever you are ready.'
                : 'Join the list and a membership admin will place you in an upcoming cohort.'}
          </p>
        </div>
        <Button size="sm" onClick={() => setInterestOpen(true)}>
          {ended ? 'Join again' : 'Join the list'}
        </Button>
        {interestOpen && (
          <InterestDialog
            isSubmitting={express.isPending}
            onCancel={() => setInterestOpen(false)}
            onSubmit={(data) =>
              express.mutate(data, {
                onSuccess: () => {
                  setInterestOpen(false);
                  toast.success('You are on the list for the next class.');
                },
                onError: (e: unknown) =>
                  toast.error(e instanceof Error ? e.message : 'Could not join the list.'),
              })
            }
          />
        )}
      </CardContent>
    </Card>
  );
}

/**
 * Champion's slice: their branch's waitlist + admitted members from their
 * branch, side by side. Empty lists are legitimate — a branch with nobody
 * waiting and nobody in cohorts renders as two empty panels. Read-only:
 * expressing interest, admitting, marking, and graduating all belong to
 * either the candidate themselves (interest) or the membership admin team.
 */
/**
 * The same two lists at two different reaches. A Champion or Membership Admin
 * is reading a branch; a fellowship/department leader is reading the people
 * they lead. Say which, so nobody mistakes a partial list for the whole one.
 */
function ChampionBranchView({
  view,
  scope,
  waitlistPaging,
  enrolledPaging,
}: {
  view: MembershipBranchViewResponse;
  scope: 'branch' | 'group';
  waitlistPaging: UsePaginationResult;
  enrolledPaging: UsePaginationResult;
}) {
  // The counts in the headings come off `meta`, which describes the list, not
  // the page. `.length` would have counted the fifty rows loaded.
  const waitlist = view.waitlist.data;
  const enrolled = view.enrolled.data;
  const waitlistTotal = view.waitlist.meta.total;
  const enrolledTotal = view.enrolled.meta.total;
  const isGroup = scope === 'group';
  return (
    <Card>
      <CardContent className="space-y-5 py-5">
        <div>
          <div className="flex items-center gap-2">
            <Users className="size-4 text-[#5D3FD3]" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {isGroup ? 'Your people waiting' : 'Branch waitlist'} ({waitlistTotal})
            </h2>
          </div>
          {waitlist.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground/70">
              {isGroup
                ? 'Nobody you lead is currently waiting.'
                : 'Nobody from your branch is currently waiting.'}
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {waitlist.map((row) => (
                <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-medium text-foreground">
                    {row.memberFirstName} {row.memberLastName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    Waiting {row.waitingDays} day{row.waitingDays === 1 ? '' : 's'} · added{' '}
                    {formatShortDate(row.expressedAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pagination
            page={waitlistPaging.page}
            totalPages={view.waitlist.meta.totalPages}
            total={waitlistTotal}
            limit={waitlistPaging.limit}
            shown={waitlist.length}
            onPageChange={waitlistPaging.setPage}
            noun="waiting"
          />
        </div>

        <div>
          <div className="flex items-center gap-2">
            <GraduationCap className="size-4 text-[#5D3FD3]" />
            <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground">
              {isGroup ? 'Your people admitted' : 'Admitted from your branch'} ({enrolledTotal})
            </h2>
          </div>
          {enrolled.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground/70">
              No one from your branch is currently enrolled in a cohort.
            </p>
          ) : (
            <ul className="mt-3 divide-y divide-border">
              {enrolled.map((row) => (
                <li key={row.enrollmentId} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                  <span className="font-medium text-foreground">
                    {row.memberFirstName} {row.memberLastName}
                  </span>
                  <span className="text-xs text-muted-foreground">
                    {row.cohortName} · admitted {formatShortDate(row.enrolledAt)}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <Pagination
            page={enrolledPaging.page}
            totalPages={view.enrolled.meta.totalPages}
            total={enrolledTotal}
            limit={enrolledPaging.limit}
            shown={enrolled.length}
            onPageChange={enrolledPaging.setPage}
            noun="admitted"
          />
        </div>
      </CardContent>
    </Card>
  );
}

function CohortCard({ cohort }: { cohort: MembershipCohortSummary }) {
  const statusTone: Record<MembershipCohortStatus, string> = {
    planned: 'bg-amber-500/10 text-amber-700 dark:text-[#f8b537]',
    active: 'bg-[#5D3FD3]/10 text-[#5D3FD3]',
    completed: 'bg-emerald-500/10 text-emerald-700',
    cancelled: 'bg-muted text-muted-foreground',
  };

  return (
    <Card className="transition hover:border-[#5D3FD3]/40">
      <CardContent className="space-y-3 py-4">
        <div className="flex items-start justify-between gap-2">
          <Link
            href={`/membership/${cohort.id}`}
            className="text-sm font-semibold text-foreground hover:text-[#5D3FD3]"
          >
            {cohort.name}
          </Link>
          <span
            className={cn(
              'rounded-full px-2 py-0.5 text-[10px] font-medium capitalize',
              statusTone[cohort.status],
            )}
          >
            {cohort.status}
          </span>
        </div>

        <div className="space-y-1 text-xs text-muted-foreground">
          <p className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            Starts {formatShortDate(cohort.startDate)}
            {cohort.graduationDate ? ` · induction ${formatShortDate(cohort.graduationDate)}` : ''}
          </p>
          <p className="flex items-center gap-1.5">
            <Users className="size-3.5" />
            {cohort.enrolledCount} enrolled · {cohort.graduatedCount} graduated
          </p>
          <p className="flex items-center gap-1.5">
            <GraduationCap className="size-3.5" />
            {cohort.sessionCount} of 4 sessions scheduled
          </p>
        </div>
      </CardContent>
    </Card>
  );
}
