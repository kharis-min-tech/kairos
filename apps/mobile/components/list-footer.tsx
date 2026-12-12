import { View, Text, StyleSheet } from 'react-native';
import { Button, spacing, typography, useThemedStyles, type ThemeColors } from '@kairos/ui-native';

export interface ListFooterProps {
  /** The result of `usePagedQuery`. */
  query: {
    rows: unknown[];
    total: number;
    hasNextPage: boolean;
    isFetchingNextPage: boolean;
    fetchNextPage: () => void;
  };
  /** What the rows are, for the count line: "412 submissions". */
  noun: string;
}

/**
 * The foot of a paged mobile list: how many of the total are loaded, and a
 * load-more when there are more.
 *
 * The count line is not decoration. Without it a screen showing fifty rows
 * looks the same whether fifty is all of them or the first fifty of four
 * hundred, and on mobile there is no scrollbar to hint otherwise. It is
 * suppressed when everything fits, because "showing 7 of 7" is noise.
 */
export function ListFooter({ query, noun }: ListFooterProps) {
  const styles = useThemedStyles(makeStyles);
  const shown = query.rows.length;
  const more = query.hasNextPage;

  if (!more && shown >= query.total) return null;

  return (
    <View style={styles.wrap}>
      <Text style={styles.count}>
        Showing {shown} of {query.total} {noun}
      </Text>
      {more ? (
        <Button
          label={query.isFetchingNextPage ? 'Loading…' : 'Load more'}
          variant="secondary"
          onPress={() => query.fetchNextPage()}
          loading={query.isFetchingNextPage}
          disabled={query.isFetchingNextPage}
        />
      ) : null}
    </View>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    wrap: {
      gap: spacing.sm,
      paddingTop: spacing.sm,
    },
    count: {
      ...typography.meta,
      color: c.inkMuted,
      textAlign: 'center',
    },
  });
}
