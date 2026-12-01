import { Keyboard, Pressable, StyleSheet, Text, View } from 'react-native';
import { MapPin, SlidersHorizontal, X } from 'lucide-react-native';
import { radii, spacing, typography, useTheme, useThemedStyles, type ThemeColors } from '@kairos/ui-native';
import { DirectorySearch } from './directory-search';

interface ActiveFilter {
  label: string;
  onRemove: () => void;
}

export function DirectoryToolbar({
  searchLabel,
  value,
  onChangeText,
  scope,
  filters,
  expanded,
  onOpenFilters,
}: {
  searchLabel: string;
  value: string;
  onChangeText: (value: string) => void;
  scope?: string;
  filters: ActiveFilter[];
  expanded: boolean;
  onOpenFilters: () => void;
}) {
  const styles = useThemedStyles(makeStyles);
  const { colors, scheme } = useTheme();
  const accent = scheme === 'dark' ? colors.primaryLight : colors.primary;
  const count = filters.length;

  return (
    <View style={styles.toolbar}>
      <View style={styles.searchRow}>
        <DirectorySearch label={searchLabel} value={value} onChangeText={onChangeText} style={styles.search} />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Filters"
          accessibilityHint={count ? `${count} active` : undefined}
          accessibilityState={{ expanded }}
          onPress={() => {
            Keyboard.dismiss();
            onOpenFilters();
          }}
          style={({ pressed }) => [styles.filter, count > 0 && styles.active, pressed && styles.pressed]}
        >
          <SlidersHorizontal color={count ? accent : colors.inkMuted} size={17} strokeWidth={1.8} />
          <Text style={[styles.filterText, count > 0 && { color: accent }]}>
            {count ? `Filter (${count})` : 'Filter'}
          </Text>
        </Pressable>
      </View>
      {scope || count ? (
        <View style={styles.chips}>
          {scope ? (
            <View style={styles.scope}>
              <MapPin color={colors.inkMuted} size={15} strokeWidth={1.7} />
              <Text style={styles.scopeLabel}>{scope}</Text>
            </View>
          ) : null}
          {filters.map((filter) => (
            <Pressable
              key={filter.label}
              accessibilityRole="button"
              accessibilityLabel={`Remove ${filter.label} filter`}
              onPress={filter.onRemove}
              style={({ pressed }) => [styles.chipTouch, pressed && styles.pressed]}
            >
              <View style={styles.chip}>
                <Text style={[styles.filterText, { color: accent }]}>{filter.label}</Text>
                <X color={accent} size={14} strokeWidth={1.8} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    toolbar: { paddingHorizontal: spacing.lg, marginBottom: spacing.sm },
    searchRow: { flexDirection: 'row', alignItems: 'stretch', gap: spacing.sm },
    search: { flex: 1 },
    filter: {
      minHeight: 44,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderWidth: 1,
      borderRadius: radii.md,
      borderColor: c.border,
      backgroundColor: c.card,
    },
    filterText: { ...typography.meta, flexShrink: 1, fontWeight: '600', color: c.ink },
    active: { borderColor: c.primary, backgroundColor: c.primaryTint },
    chips: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: spacing.sm },
    scope: { flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: spacing.xs },
    scopeLabel: { ...typography.meta, flexShrink: 1, color: c.inkMuted },
    chipTouch: { minHeight: 44, maxWidth: '100%', justifyContent: 'center', borderRadius: radii.md },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.xs,
      paddingVertical: spacing.xs,
      paddingHorizontal: spacing.sm,
      borderRadius: radii.md,
      backgroundColor: c.primaryTint,
    },
    pressed: { opacity: 0.65 },
  });
}
