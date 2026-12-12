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
  TimeSelect,
  StatusText,
} from '@kairos/ui';
import { DateSelect } from '@/components/date-select';
import { MemberAvatar } from '@/components/member-avatar';
import { formatDate, formatShortDateTime } from '@kairos/core';
import {
  useCreateFellowshipFollowup,
  useUpdateFellowshipFollowup,
  useFellowshipFollowups,
  useOverdueFellowshipFollowups,
} from '@/hooks/use-fellowships';
import { ContactMethod, ContactStatus, isAwaitingAction } from '@kairos/types';
import type {
  CreateFellowshipFollowupRequest,
  FellowshipFollowupWithDetails,
  FellowshipMemberWithDetails,
  FollowupMethod,
} from '@kairos/types';
import { useConfirm } from '@/components/confirm-dialog';
import { X } from 'lucide-react';

/** "14:30" from a stored timestamp, for seeding the time pickers on an edit. */
function hhmm(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function todayIso(): string {
  const today = new Date();
  const month = String(today.getMonth() + 1).padStart(2, '0');
  const day = String(today.getDate()).padStart(2, '0');
  return `${today.getFullYear()}-${month}-${day}`;
}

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

interface FollowupFormProps {
  members: FellowshipMemberWithDetails[];
  memberOptions: { value: string; label: string }[];
  defaultMemberId?: string;
  isPending: boolean;
  /**
   * The row being corrected, or undefined to log a new one.
   *
   * Correction is the ONLY way a mistake is fixed now: follow-ups cannot be
   * deleted (12/12/2026) and the Delete control that used to sit on each row
   * was removed in the same change. Seeding every field from the row matters
   * more than it looks — a half-seeded edit form silently blanks whatever it
   * failed to load.
   */
  initial?: FellowshipFollowupWithDetails;
  onCancel?: () => void;
  onSubmit: (memberId: string, data: CreateFellowshipFollowupRequest) => void;
}

// Visit-shape (0046) mirror of the mobile CreateSheet. Top-level Type picker
// (Contact | Visit) swaps the field set. Legacy contactMethod/contactStatus
// stay populated so old readers keep working.
type FollowupTypeChoice = 'contact' | 'visit';
type InterestChoice = 'interested' | 'not_interested' | 'undecided';
type VisitKindChoice = 'in_person' | 'virtual';
type VisitOutcomeChoice = 'present' | 'not_present' | 'rescheduled';

const CONTACT_METHOD_OPTIONS: { value: FollowupMethod; label: string }[] = [
  { value: 'phone_call', label: 'Phone Call' },
  { value: 'text_message', label: 'Text' },
  { value: 'whatsapp', label: 'WhatsApp' },
  { value: 'email', label: 'Email' },
];

function methodToLegacyContactMethod(m: FollowupMethod): ContactMethod {
  switch (m) {
    case 'phone_call':
      return ContactMethod.PhoneCall;
    case 'text_message':
      return ContactMethod.TextMessage;
    case 'whatsapp':
      return ContactMethod.WhatsApp;
    case 'email':
      return ContactMethod.Email;
    case 'in_person':
      return ContactMethod.InPersonVisit;
    case 'virtual':
    case 'other':
    default:
      return ContactMethod.Other;
  }
}

function FollowupForm({
  members,
  memberOptions,
  defaultMemberId,
  isPending,
  initial,
  onCancel,
  onSubmit,
}: FollowupFormProps) {
  const isEdit = initial !== undefined;
  const [memberId, setMemberId] = useState(initial?.memberId ?? defaultMemberId ?? '');
  const [contactedAt, setContactedAt] = useState(
    initial ? new Date(initial.contactedAt).toISOString().slice(0, 10) : todayIso(),
  );
  const [type, setType] = useState<FollowupTypeChoice>(
    initial?.type === 'visit' ? 'visit' : 'contact',
  );

  // Contact state
  const [methods, setMethods] = useState<Set<FollowupMethod>>(
    new Set(initial?.methods ?? []),
  );
  const [contactReached, setContactReached] = useState<boolean | null>(
    initial?.contactReached ?? null,
  );
  const [interestLevel, setInterestLevel] = useState<InterestChoice | null>(
    (initial?.interestLevel as InterestChoice | null) ?? null,
  );

  // Visit state
  const [visitKind, setVisitKind] = useState<VisitKindChoice | null>(
    (initial?.visitKind as VisitKindChoice | null) ?? null,
  );
  const [visitAnnounced, setVisitAnnounced] = useState<boolean | null>(
    initial?.visitAnnounced ?? null,
  );
  const [arrivalTime, setArrivalTime] = useState(hhmm(initial?.visitArrivalAt));
  const [departureTime, setDepartureTime] = useState(hhmm(initial?.visitDepartureAt));
  const [companions, setCompanions] = useState<string[]>(initial?.companionMemberIds ?? []);
  const [companionDraft, setCompanionDraft] = useState('');
  const [visitOutcome, setVisitOutcome] = useState<VisitOutcomeChoice | null>(
    (initial?.visitOutcome as VisitOutcomeChoice | null) ?? null,
  );
  const [welfareConcern, setWelfareConcern] = useState(initial?.welfareConcern ?? false);
  const [safeguardingConcern, setSafeguardingConcern] = useState(
    initial?.safeguardingConcern ?? false,
  );

  // Shared
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [nextFollowUpDate, setNextFollowUpDate] = useState(initial?.nextFollowUpDate ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const companionOptions = useMemo(() => {
    const excluded = new Set<string>([memberId, ...companions]);
    return members
      .filter((m) => !excluded.has(m.memberId))
      .map((m) => ({
        value: m.memberId,
        label: `${m.memberFirstName} ${m.memberLastName}`,
      }));
  }, [members, memberId, companions]);

  const companionNameById = useMemo(() => {
    const map = new Map<string, string>();
    for (const m of members) {
      map.set(m.memberId, `${m.memberFirstName} ${m.memberLastName}`);
    }
    return map;
  }, [members]);

  function toggleMethod(m: FollowupMethod) {
    setMethods((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!memberId) next['member'] = 'Pick a member.';
    if (type === 'contact') {
      if (methods.size === 0) next['methods'] = 'Pick at least one method.';
      if (contactReached === null) next['reached'] = 'Did you reach them?';
    } else {
      if (!visitKind) next['visitKind'] = 'Pick a visit kind.';
      if (visitAnnounced === null) next['announced'] = 'Announced or unannounced?';
      if (!arrivalTime) next['arrival'] = 'Arrival time is required.';
      if (!visitOutcome) next['outcome'] = 'Pick an outcome.';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    if (!validate()) return;

    const payload: CreateFellowshipFollowupRequest = {
      contactedAt: new Date(`${contactedAt}T12:00:00`).toISOString(),
      contactMethod: ContactMethod.Other,
      contactStatus: ContactStatus.Successful,
    };

    if (type === 'contact') {
      const methodList = Array.from(methods);
      const primary = methodList[0]!;
      payload.type = 'contact';
      payload.methods = methodList;
      payload.contactMethod = methodToLegacyContactMethod(primary);
      payload.contactReached = contactReached === true;
      if (contactReached === true && interestLevel) {
        payload.interestLevel = interestLevel;
      }
      if (contactReached === true && interestLevel === 'interested') {
        payload.contactStatus = ContactStatus.Interested;
      } else if (interestLevel === 'not_interested') {
        payload.contactStatus = ContactStatus.NotInterested;
      } else if (contactReached === false) {
        payload.contactStatus = ContactStatus.NoAnswer;
      } else {
        payload.contactStatus = ContactStatus.Successful;
      }
    } else {
      payload.type = 'visit';
      payload.methods = [visitKind === 'virtual' ? 'virtual' : 'in_person'];
      payload.contactMethod = ContactMethod.InPersonVisit;
      payload.visitKind = visitKind!;
      payload.visitAnnounced = visitAnnounced === true;
      payload.visitArrivalAt = new Date(
        `${contactedAt}T${arrivalTime}:00`,
      ).toISOString();
      if (departureTime) {
        payload.visitDepartureAt = new Date(
          `${contactedAt}T${departureTime}:00`,
        ).toISOString();
      }
      payload.visitOutcome = visitOutcome!;
      if (companions.length > 0) payload.companionMemberIds = companions;
      if (visitOutcome === 'present') {
        payload.contactStatus = ContactStatus.Successful;
      } else if (visitOutcome === 'not_present') {
        payload.contactStatus = ContactStatus.NoAnswer;
      } else {
        payload.contactStatus = ContactStatus.CallBackLater;
      }
    }

    // Outside the contact/visit branches: a concern is a property of the
    // follow-up, not of the visit shape. Inside the visit branch, which is
    // where these two lived until 12/12/2026, a disclosure made on a phone
    // call could not be flagged at all.
    //
    // Always sent, never omitted when false, because on a correction an
    // omitted flag means "keep the value I am clearing".
    payload.welfareConcern = welfareConcern;
    payload.safeguardingConcern = safeguardingConcern;

    // Sent even when empty on an edit. The create path could omit a blank
    // field and let the column default apply; a correction that omits one is
    // asking the server to keep the value being corrected.
    if (isEdit || notes.trim()) payload.notes = notes.trim();
    if (isEdit || nextFollowUpDate) payload.nextFollowUpDate = nextFollowUpDate;

    onSubmit(memberId, payload);
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">
          {isEdit ? 'Correct this follow-up' : 'Log Followup'}
        </CardTitle>
      </CardHeader>
      <CardContent>
        <form onSubmit={handleSubmit} className="space-y-5">
          <div className="grid gap-4 md:grid-cols-2">
            <div className="space-y-1">
              <Label htmlFor="fellowship-fu-member">Member *</Label>
              <CustomSelect
                id="fellowship-fu-member"
                value={memberId}
                onValueChange={setMemberId}
                placeholder="Pick a member"
                options={memberOptions}
                disabled={isEdit}
              />
              {isEdit && (
                <p className="text-xs text-muted-foreground">
                  Pointing this record at a different person is not a
                  correction. Log a new follow-up instead.
                </p>
              )}
              {errors['member'] && (
                <p className="text-xs text-destructive">{errors['member']}</p>
              )}
            </div>
            <div className="space-y-1">
              <Label htmlFor="fellowship-fu-contacted">Contacted on *</Label>
              <DateSelect
                id="fellowship-fu-contacted"
                value={contactedAt}
                onChange={setContactedAt}
              />
            </div>
          </div>

          <FieldGroup label="Type">
            <PillRow>
              {(
                [
                  { value: 'contact', label: 'Contact' },
                  { value: 'visit', label: 'Visit' },
                ] as { value: FollowupTypeChoice; label: string }[]
              ).map((opt) => (
                <Pill
                  key={opt.value}
                  active={type === opt.value}
                  onClick={() => {
                    setType(opt.value);
                    setErrors({});
                  }}
                >
                  {opt.label}
                </Pill>
              ))}
            </PillRow>
          </FieldGroup>

          {type === 'contact' ? (
            <>
              <FieldGroup
                label="Methods (pick one or more) *"
                error={errors['methods']}
              >
                <PillRow>
                  {CONTACT_METHOD_OPTIONS.map(({ value, label }) => (
                    <Pill
                      key={value}
                      active={methods.has(value)}
                      onClick={() => toggleMethod(value)}
                    >
                      {label}
                    </Pill>
                  ))}
                </PillRow>
              </FieldGroup>

              <FieldGroup label="Reached them? *" error={errors['reached']}>
                <PillRow>
                  {(
                    [
                      { value: true, label: 'Yes' },
                      { value: false, label: 'No' },
                    ] as { value: boolean; label: string }[]
                  ).map((opt) => (
                    <Pill
                      key={opt.label}
                      active={contactReached === opt.value}
                      onClick={() => {
                        setContactReached(opt.value);
                        if (opt.value === false) setInterestLevel(null);
                      }}
                    >
                      {opt.label}
                    </Pill>
                  ))}
                </PillRow>
              </FieldGroup>

              {contactReached === true && (
                <FieldGroup label="Interest">
                  <PillRow>
                    {(
                      [
                        { value: 'interested', label: 'Interested' },
                        { value: 'not_interested', label: 'Not interested' },
                        { value: 'undecided', label: 'Undecided' },
                      ] as { value: InterestChoice; label: string }[]
                    ).map((opt) => (
                      <Pill
                        key={opt.value}
                        active={interestLevel === opt.value}
                        onClick={() => setInterestLevel(opt.value)}
                      >
                        {opt.label}
                      </Pill>
                    ))}
                  </PillRow>
                </FieldGroup>
              )}
            </>
          ) : (
            <>
              <FieldGroup label="Kind *" error={errors['visitKind']}>
                <PillRow>
                  {(
                    [
                      { value: 'in_person', label: 'In-person' },
                      { value: 'virtual', label: 'Virtual' },
                    ] as { value: VisitKindChoice; label: string }[]
                  ).map((opt) => (
                    <Pill
                      key={opt.value}
                      active={visitKind === opt.value}
                      onClick={() => setVisitKind(opt.value)}
                    >
                      {opt.label}
                    </Pill>
                  ))}
                </PillRow>
              </FieldGroup>

              <FieldGroup label="Announced? *" error={errors['announced']}>
                <PillRow>
                  {(
                    [
                      { value: true, label: 'Announced' },
                      { value: false, label: 'Unannounced' },
                    ] as { value: boolean; label: string }[]
                  ).map((opt) => (
                    <Pill
                      key={opt.label}
                      active={visitAnnounced === opt.value}
                      onClick={() => setVisitAnnounced(opt.value)}
                    >
                      {opt.label}
                    </Pill>
                  ))}
                </PillRow>
              </FieldGroup>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="fellowship-fu-arrival">Arrival time *</Label>
                  <TimeSelect
                    value={arrivalTime}
                    onValueChange={setArrivalTime}
                  />
                  {errors['arrival'] && (
                    <p className="text-xs text-destructive">{errors['arrival']}</p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="fellowship-fu-departure">
                    Departure time (optional)
                  </Label>
                  <TimeSelect
                    value={departureTime}
                    onValueChange={setDepartureTime}
                  />
                </div>
              </div>

              <FieldGroup label="Went with (optional)">
                <div className="flex flex-wrap items-center gap-2">
                  {companions.map((cid) => (
                    <CompanionChip
                      key={cid}
                      label={companionNameById.get(cid) ?? cid.slice(0, 8)}
                      onRemove={() =>
                        setCompanions((prev) => prev.filter((x) => x !== cid))
                      }
                    />
                  ))}
                  <div className="flex items-end gap-2">
                    <CustomSelect
                      size="sm"
                      value={companionDraft}
                      onValueChange={(v) => setCompanionDraft(v)}
                      placeholder="Pick a member"
                      options={companionOptions}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={!companionDraft}
                      onClick={() => {
                        if (!companionDraft) return;
                        setCompanions((prev) =>
                          prev.includes(companionDraft) ? prev : [...prev, companionDraft],
                        );
                        setCompanionDraft('');
                      }}
                    >
                      + Add
                    </Button>
                  </div>
                </div>
              </FieldGroup>

              <FieldGroup label="Outcome *" error={errors['outcome']}>
                <PillRow>
                  {(
                    [
                      { value: 'present', label: 'Present' },
                      { value: 'not_present', label: 'Not present' },
                      { value: 'rescheduled', label: 'Rescheduled' },
                    ] as { value: VisitOutcomeChoice; label: string }[]
                  ).map((opt) => (
                    <Pill
                      key={opt.value}
                      active={visitOutcome === opt.value}
                      onClick={() => setVisitOutcome(opt.value)}
                    >
                      {opt.label}
                    </Pill>
                  ))}
                </PillRow>
              </FieldGroup>
            </>
          )}

          <div className="space-y-1">
            <Label htmlFor="fellowship-fu-notes">Notes</Label>
            <AutoGrowTextarea
              id="fellowship-fu-notes"
              value={notes}
              onChange={setNotes}
              placeholder="What was discussed?"
            />
          </div>

          {/* Concerns belong to the FOLLOW-UP, not to the visit shape. They sat
              inside the `type === 'visit'` branch until 12/12/2026, which
              meant a welfare or safeguarding disclosure made on a phone call
              had nowhere to go: the person taking the call could write it in
              the notes, where nothing reads it, and the /concerns inbox never
              heard. Shown for an unreached contact too — "no answer for three
              weeks and I am worried" is itself a welfare concern. */}
          <div className="space-y-2">
            <CheckboxRow
              id="fellowship-fu-welfare"
              label="Welfare concern noted"
              checked={welfareConcern}
              onToggle={() => setWelfareConcern((v) => !v)}
            />
            <CheckboxRow
              id="fellowship-fu-safeguarding"
              label="Safeguarding matter"
              checked={safeguardingConcern}
              onToggle={() => setSafeguardingConcern((v) => !v)}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="fellowship-fu-next">Next follow-up (optional)</Label>
            <DateSelect
              id="fellowship-fu-next"
              value={nextFollowUpDate}
              onChange={setNextFollowUpDate}
              minDate={todayIso()}
            />
          </div>

          <div className="flex justify-end gap-2">
            {onCancel && (
              <Button type="button" variant="outline" onClick={onCancel} disabled={isPending}>
                Cancel
              </Button>
            )}
            <Button type="submit" disabled={isPending}>
              {isPending ? 'Saving…' : isEdit ? 'Save correction' : 'Save follow-up'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}

// ── Local presentational primitives ─────────────────────────

function FieldGroup({
  label,
  error,
  children,
}: {
  label: string;
  error?: string | null;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs uppercase tracking-wide text-muted-foreground">
        {label}
      </Label>
      {children}
      {error && <p className="text-xs text-destructive">{error}</p>}
    </div>
  );
}

function PillRow({ children }: { children: React.ReactNode }) {
  return <div className="flex flex-wrap gap-2">{children}</div>;
}

function Pill({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={
        'inline-flex items-center rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors ' +
        (active
          ? 'border-[#5D3FD3] bg-[#5D3FD3]/10 text-[#5D3FD3]'
          : 'border-border bg-transparent text-muted-foreground hover:border-[#5D3FD3]/40 hover:text-foreground')
      }
    >
      {children}
    </button>
  );
}

function CheckboxRow({
  id,
  label,
  checked,
  onToggle,
}: {
  id: string;
  label: string;
  checked: boolean;
  onToggle: () => void;
}) {
  return (
    <label
      htmlFor={id}
      className="flex cursor-pointer items-center gap-2.5 rounded-md border border-border/60 bg-transparent px-3 py-2 text-sm transition-colors hover:border-[#5D3FD3]/40"
    >
      <input
        id={id}
        type="checkbox"
        checked={checked}
        onChange={onToggle}
        className="h-4 w-4 accent-[#5D3FD3]"
      />
      <span className="font-medium">{label}</span>
    </label>
  );
}

function CompanionChip({
  label,
  onRemove,
}: {
  label: string;
  onRemove: () => void;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/40 px-2.5 py-1 text-xs font-medium">
      {label}
      <button
        type="button"
        onClick={onRemove}
        className="text-muted-foreground hover:text-destructive"
        aria-label={`Remove ${label}`}
      >
        <X className="h-3 w-3" />
      </button>
    </span>
  );
}

function AutoGrowTextarea({
  id,
  value,
  onChange,
  placeholder,
}: {
  id?: string;
  value: string;
  onChange: (v: string) => void;
  placeholder?: string;
}) {
  return (
    <textarea
      id={id}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      placeholder={placeholder}
      rows={3}
      style={{ fieldSizing: 'content' } as React.CSSProperties}
      className="flex min-h-[76px] max-h-[280px] w-full resize-y overflow-y-auto rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-[#f8b537] disabled:cursor-not-allowed disabled:opacity-50"
    />
  );
}
