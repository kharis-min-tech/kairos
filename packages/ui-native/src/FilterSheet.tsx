import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { ChevronRight } from 'lucide-react-native';
import { Sheet } from './Sheet';
import { Button } from './Button';
import { spacing, typography } from './tokens';
import { useColors, useThemedStyles, type ThemeColors } from './theme';

/** Plural pair for the apply button, because English will not derive one. */
export interface ResultNoun {
  one: string;
  many: string;
}

export interface FilterSheetProps {
  open: boolean;
  onClose: () => void;
  /** Omit to hide "Clear all", e.g. where nothing is on. */
  onClearAll?: () => void;
  /** How many results the current selection gives. `null` while it is unknown. */
  resultCount?: number | null;
  resultNoun?: ResultNoun;
  children: React.ReactNode;
  testID?: string;
}

/**
 * The filter form, as a bottom sheet.
 *
 * Shape follows what the pattern libraries converge on: the choices in a
 * sheet, "Clear all" on the title row, and one apply button at the foot
 * carrying the result count so the effect of a selection is visible before
 * committing to it. Tapping apply is also what closes it, so there is one way
 * out rather than two.
 *
 * It holds no filter state. The caller owns that, which is what lets the same
 * sheet serve a screen whose filters persist and one whose do not.
 */
export function FilterSheet({
  open,
  onClose,
  onClearAll,
  resultCount = null,
  resultNoun,
  children,
  testID,
}: FilterSheetProps) {
  const styles = useThemedStyles(makeStyles);

  const applyLabel =
    resultCount === null || !resultNoun
      ? 'Show results'
      : `Show ${resultCount} ${resultCount === 1 ? resultNoun.one : resultNoun.many}`;

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Filters"
      action={
        onClearAll
          ? { label: 'Clear all', onPress: onClearAll, testID: 'filter-clear-all' }
          : undefined
      }
      footer={
        <Button label={applyLabel} onPress={onClose} fullWidth testID="filter-apply" />
      }
      testID={testID}
    >
      <View style={styles.body}>{children}</View>
    </Sheet>
  );
}

export interface FilterGroupProps {
  label: string;
  children: React.ReactNode;
}

/** An eyebrow label over a chip row. For a fixed set inside `CHIP_MAX_VALUES`. */
export function FilterGroup({ label, children }: FilterGroupProps) {
  const styles = useThemedStyles(makeStyles);
  return (
    <View style={styles.group}>
      <Text style={styles.groupLabel}>{label}</Text>
      {children}
    </View>
  );
}

export interface FilterRowProps {
  label: string;
  /** The current selection, in words. Never blank: say "Any" rather than nothing. */
  value: string;
  onPress: () => void;
  /** Draws the value in the brand colour, for a filter that is actually on. */
  active?: boolean;
  testID?: string;
}

/**
 * One filter whose values do not fit in a chip row: a department, a
 * fellowship, a branch, a date range.
 *
 * The row states its current value, which is the whole reason this is allowed
 * to hide its options behind a tap. A row reading only "Group" with the
 * choice invisible would be worse than the pill cloud it replaced.
 */
export function FilterRow({ label, value, onPress, active = false, testID }: FilterRowProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  return (
    <Pressable
      onPress={onPress}
      style={styles.row}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      testID={testID}
    >
      <Text style={styles.rowLabel}>{label}</Text>
      <View style={styles.rowValueWrap}>
        <Text style={[styles.rowValue, active && styles.rowValueActive]} numberOfLines={1}>
          {value}
        </Text>
        <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
      </View>
    </Pressable>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    body: { gap: spacing.md },
    group: { gap: spacing.sm },
    groupLabel: { ...typography.eyebrow, color: c.inkMuted },
    row: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
      borderTopWidth: StyleSheet.hairlineWidth,
      borderTopColor: c.divider,
      paddingVertical: spacing.sm,
    },
    rowLabel: { ...typography.body, color: c.ink, fontWeight: '600' },
    rowValueWrap: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      flexShrink: 1,
    },
    rowValue: { ...typography.body, color: c.inkMuted, flexShrink: 1 },
    rowValueActive: { color: c.primary, fontWeight: '600' },
  });
}
