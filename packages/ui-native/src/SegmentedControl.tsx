import React from 'react';
import { View, Text, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { radii, spacing, shadows, typography } from './tokens';
import { useThemedStyles, type ThemeColors } from './theme';

/**
 * One row, two to four mutually exclusive views of the same list.
 *
 * Two screens had built this, and the difference between them was noise: 2pt
 * of gap against 3, shadow opacity 0.04 against 0.05, a 13pt medium label
 * against an 11pt semibold one, and an active label that was ink in one and
 * primary in the other. The geometry here is `(tabs)/community.tsx`'s, which
 * is the one that read as a real control.
 *
 * **Selection is the raised surface, not the colour.** The active segment sits
 * on `card` with the ambient card shadow while the track stays `subtle`, which
 * is how both iOS and Material mark it, and the label only changes weight.
 * Colouring the active label primary as well, which one of the two screens
 * did, says the same thing twice and makes the row read as a set of links.
 *
 * This is not a filter. Segments partition one list into views that are always
 * all present; a filter narrows a list and can match nothing. Use `ChipRow`
 * for that, and note that `CHIP_MAX_VALUES` applies there and not here: four
 * segments is already too many for the width of a phone.
 */
export const SEGMENTED_MAX_SEGMENTS = 4;

export interface SegmentedOption<T extends string = string> {
  value: T;
  label: string;
  /** Refuses the tap and dims the segment. The segment still shows. */
  disabled?: boolean;
}

export interface SegmentedControlProps<T extends string = string> {
  options: SegmentedOption<T>[];
  value: T;
  onChange: (value: T) => void;
  /** Dims and refuses every segment, for the length of a mutation. */
  disabled?: boolean;
  style?: StyleProp<ViewStyle>;
  /** Names the group for a screen reader, e.g. "Which people to show". */
  accessibilityLabel?: string;
  testID?: string;
}

export function SegmentedControl<T extends string = string>({
  options,
  value,
  onChange,
  disabled = false,
  style,
  accessibilityLabel,
  testID,
}: SegmentedControlProps<T>) {
  const styles = useThemedStyles(makeStyles);

  if (__DEV__ && options.length > SEGMENTED_MAX_SEGMENTS) {
    console.warn(
      `SegmentedControl: ${options.length} segments is more than ${SEGMENTED_MAX_SEGMENTS}. ` +
        `They will not fit a phone's width legibly. Consider a PickerSheet.`,
    );
  }

  return (
    <View
      style={[styles.track, style]}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
      testID={testID}
    >
      {options.map((option) => {
        const active = option.value === value;
        const off = disabled || option.disabled;
        return (
          <Pressable
            key={option.value}
            onPress={() => {
              // Re-tapping the active segment is a no-op rather than a
              // re-render: a segment is a view, and you are already on it.
              if (off || active) return;
              onChange(option.value);
            }}
            // Not `disabled`, so a screen reader still reads a segment that is
            // merely unavailable rather than skipping past it.
            accessibilityRole="tab"
            accessibilityState={{ selected: active, disabled: !!off }}
            style={[styles.segment, active && styles.segmentActive, off && !active && styles.off]}
            testID={testID ? `${testID}-${option.value}` : undefined}
          >
            <Text style={[styles.label, active && styles.labelActive]} numberOfLines={1}>
              {option.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    track: {
      flexDirection: 'row',
      backgroundColor: c.subtle,
      borderRadius: radii.md,
      padding: 3,
      gap: 2,
    },
    segment: {
      flex: 1,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: spacing.sm,
      borderRadius: radii.sm,
    },
    segmentActive: {
      backgroundColor: c.card,
      ...shadows.card,
    },
    off: { opacity: 0.5 },
    label: {
      ...typography.meta,
      color: c.inkMuted,
      fontWeight: '600',
    },
    labelActive: { color: c.ink, fontWeight: '700' },
  });
