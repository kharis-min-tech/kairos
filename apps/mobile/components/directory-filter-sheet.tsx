import type { ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Check, X } from 'lucide-react-native';
import { radii, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '@kairos/ui-native';
import { useReduceMotion } from './motion/use-reduce-motion';

export function DirectoryFilterSheet({
  visible,
  title = 'Filters',
  onClose,
  onReset,
  onApply,
  children,
}: {
  visible: boolean;
  title?: string;
  onClose: () => void;
  onReset: () => void;
  onApply: () => void;
  children: ReactNode;
}) {
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useTheme();
  const accent = scheme === 'dark' ? colors.primaryLight : colors.primary;
  const reduced = useReduceMotion();

  return (
    <Modal
      visible={visible}
      animationType={reduced === false ? 'slide' : 'none'}
      presentationStyle={Platform.OS === 'ios' ? 'pageSheet' : 'fullScreen'}
      allowSwipeDismissal
      onRequestClose={onClose}
    >
      <SafeAreaView style={styles.safe} accessibilityViewIsModal onAccessibilityEscape={onClose}>
        <View style={styles.header}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Close filters"
            onPress={onClose}
            style={({ pressed }) => [styles.close, pressed && styles.pressed]}
          >
            <X color={colors.ink} size={21} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.title}>{title}</Text>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Reset filters"
            onPress={onReset}
            style={({ pressed }) => [styles.reset, pressed && styles.pressed]}
          >
            <Text style={[styles.resetText, { color: accent }]}>Reset</Text>
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={styles.content}>
          {children}
        </ScrollView>
        <View style={styles.footer}>
          <Pressable
            accessibilityRole="button"
            onPress={onApply}
            style={({ pressed }) => [styles.apply, pressed && styles.applyPressed]}
          >
            <Text style={styles.applyText}>Apply filters</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </Modal>
  );
}

export function DirectoryFilterGroup({ label, children }: { label: string; children: ReactNode }) {
  const styles = useThemedStyles(makeStyles);

  return (
    <View style={styles.group}>
      <Text accessibilityRole="header" style={styles.groupLabel}>{label}</Text>
      <View style={styles.options} accessibilityRole="radiogroup" accessibilityLabel={label}>
        {children}
      </View>
    </View>
  );
}

export function DirectoryFilterOption({
  label,
  selected,
  onPress,
}: {
  label: string;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useTheme();
  const accent = scheme === 'dark' ? colors.primaryLight : colors.primary;

  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, selected && styles.selected, pressed && styles.pressed]}
    >
      <Text style={[styles.optionText, selected && { color: accent }]}>{label}</Text>
      {selected ? <Check color={accent} size={18} strokeWidth={2} /> : null}
    </Pressable>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.page },
    header: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, paddingHorizontal: spacing.lg },
    close: { width: 48, minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: radii.md },
    title: { ...typography.cardTitle, flex: 1, textAlign: 'center', color: c.ink },
    reset: { minWidth: 48, minHeight: 48, justifyContent: 'center', alignItems: 'center', borderRadius: radii.md },
    resetText: { ...typography.meta, fontWeight: '600' },
    content: { gap: spacing.lg, padding: spacing.lg },
    group: { gap: spacing.sm },
    groupLabel: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },
    options: { borderRadius: radii.md, overflow: 'hidden', backgroundColor: c.card },
    option: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
    },
    optionText: { ...typography.body, flex: 1, color: c.ink },
    selected: { backgroundColor: c.primaryTint },
    pressed: { opacity: 0.72 },
    footer: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm },
    apply: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
      borderRadius: radii.md,
    },
    applyPressed: { opacity: 0.82 },
    applyText: { ...typography.body, color: c.onPrimary, fontWeight: '600' },
  });
}
