'use client';

import Link from 'next/link';
import { useState } from 'react';
import { useUnguardedMinors, useDormantMinors, useReviewMinor } from '@/hooks/use-members';
import { useCapabilities } from '@/hooks/use-capabilities';
import { AttachGuardianDialog } from '@/components/guardian-links';
import { Button, Card, CardContent, Pagination } from '@kairos/ui';
import { formatShortDate } from '@kairos/core';
import type { UnguardedMinor, DormantMinor, PaginatedResponse } from '@kairos/types';
import { usePagination } from '@/hooks/use-pagination';

export default function SafeguardingReviewPage() {
  /*
   * Two queues, each with its own page, because they are worked separately
   * and moving through one has nothing to do with the other.
   *
   * Both were rendered whole off an unbounded endpoint, which was slow for a
   * branch that had never worked them and, worse, gave neither list a total:
   * fifty children on screen looked the same as fifty of seventy-three.
   */
  const unguardedPaging = usePagination();
  const dormantPaging = usePagination();
  const unguarded = useUnguardedMinors(undefined, {
    page: unguardedPaging.page,
    limit: unguardedPaging.limit,
  });
  const dormant = useDormantMinors(undefined, {
    page: dormantPaging.page,
    limit: dormantPaging.limit,
  });

  return (
    <div className="space-y-8">
      {/* Page header */}
      <div className="pb-2">
        <h1 className="text-2xl font-bold tracking-tight">Safeguarding review</h1>
        <p className="mt-0.5 text-sm text-muted-foreground">
          Minor records that need a Safeguarding Lead&apos;s attention
        </p>
      </div>

      <section className="space-y-3">
        <header className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Without an active guardian</h2>
          <p className="text-xs text-muted-foreground">
            Active minors with no guardian on their record and no telephone number to ring
          </p>
        </header>
        <UnguardedSection
          minors={unguarded.data?.data ?? []}
          isLoading={unguarded.isLoading}
          isError={unguarded.isError}
          error={unguarded.error}
        />
        <MinorsPaging
          page={unguarded.data}
          shown={unguarded.data?.data.length ?? 0}
          onPageChange={unguardedPaging.setPage}
          fallbackLimit={unguardedPaging.limit}
          noun="minors"
          disabled={unguarded.isLoading}
        />
      </section>

      <section className="space-y-3">
        <header className="space-y-0.5">
          <h2 className="text-sm font-semibold text-foreground">Dormant child shells to review</h2>
          <p className="text-xs text-muted-foreground">
            Child records created 60+ days ago with no recent review. Mark each as still active
            or approve archiving. Every decision is logged.
          </p>
        </header>
        <DormantSection
          minors={dormant.data?.data ?? []}
          isLoading={dormant.isLoading}
          isError={dormant.isError}
          error={dormant.error}
        />
        <MinorsPaging
          page={dormant.data}
          shown={dormant.data?.data.length ?? 0}
          onPageChange={dormantPaging.setPage}
          fallbackLimit={dormantPaging.limit}
          noun="child records"
          disabled={dormant.isLoading}
        />
      </section>
    </div>
  );
}

/**
 * The paging line for either queue. One component because the two sections
 * take the same shape and the only thing that differs is the noun.
 */
function MinorsPaging({
  page,
  shown,
  onPageChange,
  fallbackLimit,
  noun,
  disabled,
}: {
  page: PaginatedResponse<unknown> | undefined;
  shown: number;
  onPageChange: (page: number) => void;
  fallbackLimit: number;
  noun: string;
  disabled: boolean;
}) {
  if (!page) return null;
  return (
    <Pagination
      page={page.meta.page}
      totalPages={page.meta.totalPages}
      total={page.meta.total}
      limit={page.meta.limit ?? fallbackLimit}
      shown={shown}
      onPageChange={onPageChange}
      noun={noun}
      disabled={disabled}
    />
  );
}

// ── Unguarded ──────────────────────────────────────────────

function UnguardedSection({
  minors,
  isLoading,
  isError,
  error,
}: {
  minors: UnguardedMinor[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
}) {
  if (isLoading) return <SafeguardingSkeleton />;
  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-1 py-12 text-center">
          <p className="text-sm font-medium text-[#DC2626]">
            You don&apos;t have safeguarding access to this list
          </p>
          {error?.message && <p className="text-xs text-muted-foreground">{error.message}</p>}
        </CardContent>
      </Card>
    );
  }
  if (minors.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-1 py-12 text-center">
          <p className="text-sm font-medium text-[#16A34A]">No minors currently need attention</p>
          <p className="text-xs text-muted-foreground">
            Every active minor has either a guardian on record or a telephone number to ring.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="p-0">
        <ul>
          {minors.map((minor) => (
            <li key={minor.id}>
              <UnguardedRow minor={minor} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

/**
 * The row stopped being one big link.
 *
 * It was a `<Link>` wrapping everything, which is why this list shipped with
 * no action on it: there is nowhere to put a button inside a link. So the name
 * is the link and the action sits beside it. That is also the accessible
 * shape; a button nested in an anchor is not.
 *
 * The queue's whole purpose is "these children have nobody", and until now
 * reading it was all anyone could do. The dormant list directly below has had
 * two buttons the entire time.
 */
function UnguardedRow({ minor }: { minor: UnguardedMinor }) {
  const caps = useCapabilities();
  const [attaching, setAttaching] = useState(false);

  // Scoped to the CHILD's branch, which the row now carries. Every role that
  // holds safeguarding read also holds write today, so in practice anyone
  // reading this list can act on it; the check is written properly anyway
  // rather than inferred from that, because it is a one-line coincidence of
  // the current catalogue and not a rule.
  const canManage = caps.has('safeguarding:write', { kind: 'branch', id: minor.homeBranchId });

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3 transition-colors hover:bg-[#5D3FD3]/5">
      <Link href={`/members/${minor.id}`} className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {minor.firstName} {minor.lastName}
        </p>
        <p className="truncate text-sm text-muted-foreground">
          {minor.branchName} · DOB {formatShortDate(minor.dateOfBirth)}
        </p>
      </Link>
      <GuardianChip minor={minor} />
      {canManage && (
        <Button size="sm" variant="outline" onClick={() => setAttaching(true)}>
          Attach guardian
        </Button>
      )}
      {attaching && (
        <AttachGuardianDialog
          memberId={minor.id}
          memberName={`${minor.firstName} ${minor.lastName}`}
          onClose={() => setAttaching(false)}
        />
      )}
    </div>
  );
}

/**
 * What is actually missing, which is not always the same thing.
 *
 * Three rows reach this queue and they need three different jobs doing:
 *
 *   * Nobody named and nobody to ring. Find somebody.
 *   * A name on the emergency-contact fields and no telephone number. The
 *     branch knows who to ask for and cannot reach them, so the job is to get
 *     the number, not to go looking for a guardian.
 *   * Guardians named and every one of them deactivated. Somebody held this
 *     child and has left, so the job is to find out who holds them now.
 *
 * A child WITH a number is not in this queue at all, which is why a name here
 * always means the contact is half recorded.
 */
function GuardianChip({ minor }: { minor: UnguardedMinor }) {
  if (minor.guardianStatus === 'inactive') {
    return (
      <span className="flex-shrink-0 rounded-full bg-[#f8b537]/15 px-2.5 py-0.5 text-xs font-medium text-[#9a6b04] dark:text-[#f8b537]">
        Guardian inactive{minor.guardianNames ? ` · ${minor.guardianNames}` : ''}
      </span>
    );
  }
  if (minor.emergencyContactName) {
    return (
      <span className="flex-shrink-0 rounded-full bg-[#f8b537]/15 px-2.5 py-0.5 text-xs font-medium text-[#9a6b04] dark:text-[#f8b537]">
        No number for {minor.emergencyContactName}
      </span>
    );
  }
  return (
    <span className="flex-shrink-0 rounded-full bg-[#DC2626]/10 px-2.5 py-0.5 text-xs font-medium text-[#DC2626]">
      No guardian, no contact
    </span>
  );
}

// ── Dormant ────────────────────────────────────────────────

function DormantSection({
  minors,
  isLoading,
  isError,
  error,
}: {
  minors: DormantMinor[];
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
}) {
  if (isLoading) return <SafeguardingSkeleton />;
  if (isError) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-1 py-12 text-center">
          <p className="text-sm font-medium text-[#DC2626]">
            You don&apos;t have safeguarding access to this list
          </p>
          {error?.message && <p className="text-xs text-muted-foreground">{error.message}</p>}
        </CardContent>
      </Card>
    );
  }
  if (minors.length === 0) {
    return (
      <Card>
        <CardContent className="flex flex-col items-center justify-center gap-1 py-12 text-center">
          <p className="text-sm font-medium text-[#16A34A]">Nothing to review</p>
          <p className="text-xs text-muted-foreground">
            No dormant child shells are awaiting a decision.
          </p>
        </CardContent>
      </Card>
    );
  }
  return (
    <Card>
      <CardContent className="p-0">
        <ul>
          {minors.map((minor) => (
            <li key={minor.id}>
              <DormantRow minor={minor} />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}

function DormantRow({ minor }: { minor: DormantMinor }) {
  const review = useReviewMinor();
  const lastReview = minor.lastReviewedAt
    ? `Last reviewed ${formatShortDate(minor.lastReviewedAt)}${minor.lastReviewerName ? ` by ${minor.lastReviewerName}` : ''}`
    : 'Never reviewed';

  return (
    <div className="flex flex-wrap items-center gap-3 px-4 py-3">
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">
          {minor.firstName} {minor.lastName}
        </p>
        <p className="truncate text-xs text-muted-foreground">
          Created {formatShortDate(minor.createdAt)}
          {minor.dateOfBirth ? ` · DOB ${formatShortDate(minor.dateOfBirth)}` : ''}
        </p>
        <p className="truncate text-xs text-muted-foreground/80">{lastReview}</p>
      </div>
      <div className="flex flex-shrink-0 items-center gap-2">
        <Button
          size="sm"
          variant="outline"
          disabled={review.isPending}
          onClick={() => review.mutate({ id: minor.id, decision: 'active' })}
        >
          Still active
        </Button>
        <Button
          size="sm"
          variant="destructive"
          disabled={review.isPending}
          onClick={() => review.mutate({ id: minor.id, decision: 'archived' })}
        >
          Approve archive
        </Button>
      </div>
    </div>
  );
}

function SafeguardingSkeleton() {
  return (
    <Card>
      <CardContent className="p-0">
        <ul>
          {Array.from({ length: 4 }).map((_, i) => (
            <li key={i} className="flex items-center gap-4 px-4 py-3">
              <div className="min-w-0 flex-1 space-y-2">
                <div className="h-4 w-40 animate-pulse rounded bg-foreground/10" />
                <div className="h-3 w-56 animate-pulse rounded bg-foreground/5" />
              </div>
              <div className="h-5 w-24 animate-pulse rounded-full bg-foreground/10" />
            </li>
          ))}
        </ul>
      </CardContent>
    </Card>
  );
}
