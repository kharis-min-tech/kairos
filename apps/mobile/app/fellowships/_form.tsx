import { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';

import {
  AddressAutofillInput,
  Button,
  Card,
  Input,
  TimePicker,
  Select,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import type { CreateFellowshipRequest, FellowshipType } from '@kairos/types';
import { FellowshipType as FellowshipTypeEnum } from '@kairos/types';
import { api } from '@/lib/api-client';
import { mapboxPublicToken } from '@/lib/config';

const DAY_OPTIONS = [
  'Sunday',
  'Monday',
  'Tuesday',
  'Wednesday',
  'Thursday',
  'Friday',
  'Saturday',
] as const;

const SCHEDULE_OPTIONS = ['Weekly', 'Fortnightly', 'Monthly'] as const;

// Built once at module scope: these sets are fixed, and a fresh array per
// render would hand each `Select` a new `options` identity on every keystroke
// elsewhere in the form.
const DAY_PICKER_OPTIONS = DAY_OPTIONS.map((day) => ({ id: day, label: day }));
const SCHEDULE_PICKER_OPTIONS = SCHEDULE_OPTIONS.map((s) => ({ id: s, label: s }));
const TYPE_PICKER_OPTIONS = Object.values(FellowshipTypeEnum).map((t) => ({ id: t, label: t }));

export interface FellowshipFormValues {
  fellowshipName: string;
  branchId: string;
  fellowshipType: FellowshipType | '';
  description: string;
  meetingDay: string;
  meetingTime: string;
  meetingSchedule: string;
  address: string;
  city: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
}

export const EMPTY_FELLOWSHIP_FORM: FellowshipFormValues = {
  fellowshipName: '',
  branchId: '',
  fellowshipType: '',
  description: '',
  meetingDay: '',
  meetingTime: '',
  meetingSchedule: '',
  address: '',
  city: '',
  postalCode: '',
  latitude: null,
  longitude: null,
};

interface FellowshipFormProps {
  initial?: Partial<FellowshipFormValues>;
  submitLabel: string;
  submitPendingLabel?: string;
  submitting: boolean;
  serverError?: string | null;
  onSubmit: (payload: CreateFellowshipRequest) => void | Promise<void>;
  /** Optional footer content — e.g. a destructive Delete row on the edit form. */
  footer?: React.ReactNode;
  /**
   * Shows the branch as read-only instead of a picker. Set on the edit form: a
   * fellowship cannot change branch (it is a group of people who meet in one
   * place), and the API refuses a differing `branchId` outright, so a picker
   * here would offer a choice nobody can take.
   */
  branchLocked?: boolean;
}

export function FellowshipForm({
  initial,
  submitLabel,
  submitPendingLabel,
  submitting,
  serverError,
  onSubmit,
  footer,
  branchLocked = false,
}: FellowshipFormProps) {
  const styles = useThemedStyles(makeStyles);
  const branches = useQuery({
    queryKey: ['branches', 'writable'],
    queryFn: async () => (await api.branches.listWritable()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });

  const [name, setName] = useState(initial?.fellowshipName ?? '');
  const [branchId, setBranchId] = useState(initial?.branchId ?? '');
  const [fellowshipType, setFellowshipType] = useState<FellowshipType | ''>(
    initial?.fellowshipType ?? '',
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [meetingDay, setMeetingDay] = useState(initial?.meetingDay ?? '');
  const [meetingTime, setMeetingTime] = useState(initial?.meetingTime ?? '');
  const [meetingSchedule, setMeetingSchedule] = useState(initial?.meetingSchedule ?? '');
  const [address, setAddress] = useState(initial?.address ?? '');
  const [city, setCity] = useState(initial?.city ?? '');
  const [postalCode, setPostalCode] = useState(initial?.postalCode ?? '');
  const [latitude, setLatitude] = useState<number | null>(initial?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(initial?.longitude ?? null);
  const [errors, setErrors] = useState<Record<string, string>>({});

  const branchOptions = useMemo(
    () => (branches.data ?? []).map((b) => ({ id: b.id, label: b.branchName })),
    [branches.data],
  );

  // Still needed for the locked case, which renders the name as plain text
  // rather than a field: a fellowship cannot be moved to another branch, so
  // there is nothing to pick.
  const branchLabel = useMemo(
    () => branchOptions.find((b) => b.id === branchId)?.label ?? '',
    [branchOptions, branchId],
  );

  function clearError(key: string) {
    setErrors((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!name.trim()) next['name'] = 'Fellowship name is required';
    if (!branchId) next['branchId'] = 'Choose a branch';
    if (!fellowshipType) next['fellowshipType'] = 'Choose a type';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit() {
    if (!validate()) return;
    const payload: CreateFellowshipRequest = {
      fellowshipName: name.trim(),
      branchId,
      fellowshipType: fellowshipType as string,
    };
    if (description.trim()) payload.description = description.trim();
    if (meetingDay) payload.meetingDay = meetingDay;
    if (meetingTime.trim()) payload.meetingTime = meetingTime.trim();
    if (meetingSchedule) payload.meetingSchedule = meetingSchedule;
    if (address.trim()) payload.address = address.trim();
    if (city.trim()) payload.city = city.trim();
    if (postalCode.trim()) payload.postalCode = postalCode.trim();
    if (latitude != null) payload.latitude = latitude;
    if (longitude != null) payload.longitude = longitude;
    void onSubmit(payload);
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>DETAILS</Text>

          <FieldLabel label="Fellowship name" required />
          <Input
            value={name}
            onChangeText={(v) => {
              setName(v);
              clearError('name');
            }}
            placeholder="e.g. Central K-Group"
            autoCapitalize="words"
            error={errors['name']}
          />

          <FieldLabel label="Branch" required={!branchLocked} />
          {branchLocked ? (
            <>
              <Text style={styles.readOnlyValue}>{branchLabel || 'Unknown branch'}</Text>
              <Text style={styles.hint}>
                A fellowship cannot be moved to another branch. Close this one and create a new
                fellowship in the other branch.
              </Text>
            </>
          ) : (
            <Select
              value={branchId || null}
              options={branchOptions}
              onChange={(id) => {
                setBranchId(id);
                clearError('branchId');
              }}
              placeholder="Choose a branch"
              sheetTitle="Branch"
              searchable
              searchPlaceholder="Search branches"
              loading={branches.isLoading}
              error={errors['branchId']}
              testID="fellowship-branch"
            />
          )}

          <FieldLabel label="Type" required />
          <Select
            value={fellowshipType || null}
            options={TYPE_PICKER_OPTIONS}
            onChange={(type) => {
              setFellowshipType(type as FellowshipType);
              clearError('fellowshipType');
            }}
            placeholder="Choose a fellowship type"
            sheetTitle="Fellowship type"
            error={errors['fellowshipType']}
            testID="fellowship-type"
          />

          <FieldLabel label="Description" />
          <Input
            value={description}
            onChangeText={setDescription}
            placeholder="Short description shown on the fellowship page"
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            containerStyle={{ minHeight: 80 }}
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>MEETING</Text>

          <FieldLabel label="Meeting day" />
          <Select
            value={meetingDay || null}
            options={DAY_PICKER_OPTIONS}
            onChange={setMeetingDay}
            placeholder="Choose a day"
            sheetTitle="Meeting day"
            testID="fellowship-day"
          />

          <FieldLabel label="Meeting time" />
          <TimePicker
            value={meetingTime}
            onChange={setMeetingTime}
            minuteInterval={5}
          />

          <FieldLabel label="Schedule" />
          <Select
            value={meetingSchedule || null}
            options={SCHEDULE_PICKER_OPTIONS}
            onChange={setMeetingSchedule}
            placeholder="Choose a cadence"
            sheetTitle="Schedule"
            testID="fellowship-schedule"
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>MEETING LOCATION</Text>
          <Text style={styles.hint}>
            Optional. Leave blank if the fellowship meets at the parent branch.
            Set it for K-Groups or off-site fellowships so they land on the map.
          </Text>
          <AddressAutofillInput
            accessToken={mapboxPublicToken}
            value={{
              line1: address,
              city,
              postalCode,
              latitude: latitude ?? undefined,
              longitude: longitude ?? undefined,
            }}
            onChange={(v) => {
              setAddress(v.line1);
              setCity(v.city);
              setPostalCode(v.postalCode);
              if (typeof v.latitude === 'number') setLatitude(v.latitude);
              if (typeof v.longitude === 'number') setLongitude(v.longitude);
            }}
          />
        </Card>

        {serverError ? <Text style={styles.errorLine}>{serverError}</Text> : null}

        <Button
          label={submitting ? submitPendingLabel ?? 'Saving…' : submitLabel}
          variant="primary"
          size="lg"
          fullWidth
          loading={submitting}
          onPress={handleSubmit}
        />

        {footer}
      </ScrollView>

    </KeyboardAvoidingView>
  );
}

function FieldLabel({ label, required }: { label: string; required?: boolean }) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.fieldLabelRow}>
      <Text style={styles.fieldLabel}>{label}</Text>
      {required ? <Text style={styles.requiredMark}>*</Text> : null}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  container: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.lg,
  },
  sectionEyebrow: {
    ...typography.eyebrow,
    color: c.inkMuted,
  },
  fieldLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  fieldLabel: {
    ...typography.eyebrow,
    color: c.ink,
    opacity: 0.6,
  },
  requiredMark: {
    ...typography.eyebrow,
    color: c.danger,
  },
  // Same frame as `pickerField` but muted and inert, so a locked field reads
  // as "this is the value" rather than as a control that failed to respond.
  readOnlyValue: {
    ...typography.body,
    color: c.ink,
    backgroundColor: c.subtle,
    borderWidth: 1,
    borderColor: c.border,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    minHeight: 44,
  },
  errorLine: {
    ...typography.meta,
    color: c.danger,
  },
  hint: {
    ...typography.meta,
    color: c.inkFaded,
    lineHeight: 16,
  },
});
}

