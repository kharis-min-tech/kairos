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
import { X } from 'lucide-react-native';
import {
  Button,
  Card,
  Input,
  Select,
  SelectField,
  radii,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { MemberPickerSheet } from '@/components/member-picker-sheet';

export type CreateDepartmentPayload = Parameters<typeof api.departments.create>[0];
type UpdateDepartmentPayload = Parameters<typeof api.departments.update>[1];

export interface DepartmentFormValues {
  branchId: string;
  departmentId: string;
  leadMemberId: string;
  deputyMemberId: string | null;
  description: string;
}

interface DepartmentFormProps {
  mode: 'create' | 'edit';
  initial?: Partial<DepartmentFormValues>;
  submitLabel: string;
  submitPendingLabel?: string;
  submitting: boolean;
  serverError?: string | null;
  onSubmit: (
    payload: CreateDepartmentPayload | UpdateDepartmentPayload,
  ) => void | Promise<void>;
  footer?: React.ReactNode;
}

export function DepartmentForm({
  mode,
  initial,
  submitLabel,
  submitPendingLabel,
  submitting,
  serverError,
  onSubmit,
  footer,
}: DepartmentFormProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const branches = useQuery({
    queryKey: ['branches', 'writable'],
    queryFn: async () => (await api.branches.listWritable()).data ?? [],
    staleTime: 5 * 60 * 1000,
  });

  const globalDepts = useQuery({
    queryKey: ['departments', 'listGlobal'],
    queryFn: async () => (await api.departments.listGlobal()).data ?? [],
    staleTime: 5 * 60 * 1000,
    // We need this at load to render the "current department type" label in edit mode.
  });

  const [branchId, setBranchId] = useState(initial?.branchId ?? '');
  const [departmentId, setDepartmentId] = useState(initial?.departmentId ?? '');
  const [leadMemberId, setLeadMemberId] = useState(initial?.leadMemberId ?? '');
  const [deputyMemberId, setDeputyMemberId] = useState<string | null>(
    initial?.deputyMemberId ?? null,
  );
  const [description, setDescription] = useState(initial?.description ?? '');
  const [errors, setErrors] = useState<Record<string, string>>({});

  // Only the two member pickers still need this. Branch and department type
  // are lists this screen already holds, so their `Select` owns its own sheet.
  const [openPicker, setOpenPicker] = useState<'lead' | 'deputy' | null>(null);

  const branchOptions = useMemo(
    () => (branches.data ?? []).map((b) => ({ id: b.id, label: b.branchName })),
    [branches.data],
  );

  const departmentOptions = useMemo(
    () => (globalDepts.data ?? []).map((d) => ({ id: d.id, label: d.departmentName })),
    [globalDepts.data],
  );

  // For lead / deputy labels, we fetch the member records once we have ids
  // so the picker button shows the name, not the UUID.
  const leadName = useMemberName(leadMemberId);
  const deputyName = useMemberName(deputyMemberId);

  function clearError(key: string) {
    setErrors((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (mode === 'create') {
      if (!branchId) next['branchId'] = 'Choose a branch';
      if (!departmentId) next['departmentId'] = 'Choose a department';
      if (!leadMemberId) next['leadMemberId'] = 'Choose a lead';
    } else {
      // Edit mode: leadMemberId is still required by the schema when present,
      // but the API accepts a partial patch — only require if the user cleared it.
      if (!leadMemberId) next['leadMemberId'] = 'A lead is required';
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit() {
    if (!validate()) return;
    if (mode === 'create') {
      const payload: CreateDepartmentPayload = {
        branchId,
        departmentId,
        leadMemberId,
      };
      if (deputyMemberId) payload.deputyMemberId = deputyMemberId;
      if (description.trim()) payload.description = description.trim();
      void onSubmit(payload);
    } else {
      const payload: UpdateDepartmentPayload = {
        leadMemberId,
        deputyMemberId: deputyMemberId ?? null,
        description: description.trim() || null,
      };
      void onSubmit(payload);
    }
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
    >
      <ScrollView contentContainerStyle={styles.container} keyboardShouldPersistTaps="handled">
        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>DEPARTMENT</Text>

          <FieldLabel label="Branch" required={mode === 'create'} />
          <Select
            value={branchId || null}
            options={branchOptions}
            onChange={(id) => {
              setBranchId(id);
              clearError('branchId');
              // Lead and deputy have to come from the new branch.
              setLeadMemberId('');
              setDeputyMemberId(null);
            }}
            placeholder="Choose a branch"
            sheetTitle="Branch"
            searchable
            searchPlaceholder="Search branches"
            loading={branches.isLoading}
            disabled={mode !== 'create'}
            error={errors['branchId']}
            testID="department-branch"
          />

          <FieldLabel label="Department type" required={mode === 'create'} />
          <Select
            value={departmentId || null}
            options={departmentOptions}
            onChange={(id) => {
              setDepartmentId(id);
              clearError('departmentId');
            }}
            placeholder="Choose a department type"
            sheetTitle="Department type"
            searchable
            searchPlaceholder="Search department types"
            loading={globalDepts.isLoading}
            disabled={mode !== 'create'}
            error={errors['departmentId']}
            testID="department-type"
          />

          <FieldLabel label="Description" />
          <Input
            value={description}
            onChangeText={setDescription}
            placeholder="Short description shown on the department page"
            multiline
            numberOfLines={3}
            textAlignVertical="top"
            containerStyle={{ minHeight: 80 }}
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>LEADERSHIP</Text>

          <FieldLabel label="Lead" required />
          <SelectField
            value={leadName}
            placeholder={branchId ? 'Choose a lead' : 'Choose a branch first'}
            onPress={branchId ? () => setOpenPicker('lead') : undefined}
            disabled={!branchId}
            expanded={openPicker === 'lead'}
            error={errors['leadMemberId']}
            testID="department-lead"
          />

          <FieldLabel label="Deputy" />
          <View style={styles.deputyRow}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <SelectField
                value={deputyName}
                placeholder={branchId ? 'Choose a deputy (optional)' : 'Choose a branch first'}
                onPress={branchId ? () => setOpenPicker('deputy') : undefined}
                disabled={!branchId}
                expanded={openPicker === 'deputy'}
                testID="department-deputy"
              />
            </View>
            {deputyMemberId ? (
              <Pressable
                onPress={() => setDeputyMemberId(null)}
                style={styles.deputyClearBtn}
                hitSlop={6}
                accessibilityLabel="Clear deputy"
              >
                <X color={c.inkFaded} size={14} strokeWidth={1.5} />
              </Pressable>
            ) : null}
          </View>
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


      <MemberPickerSheet
        open={openPicker === 'lead' && !!branchId}
        onClose={() => setOpenPicker(null)}
        branchId={branchId}
        selectedMemberId={leadMemberId || undefined}
        title="Pick a lead"
        subtitle="Search members in this branch."
        onPick={(memberId) => {
          setLeadMemberId(memberId);
          clearError('leadMemberId');
          setOpenPicker(null);
        }}
      />

      <MemberPickerSheet
        open={openPicker === 'deputy' && !!branchId}
        onClose={() => setOpenPicker(null)}
        branchId={branchId}
        selectedMemberId={deputyMemberId ?? undefined}
        excludeMemberIds={leadMemberId ? new Set([leadMemberId]) : undefined}
        title="Pick a deputy"
        subtitle="Optional. Search members in this branch."
        onPick={(memberId) => {
          setDeputyMemberId(memberId);
          setOpenPicker(null);
        }}
      />
    </KeyboardAvoidingView>
  );
}

function useMemberName(memberId: string | null): string {
  const q = useQuery({
    queryKey: ['members', memberId],
    enabled: !!memberId,
    queryFn: async () => (await api.members.get(memberId!)).data ?? null,
  });
  if (!memberId) return '';
  if (!q.data) return '…';
  return `${q.data.firstName} ${q.data.lastName}`;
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
  deputyRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.xs,
  },
  deputyClearBtn: {
    width: 32,
    height: 32,
    borderRadius: radii.sm,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.subtle,
  },
  errorLine: {
    ...typography.meta,
    color: c.danger,
  },
});
}

