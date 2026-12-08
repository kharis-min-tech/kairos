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
import {
  FORM_DEFINITIONS,
  FORM_SUBMISSION_STATUS_LABEL,
  FORM_TYPES,
  FormSubmissionStatus,
  isAwaitingAction,
  type FormType,
} from '@kairos/types';
import {
  DirectoryFilterGroup,
  DirectoryFilterOption,
  DirectoryFilterSheet,
} from '@/components/directory-filter-sheet';
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { api } from '@/lib/api-client';
import {
  submissionMatchesSearch,
  submissionSubject,
  submissionTitle,
  useFormSubmissionsAccount,
} from '@/lib/form-submissions';

type Filters = { formType?: FormType; status?: FormSubmissionStatus };
const STATUS_OPTIONS = Object.values(FormSubmissionStatus);

export default function MyFormSubmissions() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const [search, setSearch] = useState('');
  const [filters, setFilters] = useState<Filters>({});
  const [draft, setDraft] = useState<Filters | null>(null);
  const { memberId } = useFormSubmissionsAccount();
  const submissions = useQuery({
    queryKey: ['me', 'form-submissions', memberId],
    enabled: !!memberId,
    queryFn: async () => (await api.forms.mySubmissions()).data ?? [],
  });

  const allRows = submissions.data ?? [];
  const { formType, status } = filters;
  const rows = allRows.filter((row) =>
    (!formType || row.formType === formType) &&
    (!status || row.status === status) &&
    submissionMatchesSearch(row, search),
  );
  const availableTypes = new Set(allRows.map((row) => row.formType));
  const activeFilters = [
    ...(formType ? [{
      label: FORM_DEFINITIONS[formType].title,
      onRemove: () => setFilters((current) => ({ ...current, formType: undefined })),
    }] : []),
    ...(status ? [{
      label: FORM_SUBMISSION_STATUS_LABEL[status],
      onRemove: () => setFilters((current) => ({ ...current, status: undefined })),
    }] : []),
  ];
  const hasHistory = allRows.length > 0;
  const narrowed = activeFilters.length > 0 || !!search.trim();

  function clearSearchAndFilters() {
    setSearch('');
    setFilters({});
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.iconButton}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>My submissions</Text>
        <View style={styles.iconButton} />
      </View>
      {hasHistory ? (
        <DirectoryToolbar
          searchLabel="Search your submissions"
          value={search}
          onChangeText={setSearch}
          filters={activeFilters}
          expanded={draft !== null}
          onOpenFilters={() => setDraft(filters)}
        />
      ) : null}

      <FlatList
        data={rows}
        keyExtractor={(row) => row.id}
        contentContainerStyle={[styles.container, hasHistory && styles.listContent]}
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
                title={hasHistory && narrowed ? 'No matching submissions' : 'No submissions yet'}
                message={hasHistory && narrowed ? 'Try a different search or clear your filters.' : 'Forms you submit will appear here.'}
              />
              {hasHistory && narrowed ? (
                <Button label="Clear search and filters" variant="outline" onPress={clearSearchAndFilters} />
              ) : null}
            </Card>
          )
        }
      />
      <DirectoryFilterSheet
        visible={draft !== null}
        onClose={() => setDraft(null)}
        onReset={() => setDraft({})}
        onApply={() => {
          if (draft !== null) setFilters(draft);
          setDraft(null);
        }}
      >
        <DirectoryFilterGroup label="Status">
          <DirectoryFilterOption
            label="Any status"
            selected={!draft?.status}
            onPress={() => setDraft((current) => ({ ...current, status: undefined }))}
          />
          {STATUS_OPTIONS.map((option) => (
            <DirectoryFilterOption
              key={option}
              label={FORM_SUBMISSION_STATUS_LABEL[option]}
              selected={draft?.status === option}
              onPress={() => setDraft((current) => ({ ...current, status: option }))}
            />
          ))}
        </DirectoryFilterGroup>
        <DirectoryFilterGroup label="Form type">
          <DirectoryFilterOption
            label="All forms"
            selected={!draft?.formType}
            onPress={() => setDraft((current) => ({ ...current, formType: undefined }))}
          />
          {FORM_TYPES.filter((type) => availableTypes.has(type)).map((type) => (
            <DirectoryFilterOption
              key={type}
              label={FORM_DEFINITIONS[type].title}
              selected={draft?.formType === type}
              onPress={() => setDraft((current) => ({ ...current, formType: type }))}
            />
          ))}
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>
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
    listContent: { paddingTop: spacing.xs },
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
