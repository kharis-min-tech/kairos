import { useState } from 'react';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import {
  Button,
  Card,
  EmptyState,
  spacing,
  StatusText,
  typography,
  useColors,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import { FORM_SUBMISSION_STATUS_LABEL, isAwaitingAction } from '@kairos/types';
import { DirectorySearch } from '@/components/directory-search';
import { api } from '@/lib/api-client';
import {
  submissionMatchesSearch,
  submissionSubject,
  submissionTitle,
  useFormSubmissionsAccount,
} from '@/lib/form-submissions';

export default function MyFormSubmissions() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const { memberId } = useFormSubmissionsAccount();
  const submissions = useQuery({
    queryKey: ['me', 'form-submissions', memberId],
    enabled: !!memberId,
    queryFn: async () => (await api.forms.mySubmissions()).data ?? [],
  });

  const rows = (submissions.data ?? []).filter((row) => submissionMatchesSearch(row, search));

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.iconButton}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>My submissions</Text>
        <View style={styles.iconButton} />
      </View>
      {submissions.data?.length ? (
        <DirectorySearch
          label="Search your submissions"
          value={search}
          onChangeText={setSearch}
          style={styles.search}
        />
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshing={submissions.isRefetching}
        onRefresh={() => void submissions.refetch()}
        renderItem={({ item }) => {
          const subject = submissionSubject(item);
          return (
            <Pressable
              accessibilityRole="button"
              onPress={() => router.push(`/forms/submissions/${item.id}`)}
              style={({ pressed }) => pressed && styles.pressed}
            >
              <Card padding="md" style={styles.row}>
                <View style={styles.rowContent}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{submissionTitle(item)}</Text>
                  {subject ? <Text style={styles.rowMeta}>{subject}</Text> : null}
                  <Text style={styles.rowMeta}>
                    {[formatShortDate(item.createdAt), item.branchName].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <StatusText
                  label={FORM_SUBMISSION_STATUS_LABEL[item.status] ?? item.status}
                  awaiting={isAwaitingAction('formSubmission', item.status)}
                />
                <ChevronRight color={c.inkFaded} size={16} strokeWidth={1.5} />
              </Card>
            </Pressable>
          );
        }}
        ListEmptyComponent={
          submissions.isPending ? (
            <ActivityIndicator color={c.primary} style={styles.loading} />
          ) : submissions.isError ? (
            <Card padding="md" style={styles.message}>
              <Text style={styles.error}>Couldn’t load your submissions.</Text>
              <Button label="Try again" variant="outline" onPress={() => void submissions.refetch()} />
            </Card>
          ) : (
            <Card padding="md" style={styles.message}>
              <EmptyState
                title={search.trim() ? 'No matching submissions' : 'No submissions yet'}
                message={search.trim() ? 'Try a different name or form title.' : 'Forms you submit will appear here.'}
              />
              {search.trim() ? <Button label="Clear search" variant="outline" onPress={() => setSearch('')} /> : null}
            </Card>
          )
        }
      />
    </SafeAreaView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    safe: { flex: 1, backgroundColor: c.page },
    header: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      minHeight: 52,
    },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    headerTitle: { ...typography.cardTitle, color: c.ink, flex: 1, textAlign: 'center' },
    search: { marginTop: spacing.sm, marginHorizontal: spacing.lg },
    container: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowContent: { flex: 1, gap: 2 },
    rowTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
    rowMeta: { ...typography.meta, color: c.inkMuted },
    pressed: { opacity: 0.72 },
    loading: { marginTop: spacing.xl },
    message: { gap: spacing.sm },
    error: { ...typography.body, color: c.danger },
  });
}
