import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronDown, MapPin, Search, X } from 'lucide-react-native';
import {
  Input,
  radii,
  spacing,
  typography,
  useTheme,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import { useReduceMotion } from '@/components/motion/use-reduce-motion';
import { api } from '@/lib/api-client';
import { hapticLight } from '@/lib/haptics';

interface BranchPickerProps {
  value: string;
  onChange: (branchId: string) => void;
  error?: string;
}

export function BranchPicker({ value, onChange, error }: BranchPickerProps) {
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useTheme();
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const reduceMotion = useReduceMotion();
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState('');

  const branches = useQuery({
    queryKey: ['branches', 'public'],
    queryFn: async () => (await api.branches.listPublic()).data ?? [],
  });
  const rows = branches.data ?? [];
  const selected = rows.find((branch) => branch.id === value);
  const selection = [selected?.branchName, selected?.regionName].filter(Boolean).join(' · ');
  const matches = useMemo(() => {
    const terms = search.toLowerCase().trim().split(/\s+/).filter(Boolean);
    return (branches.data ?? [])
      .filter((branch) => {
        const label = [branch.branchName, branch.regionName].filter(Boolean).join(' ').toLowerCase();
        return terms.every((term) => label.includes(term));
      })
      .sort((a, b) =>
        Number(b.id === value) - Number(a.id === value) || a.branchName.localeCompare(b.branchName),
      );
  }, [branches.data, search, value]);
  const accent = scheme === 'dark' ? colors.primaryLight : colors.primary;

  function closePicker() {
    Keyboard.dismiss();
    setOpen(false);
  }

  return (
    <View style={styles.fieldGroup}>
      <Text style={styles.label}>Home branch</Text>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="Home branch"
        accessibilityHint="Opens the branch list"
        accessibilityState={{ expanded: open }}
        accessibilityValue={{ text: selection || 'No branch selected' }}
        onPress={() => {
          Keyboard.dismiss();
          setSearch('');
          setOpen(true);
        }}
        style={({ pressed }) => [styles.field, pressed && styles.pressed, error && styles.invalid]}
      >
        <MapPin color={selected ? accent : colors.inkMuted} size={18} />
        <Text style={[styles.fieldValue, !selected && styles.placeholder]}>
          {selection || 'Choose your home branch'}
        </Text>
        <ChevronDown color={colors.inkMuted} size={17} />
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}

      <Modal
        visible={open}
        transparent
        animationType={reduceMotion === false ? 'slide' : 'none'}
        onRequestClose={closePicker}
      >
        <KeyboardAvoidingView
          style={styles.overlay}
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        >
          <Pressable
            accessible={false}
            importantForAccessibility="no"
            onPress={closePicker}
            style={StyleSheet.absoluteFill}
          />
          <View
            accessibilityViewIsModal
            onAccessibilityEscape={closePicker}
            style={[styles.sheet, {
              height: Math.round(height * 0.72),
              paddingBottom: Math.max(insets.bottom, spacing.md),
            }]}
          >
            <View style={styles.heading}>
              <Text accessibilityRole="header" style={styles.title}>Choose your home branch</Text>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Close branch picker"
                onPress={closePicker}
                style={({ pressed }) => [styles.closeButton, pressed && styles.pressed]}
              >
                <X color={colors.ink} size={20} />
              </Pressable>
            </View>

            <Input
              accessibilityLabel="Search branches"
              placeholder="Search by branch or region"
              value={search}
              onChangeText={setSearch}
              autoCorrect={false}
              autoCapitalize="none"
              returnKeyType="search"
              leadingSlot={<Search color={colors.inkMuted} size={17} />}
              trailingSlot={search ? (
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Clear branch search"
                  hitSlop={10}
                  onPress={() => setSearch('')}
                >
                  <X color={colors.inkMuted} size={17} />
                </Pressable>
              ) : undefined}
            />

            <FlatList
              data={matches}
              keyExtractor={(branch) => branch.id}
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode={Platform.OS === 'ios' ? 'interactive' : 'on-drag'}
              style={styles.results}
              ListEmptyComponent={
                <View style={styles.status}>
                  {branches.isFetching ? (
                    <>
                      <ActivityIndicator color={accent} />
                      <Text accessibilityLiveRegion="polite" style={styles.message}>Loading branches…</Text>
                    </>
                  ) : branches.isError ? (
                    <>
                      <Text accessibilityLiveRegion="polite" style={styles.message}>Couldn’t load branches.</Text>
                      <Pressable
                        accessibilityRole="button"
                        onPress={() => void branches.refetch()}
                        style={({ pressed }) => [styles.retry, pressed && styles.pressed]}
                      >
                        <Text style={[styles.retryText, { color: accent }]}>Try again</Text>
                      </Pressable>
                    </>
                  ) : (
                    <Text accessibilityLiveRegion="polite" style={styles.message}>
                      {rows.length ? 'No branches match your search.' : 'No branches are available.'}
                    </Text>
                  )}
                </View>
              }
              renderItem={({ item: branch }) => {
                const checked = branch.id === value;
                return (
                  <Pressable
                    accessibilityRole="radio"
                    accessibilityLabel={[branch.branchName, branch.regionName].filter(Boolean).join(', ')}
                    accessibilityState={{ checked }}
                    onPress={() => {
                      if (!checked) hapticLight();
                      onChange(branch.id);
                      closePicker();
                    }}
                    style={({ pressed }) => [styles.option, checked && styles.selected, pressed && styles.pressed]}
                  >
                    <View style={styles.optionText}>
                      <Text style={styles.branchName}>{branch.branchName}</Text>
                      {branch.regionName ? (
                        <Text style={styles.region}>{branch.regionName}</Text>
                      ) : null}
                    </View>
                    {checked ? <Check color={accent} size={20} /> : (
                      <View style={styles.radioOutline} />
                    )}
                  </Pressable>
                );
              }}
            />
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

function makeStyles(colors: ThemeColors) {
  return StyleSheet.create({
    fieldGroup: { marginTop: spacing.md, gap: spacing.xs },
    label: { ...typography.meta, fontWeight: '600', color: colors.inkMuted },
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 48,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.card,
    },
    fieldValue: { ...typography.body, color: colors.ink, flex: 1 },
    placeholder: { color: colors.inkMuted },
    invalid: { borderColor: colors.danger },
    error: { ...typography.meta, color: colors.danger },
    overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
    sheet: {
      maxHeight: '100%',
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      paddingTop: spacing.sm,
      paddingHorizontal: spacing.lg,
      backgroundColor: colors.card,
      gap: spacing.sm,
    },
    heading: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    title: { ...typography.cardTitle, color: colors.ink, flex: 1 },
    closeButton: {
      width: 44,
      height: 44,
      borderRadius: radii.md,
      alignItems: 'center',
      justifyContent: 'center',
    },
    results: { flex: 1 },
    option: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      minHeight: 52,
      paddingVertical: spacing.sm,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
    },
    radioOutline: { width: 18, height: 18, borderWidth: 1, borderColor: colors.border, borderRadius: 9 },
    optionText: { flex: 1, gap: 2 },
    branchName: { ...typography.body, fontWeight: '600', color: colors.ink },
    region: { ...typography.meta, color: colors.inkMuted },
    selected: { backgroundColor: colors.primaryTint },
    pressed: { backgroundColor: colors.subtle },
    status: { minHeight: 108, padding: spacing.md, alignItems: 'center', justifyContent: 'center', gap: spacing.sm },
    message: { ...typography.body, textAlign: 'center', color: colors.inkMuted },
    retry: { minHeight: 44, paddingHorizontal: spacing.md, borderRadius: radii.md, justifyContent: 'center' },
    retryText: { ...typography.body, fontWeight: '600' },
  });
}
