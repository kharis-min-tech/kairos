'use client';

import { useId, useState, type ReactNode } from 'react';
import {
  Button,
  Card,
  CardContent,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Input,
  Label,
} from '@kairos/ui';
import { Search, UserPlus, X } from 'lucide-react';
import type { MemberGuardianLink } from '@kairos/types';
import { useDebounced } from '@/hooks/use-debounced';
import {
  useMembers,
  useMemberGuardians,
  useAttachGuardian,
  useDetachGuardian,
} from '@/hooks/use-members';
import { MemberAvatar } from '@/components/member-avatar';
import { ConfirmDialog } from '@/components/confirm-dialog';

/**
 * ── What a guardian link is, and what it is not ───────────────────────────
 *
 * Attaching a guardian is an ACCESS DECISION, not a note about a family. The
 * link hands that adult the child's unredacted record plus read and write on
 * their health record, and puts the child on their own "My children" screen.
 * Every piece of copy in here says so, because a control that reads like
 * "record who mum is" invites a reader to attach somebody they would not have
 * granted an account to.
 *
 * It also means the person has to BE a member, with a login. A parent who
 * worships at another church cannot be a guardian however complete their
 * details are, and the right home for them is the emergency-contact fields on
 * the child's own record. The empty search result says that rather than leaving
 * the reader to conclude the picker is broken.
 *
 * Primary guardianship is deliberately absent. `member_guardians.is_primary`
 * controls nothing anywhere in the system: no access check, no notification, no
 * email. Its only effect is the order of names in one string on the
 * safeguarding queue. Offering it would ask a Safeguarding Lead to make a
 * decision that changes nothing.
 */

/** Minimum characters before the directory is searched. */
const SEARCH_FLOOR = 2;

/**
 * Find an existing member and attach them.
 *
 * The directory endpoint, not the forms member-search. Three reasons: it scopes
 * to the branches the reader's grants actually reach rather than resolving a
 * single branch, it leaves out child and visitor shells, which cannot be
 * guardians anyway, and it carries the branch name, which matters here because
 * a guardian may legitimately sit at another branch.
 */
export function AttachGuardianDialog({
  memberId,
  memberName,
  onClose,
}: {
  memberId: string;
  memberName: string;
  onClose: () => void;
}) {
  const searchId = useId();
  const relationshipId = useId();
  const [term, setTerm] = useState('');
  const [picked, setPicked] = useState<{
    id: string;
    firstName: string;
    lastName: string;
    branchName: string;
    photoUrl: string | null;
  } | null>(null);
  const [relationship, setRelationship] = useState('');

  const debounced = useDebounced(term);
  // Rendered only while open, so there is no `open` term here. Mounting it
  // closed on every row of a fifty-child queue meant fifty query observers
  // for a control nobody had pressed.
  const results = useMembers(
    { search: debounced, limit: 10 },
    !picked && debounced.trim().length >= SEARCH_FLOOR,
  );
  const attach = useAttachGuardian();

  const close = () => {
    setTerm('');
    setPicked(null);
    setRelationship('');
    attach.reset();
    onClose();
  };

  const submit = () => {
    if (!picked) return;
    attach.mutate(
      {
        memberId,
        data: {
          guardianMemberId: picked.id,
          ...(relationship.trim() ? { relationship: relationship.trim() } : {}),
        },
      },
      { onSuccess: close },
    );
  };

  const rows = results.data?.data ?? [];
  const searched = debounced.trim().length >= SEARCH_FLOOR;

  return (
    <AttachDialogFrame
      title={`Attach a guardian to ${memberName}`}
      onClose={close}
      footer={
        <>
          <Button variant="outline" onClick={close} disabled={attach.isPending}>
            Cancel
          </Button>
          <Button onClick={submit} disabled={!picked || attach.isPending}>
            {attach.isPending ? 'Attaching...' : 'Attach guardian'}
          </Button>
        </>
      }
    >
      <p className="text-sm text-muted-foreground">
        This gives them {memberName}&apos;s full record and their health details, and puts{' '}
        {memberName} on their own account. Only attach someone who should hold that.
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
              <p className="truncate text-xs text-muted-foreground">{picked.branchName}</p>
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
            <Label htmlFor={relationshipId}>What are they to {memberName}? (optional)</Label>
            <Input
              id={relationshipId}
              value={relationship}
              onChange={(e) => setRelationship(e.target.value)}
              placeholder="Mother, Father, Grandparent, Carer"
              maxLength={40}
            />
            {/*
              Free text, not a list. Families do not fit a closed set, and the
              safeguarding page needs to show the reader something truthful
              rather than the word "guardian" five times over.
            */}
            <p className="text-xs text-muted-foreground">
              Whatever is true. There is no fixed list.
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <Label htmlFor={searchId}>Search for the member</Label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              id={searchId}
              value={term}
              onChange={(e) => setTerm(e.target.value)}
              placeholder="Name or telephone number"
              className="pl-9"
              autoComplete="off"
            />
          </div>

          {searched && results.isLoading && (
            <p className="px-1 py-2 text-xs text-muted-foreground">Searching...</p>
          )}

          {searched && !results.isLoading && rows.length === 0 && (
            /*
             * The dead end this control is most likely to hit, so it names the
             * two ways out instead of saying "no results". A guardian link
             * needs a member record because it grants account access, and the
             * commonest case by far is a parent who is not and will not be one.
             */
            <div className="space-y-1 rounded border border-dashed p-3">
              <p className="text-sm font-medium">Nobody on the roll matches that</p>
              <p className="text-xs text-muted-foreground">
                A guardian has to be a member, because the link gives them an account with
                sight of this record. If they worship elsewhere, put their name and number on{' '}
                {memberName}&apos;s emergency contact instead. If they should be a member,
                register them first and come back.
              </p>
            </div>
          )}

          {rows.length > 0 && (
            <ul className="max-h-64 overflow-y-auto rounded border">
              {rows.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="flex w-full items-center gap-3 px-3 py-2 text-left transition-colors hover:bg-[#5D3FD3]/5"
                    onClick={() =>
                      setPicked({
                        id: m.id,
                        firstName: m.firstName,
                        lastName: m.lastName,
                        branchName: m.branchName,
                        photoUrl: m.photoUrl,
                      })
                    }
                  >
                    <MemberAvatar
                      photoUrl={m.photoUrl}
                      firstName={m.firstName}
                      lastName={m.lastName}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-medium">
                        {m.firstName} {m.lastName}
                      </span>
                      {/*
                        The branch is shown, not hidden. A guardian link is
                        branch-independent on purpose, so a parent at another
                        branch is a legitimate answer and the reader has to be
                        able to tell two people of the same name apart.
                      */}
                      <span className="block truncate text-xs text-muted-foreground">
                        {m.branchName}
                      </span>
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {attach.isError && (
        <p className="text-sm text-[#DC2626]">
          {(attach.error as Error)?.message ?? 'That guardian could not be attached.'}
        </p>
      )}
    </AttachDialogFrame>
  );
}

/**
 * The guardians on a member's record, with the two actions.
 *
 * Rendered only for a protected minor. Guardianship over an adult is not a
 * modelled concept: the attach endpoint refuses it outright, because it would
 * let a safeguarding holder give a third party standing access to an adult
 * member's health record.
 */
export function GuardianLinks({
  memberId,
  memberName,
  canManage,
}: {
  memberId: string;
  memberName: string;
  /** `safeguarding:write` over this member's branch. Reading takes less. */
  canManage: boolean;
}) {
  const guardians = useMemberGuardians(memberId);
  const detach = useDetachGuardian();
  const [attaching, setAttaching] = useState(false);
  const [removing, setRemoving] = useState<MemberGuardianLink | null>(null);

  const links = guardians.data ?? [];

  return (
    <Card>
      <CardContent className="space-y-3 p-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold">Guardians</h3>
            <p className="text-xs text-muted-foreground">
              Adults who hold {memberName}&apos;s record and their health details
            </p>
          </div>
          {canManage && (
            <Button size="sm" variant="outline" onClick={() => setAttaching(true)}>
              <UserPlus className="mr-1.5 h-4 w-4" />
              Attach guardian
            </Button>
          )}
        </div>

        {guardians.isLoading && (
          <div className="space-y-2">
            {Array.from({ length: 2 }).map((_, i) => (
              <div key={i} className="h-10 animate-pulse rounded bg-foreground/5" />
            ))}
          </div>
        )}

        {guardians.isError && (
          <p className="text-sm text-[#DC2626]">
            You don&apos;t have safeguarding access to this member&apos;s guardians
          </p>
        )}

        {!guardians.isLoading && !guardians.isError && links.length === 0 && (
          <p className="rounded border border-dashed p-3 text-sm text-muted-foreground">
            Nobody is recorded as a guardian. If an adult here should hold this record, attach
            them. If the person to ring worships elsewhere, their name and number belong on the
            emergency contact above.
          </p>
        )}

        {links.length > 0 && (
          <ul className="rounded border">
            {links.map((link) => (
              <li key={link.id} className="flex items-center gap-3 px-3 py-2">
                <MemberAvatar
                  photoUrl={link.guardianPhotoUrl}
                  firstName={link.guardianFirstName}
                  lastName={link.guardianLastName}
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium">
                    {link.guardianFirstName} {link.guardianLastName}
                    {link.relationship ? (
                      <span className="font-normal text-muted-foreground">
                        {' '}
                        &middot; {link.relationship}
                      </span>
                    ) : null}
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    {link.guardianBranchName}
                  </p>
                  {/*
                    A live link whose adult has been deactivated. This is what
                    the safeguarding queue reports as "Guardian inactive": the
                    link grants nothing any more because grant resolution
                    requires both sides active, so the child is unreachable
                    through this row and the screen has to say so.
                  */}
                  {!link.guardianIsActive && (
                    <p className="truncate text-xs font-medium text-[#9a6b04] dark:text-[#f8b537]">
                      This member has been deactivated, so this link reaches nobody
                    </p>
                  )}
                </div>
                {canManage && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setRemoving(link)}
                    aria-label={`Remove ${link.guardianFirstName} ${link.guardianLastName} as a guardian`}
                  >
                    Remove
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardContent>

      {attaching && (
        <AttachGuardianDialog
          memberId={memberId}
          memberName={memberName}
          onClose={() => setAttaching(false)}
        />
      )}

      {/*
        Removal REVOKES access rather than tidying a list, so the confirmation
        names the consequence instead of asking "are you sure?". The record of
        who once held this child survives: the link is deactivated, never
        deleted, which is both what makes the revocation work and what a
        safeguarding audit needs.
      */}
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={
          removing
            ? `Remove ${removing.guardianFirstName} ${removing.guardianLastName} as a guardian?`
            : ''
        }
        description={
          removing
            ? `They will lose access to ${memberName}'s record and health details straight away, and ${memberName} will come off their account. It is logged, and ${memberName} goes back on the safeguarding queue if nobody else holds them.`
            : undefined
        }
        confirmLabel="Remove guardian"
        variant="destructive"
        isPending={detach.isPending}
        onConfirm={() => {
          if (!removing) return;
          detach.mutate(
            { memberId, guardianMemberId: removing.guardianMemberId },
            { onSuccess: () => setRemoving(null) },
          );
        }}
      />
    </Card>
  );
}

/**
 * The attach dialog's frame.
 *
 * `ConfirmDialog` takes a title, one line of description and two buttons,
 * which is the wrong shape for a form: the body here holds a search field, a
 * result list and a text input. Rather than widen that component for one
 * caller, this is the same `Dialog` primitives with a body slot.
 */
function AttachDialogFrame({
  title,
  onClose,
  footer,
  children,
}: {
  title: string;
  onClose: () => void;
  footer: ReactNode;
  children: ReactNode;
}) {
  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        <div className="space-y-4">{children}</div>
        <DialogFooter>{footer}</DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
