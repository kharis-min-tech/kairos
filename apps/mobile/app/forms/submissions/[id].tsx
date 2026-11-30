import { ActivityIndicator, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { ChevronLeft } from 'lucide-react-native';
import {
  Button,
  Card,
  spacing,
  StatusText,
  typography,
  useColors,
  useThemedStyles,
  type ThemeColors,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import { FORM_SUBMISSION_STATUS_LABEL, isAwaitingAction } from '@kairos/types';
import { api } from '@/lib/api-client';
import { submissionAnswers, submissionTitle, useFormSubmissionsAccount } from '@/lib/form-submissions';

export default function SubmissionDetail() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  const { memberId, branchId } = useFormSubmissionsAccount();

  const submission = useQuery({
    queryKey: ['forms', 'submissions', 'detail', memberId, branchId, id],
    enabled: !!id && !!memberId,
    queryFn: async () => (await api.forms.submissions.get(id)).data ?? null,
  });

  const row = submission.isError ? null : submission.data;
  const groups = row ? submissionAnswers(row) : [];

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.iconButton}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Submission</Text>
        <View style={styles.iconButton} />
      </View>

      <ScrollView contentContainerStyle={styles.container}>
        {submission.isLoading ? (
          <ActivityIndicator color={c.primary} style={styles.loading} />
        ) : !row ? (
          <Card padding="md" style={styles.message}>
            <Text style={styles.error}>Couldn’t load this submission.</Text>
            {id ? <Button label="Try again" variant="outline" onPress={() => void submission.refetch()} /> : null}
          </Card>
        ) : (
          <>
            <Card padding="md" style={styles.message}>
              <View style={styles.metaRow}>
                <Text accessibilityRole="header" style={styles.formTitle}>{submissionTitle(row)}</Text>
                <StatusText
                  label={FORM_SUBMISSION_STATUS_LABEL[row.status] ?? row.status}
                  awaiting={isAwaitingAction('formSubmission', row.status)}
                />
              </View>
              <Text style={styles.metaText}>
                Submitted {formatShortDate(row.createdAt)}
                {row.branchName ? ` · ${row.branchName}` : ''}
              </Text>
            </Card>

            {groups.map((group) => (
              <View key={group.key} style={styles.section}>
                <Text accessibilityRole="header" style={styles.sectionTitle}>{group.label}</Text>
                {group.rows.map((answers, index) => (
                  <Card padding="md" key={index} style={styles.answerCard}>
                    {group.itemLabel ? (
                      <Text style={styles.itemTitle}>{group.itemLabel} {index + 1}</Text>
                    ) : null}
                    {answers.map((answer) => (
                      <View key={answer.key} style={styles.answer}>
                        <Text style={styles.answerLabel}>{answer.label}</Text>
                        <Text selectable style={styles.answerValue}>{answer.value}</Text>
                      </View>
                    ))}
                  </Card>
                ))}
              </View>
            ))}
            {groups.length === 0 ? (
              <Card padding="md">
                <Text style={styles.metaText}>No answers recorded.</Text>
              </Card>
            ) : null}
          </>
        )}
      </ScrollView>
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
    container: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.lg },
    loading: { marginTop: spacing.xl },
    message: { gap: spacing.sm },
    metaRow: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    formTitle: { ...typography.cardTitle, color: c.ink, flex: 1 },
    metaText: { ...typography.meta, color: c.inkMuted },
    section: { gap: spacing.sm },
    sectionTitle: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },
    itemTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
    answerCard: { gap: spacing.md },
    answer: { gap: 2 },
    answerLabel: { ...typography.meta, color: c.inkMuted, fontWeight: '600' },
    answerValue: { ...typography.body, color: c.ink },
    error: { ...typography.body, color: c.danger },
  });
}
