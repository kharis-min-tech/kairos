import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet, type StyleProp, type ViewStyle } from 'react-native';
import { ChevronDown } from 'lucide-react-native';
import { PickerSheet, type PickerOption } from './PickerSheet';
import { radii, spacing, typography } from './tokens';
import { useColors, useThemedStyles, type ThemeColors } from './theme';

/**
 * A form field that opens a `PickerSheet`. The mobile answer to a `<select>`.
 *
 * Eight form screens had built this as a local `PickerField` plus a local
 * `ValuePickerSheet`, two of them byte-identical, and one of them exported its
 * copy, so somebody meant to share it and stopped. The sheet half of that
 * duplication was already solved by `PickerSheet`; this is the field half,
 * with the sheet wired in so a caller holds no open state of its own.
 *
 * **The chevron points down, where the eight copies pointed right.** A right
 * chevron is the navigation affordance used by every row in this app that
 * pushes a screen, and this pushes nothing: it opens a sheet in place. The
 * change is deliberate and it is the one visible difference at the eight
 * call sites.
 *
 * Single value only. Multi-select belongs to `PickerSheet` directly, where the
 * caller owns the array and the Done button means something; a field showing
 * "3 selected" is a worse control than the sheet it opens.
 *
 * For picking a *person*, use `MemberPickerSheet`. That searches the directory
 * endpoint rather than a loaded list, which is a different problem.
 */
export interface SelectProps {
  /** The selected option's id, or null for none. */
  value: string | null;
  options: PickerOption[];
  onChange: (value: string) => void;
  /** Shown in the field while nothing is selected, e.g. "Choose a branch". */
  placeholder: string;
  /** Sheet heading. Defaults to the placeholder, which is usually right. */
  sheetTitle?: string;
  sheetSubtitle?: string;
  /** Validation message under the field. Also reds the field's border. */
  error?: string;
  disabled?: boolean;
  /** Filters the loaded options. Set it once the set can reach about ten. */
  searchable?: boolean;
  searchPlaceholder?: string;
  loading?: boolean;
  emptyMessage?: string;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

/**
 * The field half of `Select`, without a sheet.
 *
 * Exported because a handful of forms pair the same field with
 * `MemberPickerSheet` instead, which searches the member directory rather than
 * a loaded list and so cannot be driven by `Select`. Those sites had each
 * defined this field locally; now they press the shared one and open their own
 * sheet. If you are picking from a list you already hold, use `Select` and let
 * it own the sheet.
 */
export interface SelectFieldProps {
  /** The label of whatever is selected. Empty shows the placeholder. */
  value: string;
  placeholder: string;
  /** Omit, or pass `disabled`, to make the field inert. */
  onPress?: () => void;
  error?: string;
  disabled?: boolean;
  /** Replaces the chevron. Used for a clear button on an optional value. */
  accessory?: React.ReactNode;
  accessibilityLabel?: string;
  /** Defaults to false. The sheet-backed `Select` sets it while open. */
  expanded?: boolean;
  style?: StyleProp<ViewStyle>;
  testID?: string;
}

export function SelectField({
  value,
  placeholder,
  onPress,
  error,
  disabled = false,
  accessory,
  accessibilityLabel,
  expanded = false,
  style,
  testID,
}: SelectFieldProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const inert = disabled || !onPress;
  return (
    <View style={[{ gap: spacing.xs }, style]}>
      <Pressable
        onPress={onPress}
        disabled={inert}
        accessibilityRole="button"
        accessibilityState={{ disabled: inert, expanded }}
        accessibilityLabel={accessibilityLabel ?? (value ? `${placeholder}: ${value}` : placeholder)}
        style={[styles.field, !!error && styles.fieldError, disabled && styles.fieldDisabled]}
        testID={testID}
      >
        <Text style={value ? styles.value : styles.placeholder} numberOfLines={1}>
          {value || placeholder}
        </Text>
        {accessory ?? (inert ? null : <ChevronDown color={c.inkFaded} size={16} strokeWidth={1.5} />)}
      </Pressable>
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

export function Select({
  value,
  options,
  onChange,
  placeholder,
  sheetTitle,
  sheetSubtitle,
  error,
  disabled = false,
  searchable = false,
  searchPlaceholder,
  loading = false,
  emptyMessage,
  style,
  testID,
}: SelectProps) {
  const [open, setOpen] = useState(false);

  const selected = value ? options.find((o) => o.id === value) : undefined;
  // A selected id with no matching option is a loading list or a stale value,
  // not an error to render. Showing the placeholder is honest; showing the raw
  // id is not.
  const shown = selected?.label ?? '';

  return (
    <View style={style}>
      <SelectField
        value={shown}
        placeholder={placeholder}
        onPress={() => setOpen(true)}
        error={error}
        disabled={disabled}
        expanded={open}
        testID={testID}
      />

      <PickerSheet
        open={open}
        onClose={() => setOpen(false)}
        title={sheetTitle ?? placeholder}
        subtitle={sheetSubtitle}
        options={options}
        selectedIds={value ? [value] : []}
        onChange={([first]) => {
          // Checked against undefined, NOT for truthiness. An empty string is
          // a legitimate id: `membership/[id]/sessions.tsx` offers "No teacher
          // assigned" as a choosable row, and `if (first)` would drop that
          // selection without a sound.
          //
          // `noUncheckedIndexedAccess` is on in this package, so the check is
          // also what the compiler requires rather than only belt and braces.
          // Single-select `PickerSheet` always hands back exactly one id and
          // does not fire at all when the sheet is dismissed, so an empty
          // array is not reachable today; do not read this as handling
          // dismissal, because dismissal never gets here.
          if (first !== undefined) onChange(first);
        }}
        searchable={searchable}
        searchPlaceholder={searchPlaceholder}
        loading={loading}
        emptyMessage={emptyMessage}
        testID={testID ? `${testID}-sheet` : undefined}
      />
    </View>
  );
}

const makeStyles = (c: ThemeColors) =>
  StyleSheet.create({
    field: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      backgroundColor: c.card,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: radii.md,
    },
    fieldError: { borderColor: c.danger },
    fieldDisabled: { backgroundColor: c.subtle, opacity: 0.7 },
    value: { ...typography.body, color: c.ink, flex: 1 },
    placeholder: { ...typography.body, color: c.inkFaded, flex: 1 },
    error: { ...typography.meta, color: c.danger },
  });
