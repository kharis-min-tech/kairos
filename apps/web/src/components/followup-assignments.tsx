'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@kairos/ui';
import { Search, UserPlus, X } from 'lucide-react';
import type {
  FollowupAssignmentContextKind,
  FollowupAssignmentQueueRow,
  FollowupAssignmentCandidate,
} from '@kairos/types';
import { useDebounced } from '@/hooks/use-debounced';
import { useMembers } from '@/hooks/use-members';
import { formatShortDate } from '@kairos/core';
import { DateSelect } from '@/components/date-select';
import { MemberAvatar } from '@/components/member-avatar';
import { ConfirmDialog } from '@/components/confirm-dialog';
import {
  useAssignFollowup,
  useAssignmentCandidates,
  useEndFollowupAssignment,
  useFollowupAssignmentQueue,
} from '@/hooks/use-followup-assignments';

/**
 * ── What an assignment is, and what it is not ──────────────────────────────
 *
 * Assigning somebody is an ACCESS DECISION, not a note about who will phone
 * whom. It is what lets the assignee log a follow-up on that person at all,
 * and it hands them that person's contact details while everybody else in the
 * branch still sees name, photo and branch. Every piece of copy here says so,
 * because a control that reads like "record who is calling Grace" invites a
 * lead to tick fifty boxes.
 *
 * It exists because before it, a group's lead and deputy could act and nobody
 * else could: in a 50-person ushers department that was two people for 50, and
 * `member_followups.assigned_to_id` granted nothing at all.
 *
 * One component for all three contexts. The context travels in the props
 * rather than being inferred from the page, because an assignment made in one
 * relationship must not grant reach in another: a fellowship leader checking
 * on somebody pastorally and a department lead checking on their serving are
 * two different jobs over the same person.
 */

/**
 * Earliest end date the picker offers.
 *
 * Tomorrow, not today: the server refuses an expiry already past, and an
 * assignment that ends today has a few hours of life at best. A campaign is
 * measured in days.
 */
function tomorrowIso(): string {
  const d = new Date();
  d.setDate(d.getDate() + 1);
  return d.toISOString().slice(0, 10);
}

/** What the list is, named for the context the reader is in. */
function candidateNoun(context: AssignmentContext): string {
  if (context.kind === 'fellowship') return 'Choose another member of this fellowship';
  if (context.kind === 'department') return 'Choose another member of this department';
  // The branch queue is the Follow-Up Team week to week and anyone in the
  // branch during a campaign, so the label has to say both.
  return 'Follow-Up Team, or search anyone in the branch';
}

/** Minimum characters before the branch directory is searched. */
const SEARCH_FLOOR = 2;

export interface AssignmentContext {
  kind: FollowupAssignmentContextKind;
  fellowshipId?: string;
  departmentId?: string;
  branchId?: string;
}

function queueParams(ctx: AssignmentContext) {
  return {
    contextKind: ctx.kind,
    ...(ctx.fellowshipId ? { fellowshipId: ctx.fellowshipId } : {}),
    ...(ctx.departmentId ? { departmentId: ctx.departmentId } : {}),
    ...(ctx.branchId ? { branchId: ctx.branchId } : {}),
  };
}

export function FollowupAssignmentsPanel({
  context,
  /** The group's own word for the people in it, for the empty state. */
  rosterNoun,
  enabled = true,
}: {
  context: AssignmentContext;
  rosterNoun: string;
  enabled?: boolean;
}) {
  const queue = useFollowupAssignmentQueue(queueParams(context), enabled);
  const [assigning, setAssigning] = useState<FollowupAssignmentQueueRow | null>(null);
  const [ending, setEnding] = useState<{ id: string; who: string; subject: string } | null>(null);
  const [unassignedOnly, setUnassignedOnly] = useState(false);
  const end = useEndFollowupAssignment();

  const rows = queue.data ?? [];
  const unheld = rows.filter((r) => r.isUnassigned).length;
  const shown = unassignedOnly ? rows.filter((r) => r.isUnassigned) : rows;

  if (queue.isLoading) {
    return (
      <div className="space-y-2" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-16 animate-pulse rounded-lg border border-primary/20 bg-muted" />
        ))}
      </div>
    );
  }

  if (queue.isError) {
    return (
      <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
        {queue.error instanceof Error
          ? queue.error.message
          : 'Could not load who is following up whom.'}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-primary/20 bg-[#5D3FD3]/5 p-4">
        <p className="text-sm text-foreground">
          Assigning someone lets them log follow-ups on that person and shows them their
          telephone number and email. Everyone else sees only a name, photo and branch.
        </p>
      </div>

      {/*
        The count, not just the filter. A lead opening a fifty-person department
        needs the number before they need the list: "twenty nobody holds" is
        the fact that makes them act.
      */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-muted-foreground">
          {rows.length === 0
            ? `No ${rosterNoun} yet.`
            : unheld === 0
              ? `Everyone here is assigned to somebody.`
              : `${unheld} of ${rows.length} ${unheld === 1 ? 'person is' : 'people are'} assigned to nobody.`}
        </p>
        {unheld > 0 && (
          <Button
            variant={unassignedOnly ? 'default' : 'outline'}
            size="sm"
            onClick={() => setUnassignedOnly((v) => !v)}
            aria-pressed={unassignedOnly}
          >
            {unassignedOnly ? 'Show everyone' : 'Show only unassigned'}
          </Button>
        )}
      </div>

      {shown.length > 0 && (
        <div className="rounded-lg border border-primary/20 bg-card shadow-ambient">
          <ul className="divide-y divide-border">
            {shown.map((row) => (
              <li key={row.memberId} className="flex items-start gap-3 px-4 py-3">
                <MemberAvatar
                  photoUrl={row.photoUrl}
                  firstName={row.firstName}
                  lastName={row.lastName}
                />
                <div className="min-w-0 flex-1">
                  <Link
                    href={`/members/${row.memberId}`}
                    className="truncate text-sm font-medium text-foreground hover:underline"
                  >
                    {row.firstName} {row.lastName}
                  </Link>
                  {row.isUnassigned ? (
                    <p className="mt-0.5 text-xs text-destructive">Assigned to nobody</p>
                  ) : (
                    <ul className="mt-1 flex flex-wrap gap-1.5">
                      {row.assignments.map((a) => (
                        <li key={a.id}>
                          <span className="inline-flex items-center gap-1 rounded-full border border-primary/30 bg-[#5D3FD3]/5 py-0.5 pl-2.5 pr-1 text-xs text-foreground">
                            {a.assignedToFirstName} {a.assignedToLastName}
                            {a.expiresAt && (
                              // A campaign assignment that does not say when it
                              // runs out reads as a standing one, which defeats
                              // the point of setting a date.
                              <span className="text-muted-foreground">
                                until {formatShortDate(a.expiresAt)}
                              </span>
                            )}
                            <button
                              type="button"
                              onClick={() =>
                                setEnding({
                                  id: a.id,
                                  who: `${a.assignedToFirstName} ${a.assignedToLastName}`,
                                  subject: `${row.firstName} ${row.lastName}`,
                                })
                              }
                              className="rounded-full p-0.5 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
                              aria-label={`Stop ${a.assignedToFirstName} ${a.assignedToLastName} following up ${row.firstName} ${row.lastName}`}
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
                <Button variant="outline" size="sm" onClick={() => setAssigning(row)}>
                  <UserPlus className="mr-1.5 h-3.5 w-3.5" />
                  Assign
                </Button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {assigning && (
        <AssignDialog
          context={context}
          subject={assigning}
          onClose={() => setAssigning(null)}
        />
      )}

      <ConfirmDialog
        open={!!ending}
        onOpenChange={(open) => {
          if (!open) setEnding(null);
        }}
        title="End this assignment?"
        description={
          ending ? (
            <>
              {ending.who} will stop seeing {ending.subject}&apos;s contact details and will no
              longer be able to log follow-ups on them.{' '}
              {/* Said plainly, because the control is an X and an X usually
                  means delete. Nothing here is deleted. */}
              Everything they already recorded stays on {ending.subject}&apos;s profile.
            </>
          ) : null
        }
        confirmLabel="End assignment"
        isPending={end.isPending}
        onConfirm={() => {
          if (!ending) return;
          end.mutate(ending.id, { onSuccess: () => setEnding(null) });
        }}
      />
    </div>
  );
}

/**
 * Pick who will follow this person up.
 *
 * Two shapes, because the two contexts have genuinely different rules.
 *
 * **In a group** the eligible set is the group's own roster and nothing wider,
 * so the dialog offers exactly that and the box filters it. An empty box shows
 * the whole group, which is what a lead dividing fifty ushers up wants. It used
 * to search the whole directory, which since 14/12/2026 would be a dead end:
 * you would pick a choir member and get a refusal you cannot act on.
 *
 * **On the branch queue** anyone in the branch may be assigned, because of the
 * mass-campaign case. So the Follow-Up Team is shown first, being the answer
 * week to week, and typing searches the whole branch behind it. The list here
 * is a shortcut, never a gate: nothing in this dialog may refuse somebody the
 * server would accept.
 */
function AssignDialog({
  context,
  subject,
  onClose,
}: {
  context: AssignmentContext;
  subject: FollowupAssignmentQueueRow;
  onClose: () => void;
}) {
  const searchId = useId();
  const notesId = useId();
  const endsOnId = useId();
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<{
    id: string;
    firstName: string;
    lastName: string;
    photoUrl: string | null;
  } | null>(null);
  const [notes, setNotes] = useState('');
  const [endsOn, setEndsOn] = useState('');
  const assign = useAssignFollowup();

  const needle = term.trim();
  const isBranch = context.kind === 'branch';

  const shortlist = useAssignmentCandidates(queueParams(context), !picked);
  // Branch only, and only once something is typed: the eligible set there is
  // the whole branch, which no list can stand in for.
  const debounced = useDebounced(needle);
  const searched = useMembers(
    { search: debounced, branchId: context.branchId, limit: 20 },
    !picked && isBranch && debounced.length >= SEARCH_FLOOR,
  );

  const subjectName = `${subject.firstName} ${subject.lastName}`;
  const alreadyHeld = new Set(subject.assignments.map((a) => a.assignedToId));
  const searching = isBranch && debounced.length >= SEARCH_FLOOR;
  const source: FollowupAssignmentCandidate[] = searching
    ? (searched.data?.data ?? []).map((m) => ({
        memberId: m.id,
        firstName: m.firstName,
        lastName: m.lastName,
        photoUrl: m.photoUrl ?? null,
      }))
    : (shortlist.data ?? []);
  const results = searching ? searched : shortlist;
  const rows = source
    .filter((m) => m.memberId !== subject.memberId && !alreadyHeld.has(m.memberId))
    // The shortlist filters locally; a search has already been filtered by the
    // server, so filtering it again would drop a surname match on a first name.
    .filter(
      (m) =>
        searching ||
        !needle ||
        `${m.firstName} ${m.lastName}`.toLowerCase().includes(needle.toLowerCase()),
    );

  const close = () => {
    setTerm('');
    setPicked(null);
    setNotes('');
    setEndsOn('');
    assign.reset();
    onClose();
  };

  const submit = () => {
    if (!picked) return;
    assign.mutate(
      {
        ...queueParams(context),
        memberId: subject.memberId,
        assignedToId: picked.id,
        ...(notes.trim() ? { notes: notes.trim() } : {}),
        // End of the chosen day rather than its midnight, or an assignment set
        // to end "on Friday" would stop conferring anything at the start of
        // Friday, which is not what anybody picking a date means.
        ...(endsOn ? { expiresAt: `${endsOn}T23:59:59.000Z` } : {}),
      },
      { onSuccess: close },
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Who will follow up {subjectName}?</DialogTitle>
        </DialogHeader>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            They will be able to log follow-ups on {subjectName} and will see{' '}
            {subject.firstName}&apos;s telephone number and email. Only assign someone who
            should hold that.
          </p>

          {picked ? (
            <div className="space-y-4">
              <div className="flex items-center gap-3 rounded border border-[#5D3FD3]/30 bg-[#5D3FD3]/5 p-3">
                <MemberAvatar
                  photoUrl={picked.photoUrl}
                  firstName={picked.firstName}
                  lastName={picked.lastName}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {picked.firstName} {picked.lastName}
                  </p>
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setPicked(null)}
                  aria-label="Choose someone else"
                >
                  <X className="h-4 w-4" />
                </Button>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={notesId}>Anything they should know? (optional)</Label>
                <Input
                  id={notesId}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Works nights, ring after six"
                  maxLength={200}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor={endsOnId}>Ends on (optional)</Label>
                <DateSelect
                  id={endsOnId}
                  value={endsOn}
                  onChange={setEndsOn}
                  minDate={tomorrowIso()}
                  placeholder="Runs until you end it"
                />
                <p className="text-xs text-muted-foreground">
                  {endsOn
                    ? `${picked.firstName} stops being able to see ${subject.firstName}'s details after ${formatShortDate(endsOn)}.`
                    : 'Leave this empty for an ordinary assignment. Set a date for a short campaign, and it ends itself.'}
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <Label htmlFor={searchId}>{candidateNoun(context)}</Label>
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  id={searchId}
                  value={term}
                  onChange={(e) => setTerm(e.target.value)}
                  placeholder="Filter by name"
                  className="pl-9"
                  autoComplete="off"
                />
              </div>

              {results.isLoading && (
                <p className="px-1 py-2 text-xs text-muted-foreground">Loading...</p>
              )}
              {!results.isLoading && rows.length === 0 && (
                <p className="px-1 py-2 text-xs text-muted-foreground">
                  {needle
                    ? `Nobody by that name${isBranch ? ' in this branch' : ' here'}.`
                    : `There is nobody else here to assign ${subject.firstName} to. Anyone already following them up is left out of this list.`}
                </p>
              )}
              <ul className="divide-y divide-border">
                {rows.map((m) => (
                  <li key={m.memberId}>
                    <button
                      type="button"
                      onClick={() =>
                        setPicked({
                          id: m.memberId,
                          firstName: m.firstName,
                          lastName: m.lastName,
                          photoUrl: m.photoUrl,
                        })
                      }
                      className="flex w-full items-center gap-3 px-1 py-2 text-left transition-colors hover:bg-foreground/[0.04]"
                    >
                      <MemberAvatar
                        photoUrl={m.photoUrl}
                        firstName={m.firstName}
                        lastName={m.lastName}
                      />
                      <span className="min-w-0 flex-1 truncate text-sm font-medium">
                        {m.firstName} {m.lastName}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {assign.isError && (
            <p className="text-sm text-destructive">
              {assign.error instanceof Error ? assign.error.message : 'Could not assign.'}
            </p>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close} disabled={assign.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!picked || assign.isPending}>
            {assign.isPending ? 'Assigning...' : 'Assign'}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
