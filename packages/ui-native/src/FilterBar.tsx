import React from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { SlidersHorizontal } from 'lucide-react-native';
import { SearchInput } from './SearchInput';
import { radii, spacing, typography } from './tokens';
import { useColors, useThemedStyles, type ThemeColors } from './theme';

export interface FilterBarProps {
  search?: string;
  /**
   * Omit where the endpoint has no search parameter: a box that only filters
   * the page already fetched tells the user the rest of the table was
   * searched when it was not.
   */
  onSearchChange?: (value: string) => void;
  searchPlaceholder?: string;
  /** Filters currently on, not counting search. Drives the badge. */
  activeCount: number;
  /**
   * What is on, in words: "Active, Ushers". Required once `activeCount` is
   * above zero, and warned about in development when it is missing.
   */
  activeSummary?: string | null;
  /** Omit on a screen that only searches: the button goes with it. */
  onOpenFilters?: () => void;
  /** Clears filters and search together. Hidden while nothing is on. */
  onClear: () => void;
  /**
   * Defaults to whether `onOpenFilters` was given. Pass `false` explicitly
   * only to hide the button on a screen that does have filter state.
   */
  showFilters?: boolean;
  testID?: string;
}

/**
 * The two lines above every list: search, then one line of filter state.
 *
 * Search stays on screen because hiding it is a regression; everything else
 * folds behind this button because a branch scope set twice a year does not
 * earn 80pt of list on every visit.
 */
export function FilterBar({
  search = '',
  onSearchChange,
  searchPlaceholder = 'Search',
  activeCount,
  activeSummary,
  onOpenFilters,
  onClear,
  showFilters = onOpenFilters !== undefined,
  testID,
}: FilterBarProps) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const dirty = activeCount > 0 || search.length > 0;

  if (__DEV__ && !onSearchChange && !showFilters) {
    console.warn('FilterBar has neither a search handler nor filters, so it renders nothing.');
  }

  if (__DEV__ && activeCount > 0 && !activeSummary) {
    // A hidden filter that survives navigation and says nothing is the worst
    // combination this component can be put into, and it is the one you get
    // by leaving the summary out.
    console.warn(
      'FilterBar has active filters but no activeSummary. The collapsed row ' +
        'must name what is on, or a filter the user forgot reads as missing data.',
    );
  }

  return (
    <View style={styles.block} testID={testID}>
      {onSearchChange ? (
        <SearchInput
          value={search}
          onChangeText={onSearchChange}
          placeholder={searchPlaceholder}
          testID={testID ? `${testID}-search` : 'filter-bar-search'}
        />
      ) : null}

      {showFilters && onOpenFilters ? (
        <View style={styles.row}>
          <Pressable
            onPress={onOpenFilters}
            style={styles.button}
            hitSlop={{ top: 6, bottom: 6 }}
            accessibilityRole="button"
            accessibilityLabel={
              activeCount > 0 ? `Filters, ${activeCount} on` : 'Filters'
            }
            testID="filter-bar-open"
          >
            <SlidersHorizontal color={c.primary} size={14} strokeWidth={1.75} />
            <Text style={styles.buttonLabel}>Filters</Text>
            {activeCount > 0 ? (
              <View style={styles.badge}>
                <Text style={styles.badgeLabel}>{activeCount}</Text>
              </View>
            ) : null}
          </Pressable>

          {activeSummary ? (
            <Text style={styles.summary} numberOfLines={1} testID="filter-bar-summary">
              {activeSummary}
            </Text>
          ) : (
            <View style={{ flex: 1 }} />
          )}

          {dirty ? (
            <Pressable
              onPress={onClear}
              hitSlop={8}
              accessibilityRole="button"
              accessibilityLabel="Clear filters and search"
              testID="filter-bar-clear"
            >
              <Text style={styles.clear}>Clear</Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    block: { gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    button: {
      height: 32,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm + 2,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.primary,
      backgroundColor: c.card,
    },
    buttonLabel: { fontSize: 13, fontWeight: '600', color: c.primary },
    badge: {
      minWidth: 16,
      height: 16,
      paddingHorizontal: 4,
      borderRadius: radii.xs,
      backgroundColor: c.primary,
      alignItems: 'center',
      justifyContent: 'center',
    },
    badgeLabel: { fontSize: 11, fontWeight: '700', color: c.onPrimary },
    summary: { ...typography.meta, color: c.inkMuted, flex: 1 },
    clear: { ...typography.meta, color: c.primary, fontWeight: '600' },
  });
}
