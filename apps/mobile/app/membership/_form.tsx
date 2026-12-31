import { useState } from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  Switch,
} from 'react-native';
import {
  Button,
  Card,
  Input,
  DatePicker,
  Select,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import type { CreateMembershipCohortRequest, MembershipCohortStatus } from '@kairos/types';

const STATUS_OPTIONS: MembershipCohortStatus[] = [
  'planned',
  'active',
  'completed',
  'cancelled',
];
// Built once: a fresh array per render would hand `Select` a new `options`
// identity on every keystroke elsewhere in the form.
const STATUS_PICKER_OPTIONS = STATUS_OPTIONS.map((status) => ({ id: status, label: status }));

export interface CohortFormValues {
  name: string;
  description: string;
  startDate: string;
  graduationDate: string;
  finalTestDeadline: string;
  status: MembershipCohortStatus;
  enrolmentOpen: boolean;
  homeworkPassMark: string;
  quizPassMark: string;
  finalTestPassMark: string;
  notes: string;
}

export const EMPTY_COHORT_FORM: CohortFormValues = {
  name: '',
  description: '',
  startDate: '',
  graduationDate: '',
  finalTestDeadline: '',
  status: 'planned',
  enrolmentOpen: true,
  homeworkPassMark: '50',
  quizPassMark: '50',
  finalTestPassMark: '50',
  notes: '',
};

interface CohortFormProps {
  initial?: Partial<CohortFormValues>;
  /** Status is meaningless before a cohort exists, so create hides it. */
  showStatus?: boolean;
  submitLabel: string;
  submitPendingLabel?: string;
  submitting: boolean;
  serverError?: string | null;
  onSubmit: (payload: CreateMembershipCohortRequest) => void | Promise<void>;
  /** Optional footer — e.g. the destructive Archive row on the edit form. */
  footer?: React.ReactNode;
}

/**
 * Create/edit form for a membership cohort. Shared by `new.tsx` and
 * `edit/[id].tsx`, matching the `_form.tsx` convention the other modules use.
 *
 * No branch picker: cohorts are church-wide and carry no `branchId`. That is
 * deliberate, not an omission — see packages/database/src/schema/membership.ts.
 */
export function CohortForm({
  initial,
  showStatus = false,
  submitLabel,
  submitPendingLabel,
  submitting,
  serverError,
  onSubmit,
  footer,
}: CohortFormProps) {
  const styles = useThemedStyles(makeStyles);

  const [name, setName] = useState(initial?.name ?? EMPTY_COHORT_FORM.name);
  const [description, setDescription] = useState(
    initial?.description ?? EMPTY_COHORT_FORM.description,
  );
  const [startDate, setStartDate] = useState(initial?.startDate ?? '');
  const [graduationDate, setGraduationDate] = useState(initial?.graduationDate ?? '');
  const [finalTestDeadline, setFinalTestDeadline] = useState(
    initial?.finalTestDeadline ?? '',
  );
  const [status, setStatus] = useState<MembershipCohortStatus>(
    initial?.status ?? EMPTY_COHORT_FORM.status,
  );
  const [enrolmentOpen, setEnrolmentOpen] = useState(
    initial?.enrolmentOpen ?? EMPTY_COHORT_FORM.enrolmentOpen,
  );
  const [homeworkPassMark, setHomeworkPassMark] = useState(
    initial?.homeworkPassMark ?? EMPTY_COHORT_FORM.homeworkPassMark,
  );
  const [quizPassMark, setQuizPassMark] = useState(
    initial?.quizPassMark ?? EMPTY_COHORT_FORM.quizPassMark,
  );
  const [finalTestPassMark, setFinalTestPassMark] = useState(
    initial?.finalTestPassMark ?? EMPTY_COHORT_FORM.finalTestPassMark,
  );
  const [notes, setNotes] = useState(initial?.notes ?? EMPTY_COHORT_FORM.notes);
  const [errors, setErrors] = useState<Record<string, string>>({});

  function clearError(key: string) {
    setErrors((p) => {
      const next = { ...p };
      delete next[key];
      return next;
    });
  }

  function markError(mark: string): string | null {
    if (!mark.trim()) return 'Required';
    const n = Number(mark);
    if (!Number.isInteger(n) || n < 0 || n > 100) return 'Must be a whole number 0-100';
    return null;
  }

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (name.trim().length < 2) next['name'] = 'Give the cohort a name, e.g. "Autumn 2026"';
    if (!startDate) next['startDate'] = 'A start date is required';
    // Mirrors the DB CHECK, so the user sees this before the server 500s on it.
    if (graduationDate && startDate && graduationDate < startDate) {
      next['graduationDate'] = 'The induction cannot be before the start date';
    }
    const hw = markError(homeworkPassMark);
    if (hw) next['homeworkPassMark'] = hw;
    const qz = markError(quizPassMark);
    if (qz) next['quizPassMark'] = qz;
    const ft = markError(finalTestPassMark);
    if (ft) next['finalTestPassMark'] = ft;
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit() {
    if (!validate()) return;
    const payload: CreateMembershipCohortRequest = {
      name: name.trim(),
      startDate,
      homeworkPassMark: Number(homeworkPassMark),
      quizPassMark: Number(quizPassMark),
      finalTestPassMark: Number(finalTestPassMark),
      enrolmentOpen,
    };
    if (description.trim()) payload.description = description.trim();
    if (graduationDate) payload.graduationDate = graduationDate;
    if (finalTestDeadline) payload.finalTestDeadline = finalTestDeadline;
    if (notes.trim()) payload.notes = notes.trim();
    if (showStatus) payload.status = status;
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

          <FieldLabel label="Cohort name" required />
          <Input
            value={name}
            onChangeText={(v) => {
              setName(v);
              clearError('name');
            }}
            placeholder="e.g. Autumn 2026"
            autoCapitalize="words"
            error={errors['name']}
          />

          <FieldLabel label="Description" />
          <Input
            value={description}
            onChangeText={setDescription}
            placeholder="Optional"
            multiline
            numberOfLines={3}
          />

          <FieldLabel label="Start date" required />
          <DatePicker
            value={startDate}
            onChange={(v) => {
              setStartDate(v);
              clearError('startDate');
            }}
            placeholder="When the first session runs"
            error={errors['startDate']}
          />

          <FieldLabel label="Induction / graduation date" />
          <DatePicker
            value={graduationDate}
            onChange={(v) => {
              setGraduationDate(v);
              clearError('graduationDate');
            }}
            placeholder="The ceremony"
            error={errors['graduationDate']}
          />

          <FieldLabel label="Final test deadline" />
          <DatePicker
            value={finalTestDeadline}
            onChange={setFinalTestDeadline}
            placeholder="Sit and pass by this date"
          />

          {showStatus ? (
            <>
              <FieldLabel label="Status" />
              <Select
                value={status}
                options={STATUS_PICKER_OPTIONS}
                onChange={(value) => setStatus(value as MembershipCohortStatus)}
                placeholder="Choose a status"
                sheetTitle="Status"
                testID="cohort-status"
              />
            </>
          ) : null}

          <View style={styles.switchRow}>
            <View style={{ flex: 1 }}>
              <Text style={styles.fieldLabel}>Open to admissions</Text>
              <Text style={styles.hint}>
                Turn this off to stop admitting people without ending the cohort.
              </Text>
            </View>
            <Switch value={enrolmentOpen} onValueChange={setEnrolmentOpen} />
          </View>
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>PASS MARKS</Text>
          <Text style={styles.hint}>
            Applied to this cohort only. A mark is stored with its pass flag at the time
            it is recorded, so changing these later never rewrites past results.
          </Text>

          <FieldLabel label="Homework" required />
          <Input
            value={homeworkPassMark}
            onChangeText={(v) => {
              setHomeworkPassMark(v);
              clearError('homeworkPassMark');
            }}
            keyboardType="number-pad"
            error={errors['homeworkPassMark']}
          />

          <FieldLabel label="Quiz" required />
          <Input
            value={quizPassMark}
            onChangeText={(v) => {
              setQuizPassMark(v);
              clearError('quizPassMark');
            }}
            keyboardType="number-pad"
            error={errors['quizPassMark']}
          />

          <FieldLabel label="Final test" required />
          <Input
            value={finalTestPassMark}
            onChangeText={(v) => {
              setFinalTestPassMark(v);
              clearError('finalTestPassMark');
            }}
            keyboardType="number-pad"
            error={errors['finalTestPassMark']}
          />
        </Card>

        <Card padding="md" style={{ gap: spacing.md }}>
          <Text style={styles.sectionEyebrow}>NOTES</Text>
          <Input
            value={notes}
            onChangeText={setNotes}
            placeholder="Anything the team should know"
            multiline
            numberOfLines={3}
          />
        </Card>

        {serverError ? <Text style={styles.serverError}>{serverError}</Text> : null}

        <Button
          label={submitting ? (submitPendingLabel ?? 'Saving…') : submitLabel}
          onPress={handleSubmit}
          disabled={submitting}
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
    container: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.md },
    sectionEyebrow: {
      ...typography.meta,
      color: c.inkFaded,
      letterSpacing: 0.6,
      fontWeight: '700',
    },
    fieldLabelRow: { flexDirection: 'row', alignItems: 'center', gap: 3 },
    fieldLabel: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },
    requiredMark: { ...typography.meta, color: c.danger },
    hint: { ...typography.meta, color: c.inkFaded, lineHeight: 15 },
    switchRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    serverError: { ...typography.meta, color: c.danger, textAlign: 'center' },
  });
}
