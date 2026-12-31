import { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  Modal,
  KeyboardAvoidingView,
  Platform,
  TextInput,
} from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Check, Plus, X } from 'lucide-react-native';
import {
  Avatar,
  Button,
  Chip,
  ChipRow,
  DatePicker,
  EmptyState,
  TimePicker,
  radii,
  spacing,
  typography,
  useThemedStyles,
  useColors,
  type ThemeColors,
} from '@kairos/ui-native';
import type {
  CreateFellowshipFollowupRequest,
  FellowshipMemberWithDetails,
  FollowupMethod,
} from '@kairos/types';
import { ContactMethod, ContactStatus } from '@kairos/types';
import { api } from '@/lib/api-client';
import { alert } from '@/lib/alert';
import { MemberPickerSheet } from '@/components/member-picker-sheet';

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

/**
 * Enough of a member row to list and pick one.
 *
 * Declared structurally rather than as a fellowship member, because the
 * fellowship and department rows carry different ids and this reads only the
 * four fields they share.
 */
export interface PickableMember {
  id: string;
  memberId: string;
  memberFirstName: string;
  memberLastName: string;
  memberPhotoUrl?: string | null;
}

/**
 * The one follow-up sheet on mobile.
 *
 * It was the same ~430 lines twice over, on the fellowship followups screen
 * and the department one, differing only in the id prop's name and which api
 * method the mutation called. Logging from a member's page would have made it
 * three.
 */
export interface FollowupCreateSheetProps {
  /** The branch whose members can be picked as companions on a visit. */
  branchId: string;
  /** The subject. Fixed: whatever opens this sheet already knows who. */
  member: { memberId: string; memberName: string };
  /** Rendered at the top of the sheet. The member's page puts a picker here. */
  contextField?: React.ReactNode;
  /** Where the payload goes. A rejection surfaces its message in the sheet. */
  onSubmit: (payload: CreateFellowshipFollowupRequest) => Promise<unknown>;
  onClose: () => void;
  onDone: () => void;
}

export function FollowupCreateSheet({
  branchId,
  member,
  contextField,
  onSubmit,
  onClose,
  onDone,
}: FollowupCreateSheetProps) {
  const styles = useThemedStyles(makeStyles);
  const [contactedAt, setContactedAt] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [type, setType] = useState<FollowupTypeChoice>('contact');

  // Contact state
  const [methods, setMethods] = useState<Set<FollowupMethod>>(new Set());
  const [contactReached, setContactReached] = useState<boolean | null>(null);
  const [interestLevel, setInterestLevel] = useState<InterestChoice | null>(null);

  // Visit state
  const [visitKind, setVisitKind] = useState<VisitKindChoice | null>(null);
  const [visitAnnounced, setVisitAnnounced] = useState<boolean | null>(null);
  const [arrivalTime, setArrivalTime] = useState('');
  const [departureTime, setDepartureTime] = useState('');
  const [companions, setCompanions] = useState<string[]>([]);
  const [companionPickerOpen, setCompanionPickerOpen] = useState(false);
  const [visitOutcome, setVisitOutcome] = useState<VisitOutcomeChoice | null>(null);
  const [welfareConcern, setWelfareConcern] = useState(false);
  const [safeguardingConcern, setSafeguardingConcern] = useState(false);

  // Shared
  const [notes, setNotes] = useState('');
  const [nextDate, setNextDate] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  function validate(): boolean {
    const next: Record<string, string> = {};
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

  const mutate = useMutation({
    mutationFn: async () => {
      const payload: CreateFellowshipFollowupRequest = {
        contactedAt: new Date(`${contactedAt}T12:00:00`).toISOString(),
        // populated below per-type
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
        // Legacy status derivation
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
        payload.contactMethod = ContactMethod.InPersonVisit; // legacy label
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
        // Legacy status derivation
        if (visitOutcome === 'present') {
          payload.contactStatus = ContactStatus.Successful;
        } else if (visitOutcome === 'not_present') {
          payload.contactStatus = ContactStatus.NoAnswer;
        } else {
          payload.contactStatus = ContactStatus.CallBackLater;
        }
      }

      // Outside the contact/visit branches: a concern is a property of the
      // follow-up, not of the visit shape.
      payload.welfareConcern = welfareConcern;
      payload.safeguardingConcern = safeguardingConcern;

      if (notes.trim()) payload.notes = notes.trim();
      if (nextDate) payload.nextFollowUpDate = nextDate;
      // The sheet does not know the route. The caller decides where this
      // goes, which is what lets the member's page offer all three contexts
      // from one sheet.
      return onSubmit(payload);
    },
    onSuccess: onDone,
    onError: (e) =>
      alert.info('Could not save', e instanceof Error ? e.message : 'Please try again.'),
  });

  function handleSave() {
    if (!validate()) return;
    mutate.mutate();
  }

  function toggleMethod(m: FollowupMethod) {
    setMethods((prev) => {
      const next = new Set(prev);
      if (next.has(m)) next.delete(m);
      else next.add(m);
      return next;
    });
  }

  const excludeCompanions = useMemo(
    () => new Set<string>([member.memberId, ...companions]),
    [member.memberId, companions],
  );

  return (
    <>
      <SheetShell open title={`Follow-up · ${member.memberName}`} onClose={onClose}>
        {/*
          On a member's own page this carries the CONTEXT: pastoral, their
          fellowship or their department. The logger declares it every time
          (09/12/2026), because the resulting records are visible to different
          people. Inside a fellowship or department screen the route already
          says the context, so nothing is passed and nothing renders.
        */}
        {contextField}

        <DatePicker
          label="Contacted on"
          value={contactedAt}
          onChange={setContactedAt}
        />

        <View style={{ gap: 4 }}>
          <Text style={styles.fieldLabel}>Type</Text>
          <ChipRow>
            {(['contact', 'visit'] as FollowupTypeChoice[]).map((t) => {
              const active = t === type;
              return (
                <Chip
                  key={t}
                  label={t === 'contact' ? 'Contact' : 'Visit'}
                  selected={active}
                  onPress={() => {
                    setType(t);
                    setErrors({});
                  }}
                />
              );
            })}
          </ChipRow>
        </View>

        {type === 'contact' ? (
          <>
            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Methods (pick one or more)</Text>
              <ChipRow>
                {CONTACT_METHOD_OPTIONS.map(({ value, label }) => {
                  const active = methods.has(value);
                  return (
                    <Chip
                      key={value}
                      label={label}
                      selected={active}
                      onPress={() => toggleMethod(value)}
                    />
                  );
                })}
              </ChipRow>
              {errors['methods'] ? (
                <Text style={styles.errorLine}>{errors['methods']}</Text>
              ) : null}
            </View>

            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Reached them?</Text>
              <ChipRow>
                {(
                  [
                    { value: true, label: 'Yes' },
                    { value: false, label: 'No' },
                  ] as { value: boolean; label: string }[]
                ).map(({ value, label }) => {
                  const active = contactReached === value;
                  return (
                    <Chip
                      key={label}
                      label={label}
                      selected={active}
                      onPress={() => {
                        setContactReached(value);
                        if (value === false) setInterestLevel(null);
                      }}
                    />
                  );
                })}
              </ChipRow>
              {errors['reached'] ? (
                <Text style={styles.errorLine}>{errors['reached']}</Text>
              ) : null}
            </View>

            {contactReached === true ? (
              <View style={{ gap: 4 }}>
                <Text style={styles.fieldLabel}>Interest</Text>
                <ChipRow>
                  {(
                    [
                      { value: 'interested', label: 'Interested' },
                      { value: 'not_interested', label: 'Not interested' },
                      { value: 'undecided', label: 'Undecided' },
                    ] as { value: InterestChoice; label: string }[]
                  ).map(({ value, label }) => {
                    const active = interestLevel === value;
                    return (
                      <Chip
                        key={value}
                        label={label}
                        selected={active}
                        onPress={() => setInterestLevel(value)}
                      />
                    );
                  })}
                </ChipRow>
              </View>
            ) : null}
          </>
        ) : (
          <>
            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Kind</Text>
              <ChipRow>
                {(
                  [
                    { value: 'in_person', label: 'In-person' },
                    { value: 'virtual', label: 'Virtual' },
                  ] as { value: VisitKindChoice; label: string }[]
                ).map(({ value, label }) => {
                  const active = visitKind === value;
                  return (
                    <Chip
                      key={value}
                      label={label}
                      selected={active}
                      onPress={() => setVisitKind(value)}
                    />
                  );
                })}
              </ChipRow>
              {errors['visitKind'] ? (
                <Text style={styles.errorLine}>{errors['visitKind']}</Text>
              ) : null}
            </View>

            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Announced?</Text>
              <ChipRow>
                {(
                  [
                    { value: true, label: 'Announced' },
                    { value: false, label: 'Unannounced' },
                  ] as { value: boolean; label: string }[]
                ).map(({ value, label }) => {
                  const active = visitAnnounced === value;
                  return (
                    <Chip
                      key={label}
                      label={label}
                      selected={active}
                      onPress={() => setVisitAnnounced(value)}
                    />
                  );
                })}
              </ChipRow>
              {errors['announced'] ? (
                <Text style={styles.errorLine}>{errors['announced']}</Text>
              ) : null}
            </View>

            <View style={{ gap: 4 }}>
              <TimePicker
                label="Arrival time"
                value={arrivalTime}
                onChange={setArrivalTime}
                error={errors['arrival'] ?? null}
              />
            </View>

            <TimePicker
              label="Departure time (optional)"
              value={departureTime}
              onChange={setDepartureTime}
            />

            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Went with (optional)</Text>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={styles.companionRow}
              >
                {companions.map((cid) => (
                  <CompanionChip
                    key={cid}
                    memberId={cid}
                    onRemove={() =>
                      setCompanions((prev) => prev.filter((x) => x !== cid))
                    }
                  />
                ))}
                <Pressable
                  onPress={() => setCompanionPickerOpen(true)}
                  style={styles.companionAddBtn}
                >
                  <Plus color="#ffffff" size={12} strokeWidth={2} />
                  <Text style={styles.companionAddLabel}>Add companion</Text>
                </Pressable>
              </ScrollView>
            </View>

            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Outcome</Text>
              <ChipRow>
                {(
                  [
                    { value: 'present', label: 'Present' },
                    { value: 'not_present', label: 'Not present' },
                    { value: 'rescheduled', label: 'Rescheduled' },
                  ] as { value: VisitOutcomeChoice; label: string }[]
                ).map(({ value, label }) => {
                  const active = visitOutcome === value;
                  return (
                    <Chip
                      key={value}
                      label={label}
                      selected={active}
                      onPress={() => setVisitOutcome(value)}
                    />
                  );
                })}
              </ChipRow>
              {errors['outcome'] ? (
                <Text style={styles.errorLine}>{errors['outcome']}</Text>
              ) : null}
            </View>
          </>
        )}

        <View style={{ gap: 4 }}>
          <Text style={styles.fieldLabel}>Notes</Text>
          <AutoGrowTextarea
            value={notes}
            onChangeText={setNotes}
            placeholder="What was discussed?"
          />
        </View>

        {/* Concerns belong to the FOLLOW-UP, not to the visit shape. These sat
            inside the visit branch until 12/12/2026, which meant a welfare or
            safeguarding disclosure made on a phone call had nowhere to go, and
            a phone is where most calls get logged. Shown for an unreached
            contact too: "no answer for three weeks and I am worried" is itself
            a welfare concern. */}
        <CheckboxRow
          label="Welfare concern noted"
          value={welfareConcern}
          onToggle={() => setWelfareConcern((v) => !v)}
        />
        <CheckboxRow
          label="Safeguarding matter"
          value={safeguardingConcern}
          onToggle={() => setSafeguardingConcern((v) => !v)}
        />

        <DatePicker
          label="Next follow-up (optional)"
          value={nextDate}
          onChange={setNextDate}
        />

        <Button
          label={mutate.isPending ? 'Saving…' : 'Save follow-up'}
          size="lg"
          fullWidth
          loading={mutate.isPending}
          onPress={handleSave}
        />
      </SheetShell>

      <MemberPickerSheet
        open={companionPickerOpen}
        onClose={() => setCompanionPickerOpen(false)}
        branchId={branchId}
        excludeMemberIds={excludeCompanions}
        onPick={(memberId) => {
          setCompanions((prev) => (prev.includes(memberId) ? prev : [...prev, memberId]));
          setCompanionPickerOpen(false);
        }}
        title="Add companion"
        subtitle="Who came along on the visit?"
      />
    </>
  );
}

// ── Local helper components ─────────────────────────────────


function AutoGrowTextarea({
  value,
  onChangeText,
  placeholder,
}: {
  value: string;
  onChangeText: (s: string) => void;
  placeholder?: string;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const [height, setHeight] = useState(80);
  return (
    <TextInput
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      placeholderTextColor={c.inkFaded}
      multiline
      scrollEnabled
      textAlignVertical="top"
      onContentSizeChange={(e) => {
        const h = Math.max(80, Math.min(280, e.nativeEvent.contentSize.height + 12));
        setHeight(h);
      }}
      style={[styles.textarea, { height, maxHeight: 280 }]}
    />
  );
}

function CheckboxRow({
  label,
  value,
  onToggle,
}: {
  label: string;
  value: boolean;
  onToggle: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Pressable onPress={onToggle} style={styles.checkboxRow}>
      <View style={[styles.checkboxBox, value && styles.checkboxBoxChecked]}>
        {value ? <Check color="#ffffff" size={12} strokeWidth={2.5} /> : null}
      </View>
      <Text style={styles.checkboxLabel}>{label}</Text>
    </Pressable>
  );
}

function CompanionChip({
  memberId,
  onRemove,
}: {
  memberId: string;
  onRemove: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const q = useQuery({
    queryKey: ['members', memberId],
    queryFn: async () => (await api.members.get(memberId)).data ?? null,
  });
  const name = q.data
    ? `${q.data.firstName} ${q.data.lastName}`
    : '…';
  return (
    <View style={styles.companionChip}>
      <Text style={styles.companionChipLabel}>{name}</Text>
      <Pressable onPress={onRemove} hitSlop={6}>
        <X color={c.inkMuted} size={12} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

/** Who to log against. Shared with the screens, which open it from a button. */
export function MemberPickSheet<M extends PickableMember>({
  open,
  members,
  onClose,
  onPick,
}: {
  open: boolean;
  members: M[];
  onClose: () => void;
  onPick: (m: M) => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <SheetShell open={open} title="Which member?" onClose={onClose}>
      {members.length === 0 ? (
        // Deliberately not "in this fellowship": the same sheet lists a
        // department's members and a branch's.
        <EmptyState message="Nobody to pick yet." />
      ) : (
        members.map((m) => (
          <Pressable key={m.id} style={styles.pickRow} onPress={() => onPick(m)}>
            <Avatar
              size="sm"
              photoUrl={m.memberPhotoUrl ?? undefined}
              firstName={m.memberFirstName}
              lastName={m.memberLastName}
            />
            <Text style={styles.pickLabel}>
              {m.memberFirstName} {m.memberLastName}
            </Text>
            <Check color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
          </Pressable>
        ))
      )}
    </SheetShell>
  );
}

function SheetShell({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable style={styles.backdrop} onPress={onClose}>
          <Pressable style={styles.sheet} onPress={(e) => e.stopPropagation()}>
            <View style={styles.sheetHandle} />
            <Text style={styles.sheetTitle}>{title}</Text>
            <ScrollView keyboardShouldPersistTaps="handled" style={{ maxHeight: 480 }}>
              <View style={{ gap: spacing.md }}>{children}</View>
            </ScrollView>
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}


function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    fieldLabel: { ...typography.eyebrow, color: c.ink, opacity: 0.6 },
    errorLine: { ...typography.meta, color: c.danger, marginTop: 4 },
    textarea: {
      ...typography.body,
      color: c.ink,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      minHeight: 80,
    },
    checkboxRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    checkboxBox: {
      width: 20,
      height: 20,
      borderRadius: 4,
      borderWidth: 1.5,
      borderColor: c.divider,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.card,
    },
    checkboxBoxChecked: {
      backgroundColor: c.primary,
      borderColor: c.primary,
    },
    checkboxLabel: {
      ...typography.body,
      color: c.ink,
      flex: 1,
    },
    companionRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingVertical: 2,
    },
    companionChip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 6,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radii.pill,
      backgroundColor: c.subtle,
      borderWidth: 1,
      borderColor: c.border,
    },
    companionChipLabel: { ...typography.meta, color: c.ink, fontWeight: '600' },
    companionAddBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 4,
      backgroundColor: c.primary,
      paddingHorizontal: spacing.sm,
      paddingVertical: 6,
      borderRadius: radii.pill,
    },
    companionAddLabel: { ...typography.meta, color: '#ffffff', fontWeight: '700' },
    backdrop: {
      flex: 1,
      backgroundColor: 'rgba(0,0,0,0.4)',
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      padding: spacing.lg,
      gap: spacing.md,
    },
    sheetHandle: {
      alignSelf: 'center',
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.inkGhost,
    },
    sheetTitle: { ...typography.cardTitle, color: c.ink },
    pickRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
    },
    pickLabel: { ...typography.body, color: c.ink, flex: 1, fontWeight: '600' },
  });
}
