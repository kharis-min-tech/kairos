import { useMemo, useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react-native';
import {
  AddressAutofillInput,
  Button,
  Card,
  DatePicker,
  EmptyState,
  Input,
  TimePicker,
  Select,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import {
  BranchType as BranchTypeEnum,
  BranchTypeLabel,
  type BranchType,
  type CreateBranchRequest,
  type ServiceSchedule,
  type UpdateBranchRequest,
} from '@kairos/types';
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
// Built once: seven fixed days, and a fresh array per render would hand every
// schedule row's `Select` a new `options` identity on each keystroke.
const DAY_PICKER_OPTIONS = DAY_OPTIONS.map((day) => ({ id: day, label: day }));

export interface BranchFormValues {
  branchName: string;
  regionId: string;
  branchType: BranchType;
  address: string;
  city: string;
  postalCode: string;
  latitude: number | null;
  longitude: number | null;
  phone: string;
  email: string;
  establishedDate: string;
  serviceSchedule: ServiceSchedule[];
}

interface BranchFormProps {
  mode: 'create' | 'edit';
  initial?: Partial<BranchFormValues>;
  submitLabel: string;
  submitPendingLabel?: string;
  submitting: boolean;
  serverError?: string | null;
  onSubmit: (
    payload: CreateBranchRequest | UpdateBranchRequest,
  ) => void | Promise<void>;
  footer?: React.ReactNode;
}

export function BranchForm({
  mode,
  initial,
  submitLabel,
  submitPendingLabel,
  submitting,
  serverError,
  onSubmit,
  footer,
}: BranchFormProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const regions = useQuery({
    queryKey: ['regions', 'list'],
    queryFn: async () => (await api.regions.list()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });

  const [branchName, setBranchName] = useState(initial?.branchName ?? '');
  const [regionId, setRegionId] = useState(initial?.regionId ?? '');
  const [branchType, setBranchType] = useState<BranchType>(
    initial?.branchType ?? BranchTypeEnum.Main,
  );
  const [address, setAddress] = useState(initial?.address ?? '');
  const [city, setCity] = useState(initial?.city ?? '');
  const [postalCode, setPostalCode] = useState(initial?.postalCode ?? '');
  const [latitude, setLatitude] = useState<number | null>(initial?.latitude ?? null);
  const [longitude, setLongitude] = useState<number | null>(initial?.longitude ?? null);
  const [phone, setPhone] = useState(initial?.phone ?? '');
  const [email, setEmail] = useState(initial?.email ?? '');
  const [establishedDate, setEstablishedDate] = useState(
    initial?.establishedDate ?? '',
  );
  const [serviceSchedule, setServiceSchedule] = useState<ServiceSchedule[]>(
    initial?.serviceSchedule ?? [],
  );
  const [errors, setErrors] = useState<Record<string, string>>({});

  const regionOptions = useMemo(
    () => (regions.data ?? []).map((r) => ({ id: r.id, label: r.regionName })),
    [regions.data],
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
    if (!branchName.trim()) next['branchName'] = 'Branch name is required';
    if (!regionId) next['regionId'] = 'Choose a region';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit() {
    if (!validate()) return;
    const shared = {
      branchName: branchName.trim(),
      regionId,
      branchType,
      ...(address.trim() ? { address: address.trim() } : {}),
      ...(city.trim() ? { city: city.trim() } : {}),
      ...(postalCode.trim() ? { postalCode: postalCode.trim() } : {}),
      ...(latitude != null ? { latitude } : {}),
      ...(longitude != null ? { longitude } : {}),
      ...(phone.trim() ? { phone: phone.trim() } : {}),
      ...(email.trim() ? { email: email.trim() } : {}),
      ...(establishedDate.trim() ? { establishedDate: establishedDate.trim() } : {}),
      ...(serviceSchedule.length > 0 ? { serviceSchedule } : {}),
    };
    void onSubmit(shared);
  }

  function addServiceRow() {
    setServiceSchedule((p) => [...p, { day: 'Sunday', time: '09:00', type: 'Sunday Service' }]);
  }

  function updateServiceRow(index: number, patch: Partial<ServiceSchedule>) {
    setServiceSchedule((p) => p.map((row, i) => (i === index ? { ...row, ...patch } : row)));
  }

  function removeServiceRow(index: number) {
    setServiceSchedule((p) => p.filter((_, i) => i !== index));
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>BRANCH</Text>

          <FieldLabel label="Branch name" required />
          <Input
            value={branchName}
            onChangeText={(v) => {
              setBranchName(v);
              clearError('branchName');
            }}
            placeholder="e.g. Kharis Accra"
            autoCapitalize="words"
            error={errors['branchName']}
          />

          <FieldLabel label="Region" required />
          <Select
            value={regionId || null}
            options={regionOptions}
            onChange={(id) => {
              setRegionId(id);
              clearError('regionId');
            }}
            placeholder="Choose a region"
            sheetTitle="Region"
            searchable
            searchPlaceholder="Search regions"
            loading={regions.isLoading}
            error={errors['regionId']}
            testID="branch-region"
          />

          <FieldLabel label="Type" />
          <View style={styles.radioRow}>
            {Object.values(BranchTypeEnum).map((t) => {
              const active = branchType === t;
              return (
                <Pressable
                  key={t}
                  onPress={() => setBranchType(t)}
                  style={[styles.radioChip, active && styles.radioChipActive]}
                >
                  <Text
                    style={[styles.radioChipLabel, active && styles.radioChipLabelActive]}
                  >
                    {BranchTypeLabel[t]}
                  </Text>
                </Pressable>
              );
            })}
          </View>

          <DatePicker
            label="Established date"
            value={establishedDate}
            onChange={setEstablishedDate}
            maximumDate={new Date()}
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>ADDRESS &amp; CONTACT</Text>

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

          <FieldLabel label="Phone" />
          <Input
            value={phone}
            onChangeText={setPhone}
            keyboardType="phone-pad"
            autoCapitalize="none"
            autoCorrect={false}
          />

          <FieldLabel label="Email" />
          <Input
            value={email}
            onChangeText={setEmail}
            keyboardType="email-address"
            autoCapitalize="none"
            autoCorrect={false}
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.sm }}>
          <View style={styles.scheduleHeader}>
            <Text style={styles.sectionEyebrow}>SERVICE SCHEDULE</Text>
            <Pressable
              onPress={addServiceRow}
              style={styles.addRowBtn}
              hitSlop={6}
              accessibilityLabel="Add service"
            >
              <Plus color={c.primary} size={16} strokeWidth={1.5} />
            </Pressable>
          </View>
          {serviceSchedule.length === 0 ? (
            <EmptyState message="No services scheduled. Tap + to add a weekly service." />
          ) : (
            serviceSchedule.map((row, idx) => (
              <View key={idx} style={styles.scheduleRow}>
                <View style={styles.scheduleFields}>
                  <View style={{ flex: 1 }}>
                    <FieldLabel label="Day" />
                    <Select
                      value={row.day || null}
                      options={DAY_PICKER_OPTIONS}
                      onChange={(day) => updateServiceRow(idx, { day })}
                      placeholder="Day"
                      sheetTitle="Meeting day"
                      testID={`service-day-${idx}`}
                    />
                  </View>
                  <View style={{ flex: 1 }}>
                    <FieldLabel label="Time" />
                    <TimePicker
                      value={row.time}
                      onChange={(v) => updateServiceRow(idx, { time: v })}
                      minuteInterval={5}
                    />
                  </View>
                </View>
                <FieldLabel label="Type" />
                <Input
                  value={row.type}
                  onChangeText={(v) => updateServiceRow(idx, { type: v })}
                  placeholder="e.g. Sunday Service, Prayer meeting"
                  autoCapitalize="words"
                />
                <Pressable
                  onPress={() => removeServiceRow(idx)}
                  style={styles.removeRowBtn}
                  hitSlop={4}
                >
                  <Trash2 color={c.danger} size={14} strokeWidth={1.5} />
                  <Text style={styles.removeRowLabel}>Remove service</Text>
                </Pressable>
              </View>
            ))
          )}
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


      {/* Guard the mode-narrowing here so a future contributor doesn't lose
          the fact that create+edit accept the SAME payload shape. */}
      <ModeNoop mode={mode} />
    </KeyboardAvoidingView>
  );
}

function ModeNoop(_: { mode: 'create' | 'edit' }) {
  return null;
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
  radioRow: {
    flexDirection: 'row',
    gap: spacing.xs,
    flexWrap: 'wrap',
  },
  radioChip: {
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1.5,
    borderColor: c.border,
    backgroundColor: c.card,
  },
  radioChipActive: {
    borderColor: c.primary,
    backgroundColor: 'rgba(93,63,211,0.08)',
  },
  radioChipLabel: {
    ...typography.body,
    color: c.ink,
    fontWeight: '500',
    fontSize: 13,
  },
  radioChipLabelActive: {
    color: c.primary,
    fontWeight: '700',
  },
  scheduleHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  addRowBtn: {
    width: 28,
    height: 28,
    borderRadius: radii.sm,
    backgroundColor: 'rgba(93,63,211,0.1)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  scheduleRow: {
    gap: spacing.xs,
    paddingVertical: spacing.sm,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.divider,
  },
  scheduleFields: {
    flexDirection: 'row',
    gap: spacing.sm,
  },
  removeRowBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 4,
    paddingVertical: spacing.xs,
  },
  removeRowLabel: {
    ...typography.meta,
    color: c.danger,
    fontWeight: '600',
  },
  errorLine: {
    ...typography.meta,
    color: c.danger,
  },
});
}

