import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  StyleSheet,
  Text,
  View,
} from 'react-native';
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
import { DirectoryToolbar } from '@/components/directory-toolbar';
import { DirectoryFilterGroup, DirectoryFilterOption, DirectoryFilterSheet } from '@/components/directory-filter-sheet';
import { api } from '@/lib/api-client';
import { useRequireCapability } from '@/lib/capabilities';
import {
  submissionMatchesSearch,
  submissionSubject,
  submissionTitle,
  useFormReviewAccess,
  useFormSubmissionsAccount,
} from '@/lib/form-submissions';

type Filters = { formType?: FormType; status?: FormSubmissionStatus };
const statusOptions = Object.values(FormSubmissionStatus);

export default function FormsSubmissions() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const [filters, setFilters] = useState<Filters>({});
  const [draft, setDraft] = useState<Filters | null>(null);
  const [search, setSearch] = useState('');

  const { memberId, branchId } = useFormSubmissionsAccount();
  const access = useFormReviewAccess();
  const visibleTypes = access.data?.visibleFormTypes ?? [];
  const canReview = visibleTypes.length > 0;
  useRequireCapability(!access.isSuccess || canReview, '/my-form-submissions');

  const formType = filters.formType && visibleTypes.includes(filters.formType) ? filters.formType : undefined;
  const status = filters.status;
  const rows = useQuery({
    queryKey: ['forms', 'submissions', 'review', memberId, branchId, formType, status],
    enabled: canReview,
    queryFn: async () => (await api.forms.submissions.list({ formType, status })).data ?? [],
  });

  const list = (rows.data ?? []).filter((row) => submissionMatchesSearch(row, search));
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
  const narrowed = activeFilters.length > 0 || !!search.trim();

  function clearFilters() {
    setFilters({});
    setSearch('');
  }

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Go back" onPress={() => router.back()} style={styles.iconButton}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Form submissions</Text>
        <View style={styles.iconButton} />
      </View>

      {access.isError ? (
        <Card padding="md" style={styles.accessError}>
          <Text style={styles.error}>Couldn’t check access to submissions.</Text>
          <Button label="Try again" variant="outline" onPress={() => void access.refetch()} />
        </Card>
      ) : !canReview ? (
        <ActivityIndicator color={c.primary} style={styles.loading} />
      ) : (
        <>
          <DirectoryToolbar
            searchLabel="Search submissions"
            value={search}
            onChangeText={setSearch}
            filters={activeFilters}
            expanded={draft !== null}
            onOpenFilters={() => setDraft({ formType, status })}
          />
          <FlatList
            data={list}
            keyExtractor={(row) => row.id}
            contentContainerStyle={[styles.container, styles.listContent]}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            refreshing={rows.isRefetching}
            onRefresh={() => void rows.refetch()}
            renderItem={({ item }) => {
              const subject = submissionSubject(item);
              const title = submissionTitle(item);
              return (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => router.push(`/forms/submissions/${item.id}`)}
                  style={({ pressed }) => pressed && styles.pressed}
                >
                  <Card padding="md" style={styles.row}>
                    <View style={styles.rowContent}>
                      <Text style={styles.rowTitle} numberOfLines={1}>{subject ?? title}</Text>
                      <Text style={styles.rowMeta}>
                        {[subject && title, item.branchName, formatShortDate(item.createdAt)]
                          .filter(Boolean).join(' · ')}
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
              rows.isPending ? (
                <ActivityIndicator color={c.primary} style={styles.loading} />
              ) : rows.isError ? (
                <Card padding="md" style={styles.message}>
                  <Text style={styles.error}>Couldn’t load submissions.</Text>
                  <Button label="Try again" variant="outline" onPress={() => void rows.refetch()} />
                </Card>
              ) : (
                <Card padding="md" style={styles.message}>
                  <EmptyState
                    title={narrowed ? 'No matching submissions' : 'No submissions yet'}
                    message={narrowed ? 'Try a different search or clear your filters.' : 'New form submissions will appear here.'}
                  />
                  {narrowed ? <Button label="Clear search and filters" variant="outline" onPress={clearFilters} /> : null}
                </Card>
              )
            }
          />
        </>
      )}

      <DirectoryFilterSheet
        visible={draft !== null}
        onClose={() => setDraft(null)}
        onReset={() => setDraft({})}
        onApply={() => {
          setFilters(draft ?? {});
          setDraft(null);
        }}
      >
        <DirectoryFilterGroup label="Status">
          <DirectoryFilterOption label="Any status" selected={!draft?.status} onPress={() => setDraft((prev) => ({ ...prev, status: undefined }))} />
          {statusOptions.map((value) => (
            <DirectoryFilterOption
              key={value}
              label={FORM_SUBMISSION_STATUS_LABEL[value]}
              selected={draft?.status === value}
              onPress={() => setDraft((prev) => ({ ...prev, status: value }))}
            />
          ))}
        </DirectoryFilterGroup>
        <DirectoryFilterGroup label="Form type">
          <DirectoryFilterOption label="All forms" selected={!draft?.formType} onPress={() => setDraft((prev) => ({ ...prev, formType: undefined }))} />
          {FORM_TYPES.filter((type) => visibleTypes.includes(type)).map((type) => (
            <DirectoryFilterOption
              key={type}
              label={FORM_DEFINITIONS[type].title}
              selected={draft?.formType === type}
              onPress={() => setDraft((prev) => ({ ...prev, formType: type }))}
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
    headerTitle: { ...typography.cardTitle, color: c.ink, flex: 1, textAlign: 'center' },
    iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
    container: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
    listContent: { paddingTop: spacing.xs },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowContent: { flex: 1, gap: spacing.xs },
    rowTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
    rowMeta: { ...typography.meta, color: c.inkMuted },
    pressed: { opacity: 0.72 },
    loading: { marginTop: spacing.xl },
    message: { gap: spacing.sm },
    error: { ...typography.body, color: c.danger },
    accessError: { margin: spacing.lg, gap: spacing.sm },
  });
}
