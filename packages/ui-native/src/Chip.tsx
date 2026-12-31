import React from 'react';
import {
  View,
  Text,
  Pressable,
  ScrollView,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { Check } from 'lucide-react-native';
import { radii, spacing } from './tokens';
import { useColors, useThemedStyles, type ThemeColors } from './theme';

/**
 * 32pt tall, 8pt corners. Deliberately not a pill.
 *
 * Sixteen screens each defined their own filter chip, in two heights, two
 * corner radii and two active looks, and none of them had a disabled state or
 * could carry a count. This is the only chip. The geometry follows the
 * Material 3 filter chip (32dp tall, 8dp radius) rather than the pill the
 * screens drifted into: a pill is nobody's specified filter chip, and iOS has
 * no chip component at all to borrow one from.
 *
 * Selection is marked by a tick and a 2pt primary border, not by a solid
 * fill. A row of solid purple chips reads as one block rather than as
 * choices, and the tick means the state survives a colour-blind reader and a
 * long multi-select row.
 */
export const CHIP_HEIGHT = 32;

/**
 * The point at which a chip is the wrong control.
 *
 * Past this many values, or where the set is drawn from the database and can
 * grow, the control is a row plus a `PickerSheet`. Departments, fellowships
 * and branches are all of those, which is how the pill clouds happened.
 * `ChipRow` warns in development when a row goes over.
 */
export const CHIP_MAX_VALUES = 8;

export interface ChipProps {
  label: string;
  /** Marked with a tick and a primary border. */
  selected?: boolean;
  onPress?: () => void;
  /** A number alongside the label, for a queue count. Omit for none. */
  count?: number;
  disabled?: boolean;
  testID?: string;
  /** Defaults to the label. Set it where the label alone is not the whole story. */
  accessibilityLabel?: string;
}

export function Chip({
  label,
  selected = false,
  onPress,
  count,
  disabled = false,
  testID,
  accessibilityLabel,
}: ChipProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();

  return (
    <Pressable
      onPress={disabled ? undefined : onPress}
      disabled={disabled}
      // The chip stays 32pt to match the spec, and the touch target is grown
      // past 44pt here instead, which is the part a finger cares about.
      hitSlop={{ top: 6, bottom: 6, left: 4, right: 4 }}
      accessibilityRole="button"
      accessibilityState={{ selected, disabled }}
      accessibilityLabel={accessibilityLabel ?? label}
      testID={testID}
      style={[styles.chip, selected && styles.chipSelected, disabled && styles.chipDisabled]}
    >
      {selected ? <Check color={c.primary} size={13} strokeWidth={3} /> : null}
      <Text style={[styles.label, selected && styles.labelSelected]} numberOfLines={1}>
        {label}
      </Text>
      {typeof count === 'number' ? (
        <Text style={[styles.count, selected && styles.countSelected]}>{count}</Text>
      ) : null}
    </Pressable>
  );
}

export interface ChipRowProps {
  children: React.ReactNode;
  /**
   * Scroll horizontally instead of wrapping. For a row that is wider than the
   * screen but still inside `CHIP_MAX_VALUES`; a wrapping row costs vertical
   * space the list wants.
   */
  scroll?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function ChipRow({ children, scroll = false, style, testID }: ChipRowProps) {
  const styles = useThemedStyles(makeStyles);
  const count = React.Children.toArray(children).length;

  if (__DEV__ && count > CHIP_MAX_VALUES) {
    // Not an error, because a fixed list of nine is survivable. It is a
    // warning because the next person adds a tenth, and the row after that is
    // a pill cloud that nobody decided to build.
    console.warn(
      `ChipRow has ${count} chips, over CHIP_MAX_VALUES (${CHIP_MAX_VALUES}). ` +
        'A set this size, or one the database can add to, belongs behind a ' +
        'FilterRow and a PickerSheet rather than in a chip row.',
    );
  }

  if (scroll) {
    return (
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.scrollOuter}
        contentContainerStyle={[styles.row, style]}
        testID={testID}
      >
        {children}
      </ScrollView>
    );
  }

  return (
    <View style={[styles.row, styles.rowWrap, style]} testID={testID}>
      {children}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    chip: {
      height: CHIP_HEIGHT,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.md,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.subtle,
    },
    chipSelected: {
      borderWidth: 2,
      borderColor: c.primary,
      backgroundColor: c.card,
      // Keeps the outer box 32pt wide-for-wide against an unselected chip, so
      // a row does not jump as chips are tapped.
      paddingHorizontal: spacing.md - 1,
    },
    chipDisabled: {
      opacity: 0.4,
    },
    label: {
      fontSize: 13,
      fontWeight: '600',
      color: c.ink,
    },
    labelSelected: {
      color: c.primary,
      fontWeight: '700',
    },
    count: {
      fontSize: 13,
      fontWeight: '700',
      color: c.inkMuted,
    },
    countSelected: {
      color: c.primary,
    },
    row: {
      flexDirection: 'row',
      gap: spacing.sm,
    },
    rowWrap: {
      flexWrap: 'wrap',
    },
    scrollOuter: {
      flexGrow: 0,
      flexShrink: 0,
    },
  });
}
