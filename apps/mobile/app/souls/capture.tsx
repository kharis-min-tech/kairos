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
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, Sparkles } from 'lucide-react-native';
import {
  Button,
  Card,
  Input,
  Select,
  radii,
  spacing,
  typography,
  useColors,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import { api } from '@/lib/api-client';
import { alert } from '@/lib/alert';
import { useAuthStore } from '@/store/auth';

const GENDER_OPTIONS = ['Male', 'Female'] as const;
const AGE_OPTIONS = ['18-25', '26-35', '36-50', '51+'] as const;

/**
 * The id of the row that clears a field. Every picker on this screen is
 * optional, and the sheet it used to open had a Clear button; the shared
 * `PickerSheet` has none, so the clear becomes a row you can choose. It is a
 * sentinel rather than '' because an empty-string id is falsy and every
 * `if (outreachId)` on this screen reads it as unset.
 *
 * Nothing here is required. Capturing a soul at the door should not stall on a
 * field the person did not say.
 */
const NOT_RECORDED = 'not-recorded';

const GENDER_PICKER_OPTIONS = [
  { id: NOT_RECORDED, label: 'Not recorded' },
  ...GENDER_OPTIONS.map((g) => ({ id: g, label: g })),
];
const AGE_PICKER_OPTIONS = [
  { id: NOT_RECORDED, label: 'Not recorded' },
  ...AGE_OPTIONS.map((r) => ({ id: r, label: r })),
];

/**
 * Ad-hoc soul capture — evangelism entry, mirrors the web capture page.
 * Required: firstName, lastName, phone. Optional program/fellowship/dept
 * attribution so a solo encounter can still be linked to a wider effort.
 */
export default function CaptureSoul() {
  const router = useRouter();
  const qc = useQueryClient();
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const userId = useAuthStore((s) => s.user?.id);

  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [address, setAddress] = useState('');
  const [city, setCity] = useState('');
  const [gender, setGender] = useState<'' | 'Male' | 'Female'>('');
  const [ageRange, setAgeRange] = useState<'' | (typeof AGE_OPTIONS)[number]>('');
  const [notes, setNotes] = useState('');
  const [outreachId, setOutreachId] = useState('');
  const [fellowshipId, setFellowshipId] = useState('');
  const [branchDeptId, setBranchDeptId] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});

  const programs = useQuery({
    queryKey: ['outreach', 'programs', 'active'],
    queryFn: async () => {
      const res = await api.outreach.programs.list({ limit: 100 });
      return res.data?.data ?? [];
    },
  });

  const myFellowships = useQuery({
    queryKey: ['fellowships', 'mine', userId],
    enabled: !!userId,
    queryFn: async () => {
      const res = await api.fellowships.list({ memberId: userId, limit: 50 });
      return res.data?.data ?? [];
    },
  });

  const myDepartments = useQuery({
    queryKey: ['departments', 'mine'],
    queryFn: async () => (await api.departments.mine()).data ?? [],
  });

  const programOptions = useMemo(
    () => [
      { id: NOT_RECORDED, label: 'Ad-hoc / solo evangelism' },
      ...(programs.data ?? []).map((x) => ({ id: x.id, label: x.programName })),
    ],
    [programs.data],
  );

  const fellowshipOptions = useMemo(
    () => [
      { id: NOT_RECORDED, label: 'Not recorded' },
      ...(myFellowships.data ?? []).map((x) => ({ id: x.id, label: x.fellowshipName })),
    ],
    [myFellowships.data],
  );

  const departmentOptions = useMemo(
    () => [
      { id: NOT_RECORDED, label: 'Not recorded' },
      ...(myDepartments.data ?? []).map((x) => ({ id: x.id, label: x.departmentName })),
    ],
    [myDepartments.data],
  );

  function validate(): boolean {
    const next: Record<string, string> = {};
    if (!firstName.trim()) next['firstName'] = 'Required';
    if (!lastName.trim()) next['lastName'] = 'Required';
    if (!phone.trim()) next['phone'] = 'Phone is required';
    else if (!/^[\d\s\-+()]+$/.test(phone)) next['phone'] = 'Invalid phone';
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
      next['email'] = 'Invalid email';
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  const capture = useMutation({
    mutationFn: async () => {
      const res = await api.souls.capture({
        firstName: firstName.trim(),
        lastName: lastName.trim(),
        phone: phone.trim(),
        email: email.trim() || undefined,
        address: address.trim() || undefined,
        city: city.trim() || undefined,
        gender: gender || undefined,
        ageRange: ageRange || undefined,
        notes: notes.trim() || undefined,
        outreachId: outreachId || undefined,
        fellowshipId: fellowshipId || undefined,
        branchDepartmentId: branchDeptId || undefined,
      });
      if (!res.success) throw new Error(res.message ?? 'Capture failed');
      return res.data;
    },
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['souls'] });
      qc.invalidateQueries({ queryKey: ['souls-dashboard'] });
      alert.info('Soul captured', 'You can follow up from the Souls list.');
      router.replace('/souls');
    },
    onError: (e: Error) =>
      alert.info('Capture failed', e.message ?? 'Please try again.'),
  });

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Capture soul</Text>
        <View style={{ width: 24 }} />
      </View>

      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <ScrollView
          contentContainerStyle={styles.container}
          keyboardShouldPersistTaps="handled"
        >
          <Card padding="md" style={styles.hero}>
            <View style={styles.heroIcon}>
              <Sparkles color={c.gold} size={20} strokeWidth={1.5} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.heroTitle}>Log an evangelism encounter</Text>
              <Text style={styles.heroMeta}>
                Adds the person to the follow-up pipeline. Link to a program
                below or leave blank for solo/personal work.
              </Text>
            </View>
          </Card>

          <Card padding="md" style={{ gap: spacing.md }}>
            <Text style={styles.section}>Person</Text>
            <View style={styles.pairRow}>
              <View style={{ flex: 1 }}>
                <Input
                  label="First name"
                  value={firstName}
                  onChangeText={setFirstName}
                  autoCapitalize="words"
                  error={errors['firstName']}
                />
              </View>
              <View style={{ flex: 1 }}>
                <Input
                  label="Last name"
                  value={lastName}
                  onChangeText={setLastName}
                  autoCapitalize="words"
                  error={errors['lastName']}
                />
              </View>
            </View>
            <Input
              label="Phone"
              value={phone}
              onChangeText={setPhone}
              keyboardType="phone-pad"
              autoCapitalize="none"
              autoCorrect={false}
              placeholder="e.g. +233 20 123 4567"
              error={errors['phone']}
            />
            <Input
              label="Email (optional)"
              value={email}
              onChangeText={setEmail}
              keyboardType="email-address"
              autoCapitalize="none"
              autoComplete="email"
              error={errors['email']}
            />
            <View style={styles.pairRow}>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Gender</Text>
                <Select
                  value={gender || NOT_RECORDED}
                  options={GENDER_PICKER_OPTIONS}
                  onChange={(v) =>
                    setGender(v === NOT_RECORDED ? '' : (v as 'Male' | 'Female'))
                  }
                  placeholder="—"
                  sheetTitle="Gender"
                  testID="soul-gender"
                />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.fieldLabel}>Age range</Text>
                <Select
                  value={ageRange || NOT_RECORDED}
                  options={AGE_PICKER_OPTIONS}
                  onChange={(v) =>
                    setAgeRange(v === NOT_RECORDED ? '' : (v as (typeof AGE_OPTIONS)[number]))
                  }
                  placeholder="—"
                  sheetTitle="Age range"
                  testID="soul-age-range"
                />
              </View>
            </View>
          </Card>

          <Card padding="md" style={{ gap: spacing.md }}>
            <Text style={styles.section}>Location (optional)</Text>
            <Input
              label="Address"
              value={address}
              onChangeText={setAddress}
              autoCapitalize="words"
            />
            <Input
              label="City"
              value={city}
              onChangeText={setCity}
              autoCapitalize="words"
            />
          </Card>

          <Card padding="md" style={{ gap: spacing.md }}>
            <Text style={styles.section}>Attribution</Text>
            <View style={{ gap: 4 }}>
              <Text style={styles.fieldLabel}>Outreach program</Text>
              <Select
                value={outreachId || NOT_RECORDED}
                options={programOptions}
                onChange={(v) => setOutreachId(v === NOT_RECORDED ? '' : v)}
                placeholder="Ad-hoc / solo evangelism"
                sheetTitle="Outreach program"
                searchable
                searchPlaceholder="Search programmes"
                loading={programs.isLoading}
                testID="soul-program"
              />
              <Text style={styles.hint}>
                Leave blank if this was a personal/solo encounter.
              </Text>
            </View>

            {(myFellowships.data?.length ?? 0) > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={styles.fieldLabel}>On behalf of a fellowship</Text>
                <Select
                  value={fellowshipId || NOT_RECORDED}
                  options={fellowshipOptions}
                  onChange={(v) => setFellowshipId(v === NOT_RECORDED ? '' : v)}
                  placeholder="—"
                  sheetTitle="Fellowship"
                  testID="soul-fellowship"
                />
              </View>
            ) : null}

            {(myDepartments.data?.length ?? 0) > 0 ? (
              <View style={{ gap: 4 }}>
                <Text style={styles.fieldLabel}>On behalf of a department</Text>
                <Select
                  value={branchDeptId || NOT_RECORDED}
                  options={departmentOptions}
                  onChange={(v) => setBranchDeptId(v === NOT_RECORDED ? '' : v)}
                  placeholder="—"
                  sheetTitle="Department"
                  testID="soul-department"
                />
              </View>
            ) : null}
          </Card>

          <Card padding="md" style={{ gap: spacing.md }}>
            <Text style={styles.section}>Notes</Text>
            <Input
              value={notes}
              onChangeText={setNotes}
              placeholder="What did you share? Anything to follow up on?"
              multiline
              numberOfLines={4}
              textAlignVertical="top"
              containerStyle={{ minHeight: 100 }}
            />
          </Card>

          <Button
            label={capture.isPending ? 'Saving…' : 'Capture soul'}
            size="lg"
            fullWidth
            loading={capture.isPending}
            onPress={() => {
              if (validate()) capture.mutate();
            }}
          />
        </ScrollView>
      </KeyboardAvoidingView>

    </SafeAreaView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.page },
    headerBar: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.md,
    },
    headerTitle: { ...typography.cardTitle, color: c.ink },
    container: {
      padding: spacing.lg,
      paddingBottom: spacing.xxl,
      gap: spacing.lg,
    },
    hero: { flexDirection: 'row', gap: spacing.md, alignItems: 'center' },
    heroIcon: {
      width: 40,
      height: 40,
      borderRadius: radii.md,
      backgroundColor: c.goldTint,
      alignItems: 'center',
      justifyContent: 'center',
    },
    heroTitle: { ...typography.cardTitle, color: c.ink },
    heroMeta: { ...typography.meta, color: c.inkMuted, lineHeight: 16 },

    section: { ...typography.eyebrow, color: c.inkMuted },
    fieldLabel: {
      ...typography.eyebrow,
      color: c.ink,
      opacity: 0.6,
      marginBottom: spacing.xs,
    },
    hint: { ...typography.meta, color: c.inkFaded, lineHeight: 15 },
    pairRow: { flexDirection: 'row', gap: spacing.md },

  });
}
