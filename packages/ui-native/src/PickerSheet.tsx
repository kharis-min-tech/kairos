import React, { useMemo, useState } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import { Check } from 'lucide-react-native';
import { Sheet } from './Sheet';
import { Button } from './Button';
import { SearchInput } from './SearchInput';
import { radii, spacing, typography } from './tokens';
import { useColors, useThemedStyles, type ThemeColors } from './theme';

export interface PickerOption {
  id: string;
  label: string;
  /** Second line: what kind of thing this is, or how many it holds. */
  meta?: string | null;
  disabled?: boolean;
}

export interface PickerSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  options: PickerOption[];
  /** Selected ids. At most one entry unless `multiple`. */
  selectedIds: string[];
  multiple?: boolean;
  onChange: (ids: string[]) => void;
  /** Filters the loaded options by label. Set it once a set can reach about ten. */
  searchable?: boolean;
  searchPlaceholder?: string;
  loading?: boolean;
  /** Shown when nothing matches, or when there is nothing to show. */
  emptyMessage?: string;
  doneLabel?: string;
  testID?: string;
}

/**
 * The list picker a `FilterRow` opens, and the answer to the eight-value rule.
 *
 * Single select closes on tap, because the choice is complete the moment it is
 * made. Multi select stays open and commits on Done, because it is not.
 *
 * Search filters the options already in hand rather than asking the server:
 * every caller so far is picking from an enumerable set that is cheap to load
 * whole. Picking a person is a different problem and `MemberPickerSheet`
 * already solves it against the directory endpoint.
 */
export function PickerSheet({
  open,
  onClose,
  title,
  subtitle,
  options,
  selectedIds,
  multiple = false,
  onChange,
  searchable = false,
  searchPlaceholder = 'Search',
  loading = false,
  emptyMessage = 'Nothing to choose from.',
  doneLabel = 'Done',
  testID,
}: PickerSheetProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const [query, setQuery] = useState('');

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) => o.label.toLowerCase().includes(q));
  }, [options, query]);

  function toggle(id: string) {
    if (!multiple) {
      onChange([id]);
      onClose();
      return;
    }
    onChange(
      selectedIds.includes(id) ? selectedIds.filter((s) => s !== id) : [...selectedIds, id],
    );
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={title}
      subtitle={subtitle}
      // Single select needs no footer: the tap is the commit, and a Done
      // button under a closed sheet would never be pressed.
      footer={multiple ? <Button label={doneLabel} onPress={onClose} fullWidth /> : undefined}
      testID={testID}
    >
      {searchable ? (
        <View style={styles.searchWrap}>
          <SearchInput
            value={query}
            onChangeText={setQuery}
            placeholder={searchPlaceholder}
            testID={testID ? `${testID}-search` : undefined}
          />
        </View>
      ) : null}

      {loading ? (
        <ActivityIndicator color={c.primary} style={{ marginVertical: spacing.lg }} />
      ) : shown.length === 0 ? (
        <Text style={styles.empty}>
          {query.trim() ? `Nothing matched "${query.trim()}".` : emptyMessage}
        </Text>
      ) : (
        shown.map((o) => {
          const selected = selectedIds.includes(o.id);
          return (
            <Pressable
              key={o.id}
              onPress={o.disabled ? undefined : () => toggle(o.id)}
              disabled={o.disabled}
              style={[styles.row, o.disabled && styles.rowDisabled]}
              accessibilityRole={multiple ? 'checkbox' : 'radio'}
              accessibilityState={{ checked: selected, disabled: !!o.disabled }}
              accessibilityLabel={o.meta ? `${o.label}, ${o.meta}` : o.label}
              testID={testID ? `${testID}-option-${o.id}` : undefined}
            >
              <View
                style={[
                  styles.box,
                  multiple ? styles.boxSquare : styles.boxRound,
                  selected && styles.boxSelected,
                ]}
              >
                {selected ? (
                  multiple ? (
                    <Check color={c.onPrimary} size={13} strokeWidth={3} />
                  ) : (
                    <View style={styles.dot} />
                  )
                ) : null}
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.label} numberOfLines={1}>
                  {o.label}
                </Text>
                {o.meta ? (
                  <Text style={styles.meta} numberOfLines={1}>
                    {o.meta}
                  </Text>
                ) : null}
              </View>
            </Pressable>
          );
        })
      )}
    </Sheet>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    searchWrap: { paddingBottom: spacing.sm },
    row: {
      minHeight: 48,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: StyleSheet.hairlineWidth,
      borderBottomColor: c.divider,
    },
    rowDisabled: { opacity: 0.4 },
    box: {
      width: 20,
      height: 20,
      borderWidth: 2,
      borderColor: c.borderStrong,
      alignItems: 'center',
      justifyContent: 'center',
    },
    boxSquare: { borderRadius: radii.sm },
    boxRound: { borderRadius: 10 },
    boxSelected: { borderColor: c.primary, backgroundColor: c.primary },
    dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: c.onPrimary },
    label: { ...typography.body, color: c.ink, fontWeight: '500' },
    meta: { ...typography.meta, color: c.inkMuted },
    empty: {
      ...typography.body,
      color: c.inkMuted,
      textAlign: 'center',
      paddingVertical: spacing.lg,
    },
  });
}
