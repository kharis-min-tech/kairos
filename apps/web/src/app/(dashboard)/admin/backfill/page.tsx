'use client';

import { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, ClipboardPaste, Info, Users } from 'lucide-react';
import {
  Badge,
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CustomSelect,
  Input,
  Pagination,
  Textarea,
} from '@kairos/ui';
import { formatShortDate } from '@kairos/core';
import type { BackfillClass, BackfillMatchResult } from '@kairos/types';
import { DateSelect } from '@/components/date-select';
import { useCapabilities } from '@/hooks/use-capabilities';
import { useDebounced } from '@/hooks/use-debounced';
import { totalPagesFor, usePagination } from '@/hooks/use-pagination';
import { useWritableBranches } from '@/hooks/use-branches';
import {
  useBackfillCandidates,
  useMatchBackfillLines,
  useRecordBackfill,
} from '@/hooks/use-backfill';

/**
 * Recording class completions that predate Kairos.
 *
 * Onboarding only, and the page says so at the top. A cohort that graduates in
 * Kairos already certifies its members, and a New Believer advanced to
 * `completed` is already stamped, so a branch that is up and running should
 * never need this screen. It exists for the one-time load, where years of
 * history have no cohort rows to hang on.
 */

const CLASS_LABEL: Record<BackfillClass, string> = {
  'new-believers': 'New Believers',
  membership: 'Membership',
};

export default function BackfillPage() {
  const caps = useCapabilities();
  const { data: branches, isLoading: branchesLoading } = useWritableBranches();

  const [branchId, setBranchId] = useState('');
  const [klass, setKlass] = useState<BackfillClass>('new-believers');
  const [dateUnknown, setDateUnknown] = useState(true);
  const [completedAt, setCompletedAt] = useState('');
  const [search, setSearch] = useState('');
  const debouncedSearch = useDebounced(search, 300);
  const { page, limit, setPage, reset } = usePagination(25);

  // Keyed by member id, NOT by row index. The list pages and filters, so an
  // index would re-point at a different person the moment either changes.
  const [picked, setPicked] = useState<Record<string, true>>({});
  const [showPaste, setShowPaste] = useState(false);
  const [pasteText, setPasteText] = useState('');
  const [matchResult, setMatchResult] = useState<BackfillMatchResult | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const candidates = useBackfillCandidates({
    branchId,
    class: klass,
    search: debouncedSearch || undefined,
    page,
    limit,
  });
  const match = useMatchBackfillLines();
  const record = useRecordBackfill();

  const rows = candidates.data?.items ?? [];
  const total = candidates.data?.total ?? 0;
  const pickedIds = useMemo(() => Object.keys(picked), [picked]);

  // Selection survives paging and searching because it lives here rather than
  // on the rows. The count line says so, since the admin cannot see the ticks
  // they made two pages ago.
  const offPage = pickedIds.filter((id) => !rows.some((r) => r.memberId === id)).length;

  const branchOptions = (branches ?? []).map((b) => ({
    value: b.id,
    label: b.branchName,
  }));

  function reselect(next: Record<string, true>) {
    setPicked(next);
    setDone(null);
  }

  function togglePick(memberId: string) {
    const next = { ...picked };
    if (next[memberId]) delete next[memberId];
    else next[memberId] = true;
    reselect(next);
  }

  function switchClass(value: BackfillClass) {
    setKlass(value);
    // The ticks mean "record THIS class for these people", so they cannot
    // carry across a class change: someone ticked for New Believers has not
    // been chosen for Membership.
    reselect({});
    setMatchResult(null);
    reset();
  }

  async function runMatch() {
    if (!branchId) return;
    const lines = pasteText
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    if (lines.length === 0) return;
    const result = await match.mutateAsync({ branchId, class: klass, lines });
    setMatchResult(result);
    const next = { ...picked };
    for (const m of result.matched) next[m.memberId] = true;
    reselect(next);
  }

  async function submit() {
    if (!branchId || pickedIds.length === 0) return;
    const result = await record.mutateAsync({
      branchId,
      class: klass,
      memberIds: pickedIds,
      completedAt: dateUnknown ? null : completedAt || null,
    });
    const parts = [`${result.recorded} recorded`];
    if (result.skipped.length) parts.push(`${result.skipped.length} already had it`);
    if (result.unknown.length) parts.push(`${result.unknown.length} not found in this branch`);
    setDone(parts.join(', '));
    reselect({});
    setMatchResult(null);
    setPasteText('');
  }

  if (!caps.has('branch:write')) {
    return (
      <div className="p-6">
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          You need branch admin rights to record past completions.
        </div>
      </div>
    );
  }

  const canSubmit =
    !!branchId && pickedIds.length > 0 && (dateUnknown || !!completedAt) && !record.isPending;

  return (
    <div className="space-y-6 p-4 sm:p-6">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight">Record past completions</h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          For history that predates Kairos. When a cohort graduates here its members are
          certified automatically, and a New Believer moved to Completed is stamped the same
          way, so you should not need this screen once a branch is running.
        </p>
      </div>

      <Card>
        <CardContent className="flex flex-col gap-4 py-4 sm:flex-row sm:items-end sm:gap-6">
          <div className="flex flex-col gap-1.5 sm:w-60">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Branch
            </label>
            <CustomSelect
              value={branchId}
              onValueChange={(v) => {
                setBranchId(v);
                // Members belong to one branch, so a tick from the previous
                // branch is meaningless here and the server would reject it.
                reselect({});
                setMatchResult(null);
                reset();
              }}
              options={branchOptions}
              placeholder={branchesLoading ? 'Loading branches' : 'Select a branch'}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <span className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Which class
            </span>
            <div className="flex gap-2">
              {(['new-believers', 'membership'] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => switchClass(value)}
                  aria-pressed={klass === value}
                  className={`rounded-md border px-3.5 py-2 text-sm font-semibold transition-colors ${
                    klass === value
                      ? 'border-[#5D3FD3] bg-[#5D3FD3]/10 text-[#451ebb]'
                      : 'border-border bg-background text-muted-foreground hover:bg-muted'
                  }`}
                >
                  {CLASS_LABEL[value]}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <label className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              Date completed
            </label>
            <div className="flex flex-wrap items-center gap-3">
              <DateSelect
                value={completedAt}
                onChange={setCompletedAt}
                disabled={dateUnknown}
                maxDate={new Date().toISOString().slice(0, 10)}
                className="w-40"
              />
              <label className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={dateUnknown}
                  onChange={(e) => setDateUnknown(e.target.checked)}
                  className="size-4 accent-[#5D3FD3]"
                />
                Date unknown
              </label>
            </div>
          </div>

          <p className="max-w-56 text-xs leading-relaxed text-muted-foreground">
            {dateUnknown
              ? 'Recorded as completed with no date. Honest where nobody remembers.'
              : 'The same date is applied to everyone you tick.'}
          </p>
        </CardContent>
      </Card>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button variant="outline" onClick={() => setShowPaste((v) => !v)} disabled={!branchId}>
          <ClipboardPaste className="mr-2 size-4" />
          {showPaste ? 'Hide paste panel' : 'Paste a list'}
        </Button>
        <Input
          type="search"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            reset();
          }}
          placeholder="Search name or email"
          className="sm:w-80"
          disabled={!branchId}
        />
      </div>

      {showPaste && (
        <Card className="border-[#5D3FD3]/30">
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Paste names or emails, one per line</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-4 lg:flex-row">
            <div className="flex flex-col gap-3 lg:w-80">
              <Textarea
                value={pasteText}
                onChange={(e) => setPasteText(e.target.value)}
                rows={5}
                className="font-mono text-xs"
                placeholder={'Grace Mensah\nsamuel.okafor@example.com'}
              />
              <Button
                onClick={runMatch}
                disabled={!pasteText.trim() || match.isPending}
                className="self-start bg-[#5D3FD3] hover:bg-[#451ebb]"
              >
                {match.isPending ? 'Matching' : 'Match to members'}
              </Button>
            </div>

            {matchResult && (
              <div className="flex flex-1 flex-col gap-3 text-sm">
                <p className="font-semibold text-emerald-700">
                  Matched {matchResult.matched.length}, ticked below
                </p>
                {matchResult.alreadyRecorded.length > 0 && (
                  <p className="text-muted-foreground">
                    {matchResult.alreadyRecorded.length} already recorded, left alone
                  </p>
                )}
                {matchResult.notFound.length > 0 && (
                  <div className="rounded-md border border-amber-300 bg-amber-50 px-3 py-2.5">
                    <p className="font-semibold text-amber-900">
                      Not found {matchResult.notFound.length}
                    </p>
                    <p className="mt-1 text-xs leading-relaxed text-amber-900">
                      {matchResult.notFound.join(', ')}. Check the spelling, or add them as
                      members first.
                    </p>
                  </div>
                )}
                {matchResult.ambiguous.map((a) => (
                  <div
                    key={a.line}
                    className="rounded-md border border-[#5D3FD3]/40 bg-[#5D3FD3]/5 px-3 py-2.5"
                  >
                    <p className="font-semibold text-[#451ebb]">
                      &ldquo;{a.line}&rdquo; matches {a.candidates.length} people. Which one?
                    </p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {a.candidates.map((cand) => (
                        <Button
                          key={cand.memberId}
                          size="sm"
                          variant="outline"
                          onClick={() => togglePick(cand.memberId)}
                        >
                          {cand.name}
                          {cand.email ? ` · ${cand.email}` : ''}
                          {picked[cand.memberId] ? ' ✓' : ''}
                        </Button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent className="p-0">
          {!branchId ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              Choose a branch to see its members.
            </p>
          ) : candidates.isLoading ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              Loading members
            </p>
          ) : candidates.isError ? (
            <p className="px-4 py-10 text-center text-sm text-destructive">
              {candidates.error instanceof Error
                ? candidates.error.message
                : 'Could not load members'}
            </p>
          ) : rows.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-muted-foreground">
              {debouncedSearch
                ? `No members match “${debouncedSearch}”.`
                : 'This branch has no active members yet.'}
            </p>
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((row) => {
                const isDone = row.alreadyRecorded;
                const isPicked = !isDone && !!picked[row.memberId];
                const otherLabel =
                  klass === 'membership'
                    ? row.newBelieversCompleted
                      ? `New Believers ${formatShortDate(row.newBelieversCompletedAt, 'date not recorded')}`
                      : null
                    : row.membershipCompleted
                      ? `Membership ${formatShortDate(row.membershipCompletedAt, 'date not recorded')}`
                      : null;
                const doneAt =
                  klass === 'membership' ? row.membershipCompletedAt : row.newBelieversCompletedAt;

                return (
                  <li key={row.memberId}>
                    <label
                      className={`grid cursor-pointer grid-cols-[2rem_1fr_auto] items-center gap-3 px-4 py-3 ${
                        isDone ? 'cursor-not-allowed bg-muted/30' : isPicked ? 'bg-[#5D3FD3]/5' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isPicked}
                        disabled={isDone}
                        onChange={() => togglePick(row.memberId)}
                        // Named after the person, because a screen reader
                        // reaching a column of bare checkboxes has no way to
                        // tell whose row it is on.
                        aria-label={`${row.firstName} ${row.lastName}`}
                        className="size-4 accent-[#5D3FD3]"
                      />
                      <div className="min-w-0">
                        <p
                          className={`truncate text-sm font-medium ${
                            isDone ? 'text-muted-foreground' : 'text-foreground'
                          }`}
                        >
                          {row.firstName} {row.lastName}
                        </p>
                        {row.email && (
                          <p className="truncate text-xs text-muted-foreground">{row.email}</p>
                        )}
                      </div>
                      <div className="flex items-center gap-2 text-xs">
                        {otherLabel && (
                          <span className="hidden text-muted-foreground sm:inline">
                            {otherLabel}
                          </span>
                        )}
                        {isDone ? (
                          <Badge className="border-emerald-500/30 bg-emerald-500/10 text-emerald-700">
                            <CheckCircle2 className="mr-1 size-3" />
                            {/* Shown, not hidden: an admin needs to see that this
                                person is done rather than wonder why they are
                                missing from the list. */}
                            {doneAt ? formatShortDate(doneAt) : 'date not recorded'}
                          </Badge>
                        ) : null}
                      </div>
                    </label>
                  </li>
                );
              })}
            </ul>
          )}
        </CardContent>
      </Card>

      {branchId && rows.length > 0 && (
        <Pagination
          page={page}
          totalPages={totalPagesFor(total, limit)}
          total={total}
          limit={limit}
          shown={rows.length}
          onPageChange={setPage}
          noun="members"
        />
      )}

      {done && (
        <div className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-4 py-3">
          <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-600" />
          <p className="text-sm text-emerald-800">{done}</p>
        </div>
      )}

      {record.isError && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm text-destructive">
          {record.error instanceof Error ? record.error.message : 'Could not record completions'}
        </div>
      )}

      <div className="sticky bottom-0 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur sm:-mx-6 sm:px-6">
        <div className="flex items-baseline gap-3">
          <span className="text-sm font-semibold">
            <Users className="mr-1.5 inline size-4" />
            {pickedIds.length} selected
          </span>
          {offPage > 0 && (
            <span className="text-xs text-muted-foreground">
              {offPage} on other pages, still included
            </span>
          )}
        </div>
        <Button
          onClick={submit}
          disabled={!canSubmit}
          className="bg-[#5D3FD3] hover:bg-[#451ebb]"
        >
          {record.isPending
            ? 'Recording'
            : `Record ${pickedIds.length || ''} as ${CLASS_LABEL[klass]} completed`.replace(
                '  ',
                ' ',
              )}
        </Button>
      </div>

      <div className="flex items-start gap-2 text-xs text-muted-foreground">
        {klass === 'membership' ? (
          <Info className="mt-0.5 size-3.5 shrink-0" />
        ) : (
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
        )}
        <p className="leading-relaxed">
          {klass === 'membership'
            ? 'Recording Membership makes someone a confirmed Member and tells them so. It does not touch their New Believers record, which is separate.'
            : 'Recording New Believers creates a completed enrolment with no session history. It does not make someone a Member: that is the Membership class, recorded separately.'}
        </p>
      </div>
    </div>
  );
}
