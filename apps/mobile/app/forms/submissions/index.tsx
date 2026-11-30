import { useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Keyboard,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { Check, ChevronLeft, ChevronRight, SlidersHorizontal, X } from 'lucide-react-native';
import {
  Button,
  Card,
  EmptyState,
  radii,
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
import { DirectorySearch } from '@/components/directory-search';
import { useReduceMotion } from '@/components/motion/use-reduce-motion';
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
  const reducedMotion = useReduceMotion();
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
  const activeFilters = [formType && FORM_DEFINITIONS[formType].title, status && FORM_SUBMISSION_STATUS_LABEL[status]]
    .filter(Boolean)
    .join(' · ');
  const narrowed = !!activeFilters || !!search.trim();

  function openFilters() {
    Keyboard.dismiss();
    setDraft({ formType, status });
  }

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
          <View style={styles.toolbar}>
            <DirectorySearch
              label="Search submissions"
              value={search}
              onChangeText={setSearch}
              style={styles.search}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="Filters"
              accessibilityHint={activeFilters || undefined}
              onPress={openFilters}
              style={({ pressed }) => [styles.filterButton, !!activeFilters && styles.selected, pressed && styles.pressed]}
            >
              <SlidersHorizontal color={activeFilters ? c.primary : c.inkMuted} size={20} />
            </Pressable>
          </View>
          {activeFilters ? (
            <View style={styles.activeFilters}>
              <Text numberOfLines={1} style={styles.activeLabel}>{activeFilters}</Text>
              <Pressable accessibilityRole="button" onPress={() => setFilters({})} hitSlop={8} style={styles.clearButton}>
                <Text style={styles.actionText}>Clear filters</Text>
              </Pressable>
            </View>
          ) : null}
          <FlatList
            data={list}
            keyExtractor={(row) => row.id}
            contentContainerStyle={styles.container}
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

      <Modal
        visible={draft !== null}
        presentationStyle="pageSheet"
        animationType={reducedMotion === false ? 'slide' : 'none'}
        onRequestClose={() => setDraft(null)}
      >
        <SafeAreaView style={styles.safe}>
          <View style={styles.header}>
            <Pressable accessibilityRole="button" accessibilityLabel="Close filters" onPress={() => setDraft(null)} style={styles.iconButton}>
              <X size={21} color={c.ink} />
            </Pressable>
            <Text style={styles.headerTitle}>Filters</Text>
            <Pressable accessibilityRole="button" onPress={() => setDraft({})} style={styles.clearButton}>
              <Text style={styles.actionText}>Reset</Text>
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={styles.container}>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Status</Text>
            <Card padding="none">
              <FilterOption label="Any status" selected={!draft?.status} onPress={() => setDraft((prev) => ({ ...prev, status: undefined }))} />
              {statusOptions.map((value) => (
                <FilterOption
                  key={value}
                  label={FORM_SUBMISSION_STATUS_LABEL[value]}
                  selected={draft?.status === value}
                  onPress={() => setDraft((prev) => ({ ...prev, status: value }))}
                />
              ))}
            </Card>
            <Text accessibilityRole="header" style={styles.sectionTitle}>Form type</Text>
            <Card padding="none">
              <FilterOption label="All forms" selected={!draft?.formType} onPress={() => setDraft((prev) => ({ ...prev, formType: undefined }))} />
              {FORM_TYPES.filter((type) => visibleTypes.includes(type)).map((type) => (
                <FilterOption
                  key={type}
                  label={FORM_DEFINITIONS[type].title}
                  selected={draft?.formType === type}
                  onPress={() => setDraft((prev) => ({ ...prev, formType: type }))}
                />
              ))}
            </Card>
          </ScrollView>
          <View style={styles.sheetFooter}>
            <Pressable
              accessibilityRole="button"
              style={({ pressed }) => [styles.applyButton, pressed && styles.pressed]}
              onPress={() => {
                setFilters(draft ?? {});
                setDraft(null);
              }}
            >
              <Text style={styles.applyLabel}>Apply filters</Text>
            </Pressable>
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

function FilterOption({ label, onPress, selected }: { label: string; onPress: () => void; selected: boolean }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  return (
    <Pressable
      accessibilityRole="radio"
      accessibilityState={{ checked: selected }}
      onPress={onPress}
      style={({ pressed }) => [styles.option, pressed && styles.pressed]}
    >
      <Text style={[styles.optionLabel, selected && styles.actionText]}>{label}</Text>
      {selected ? <Check color={c.primary} size={18} /> : null}
    </Pressable>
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
    toolbar: {
      marginTop: spacing.sm,
      paddingHorizontal: spacing.lg,
      flexDirection: 'row',
      alignItems: 'center',
      gap: spacing.sm,
    },
    search: { flex: 1 },
    filterButton: {
      width: 44,
      height: 44,
      borderRadius: radii.md,
      borderWidth: 1,
      borderColor: c.border,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.card,
    },
    selected: { backgroundColor: c.primaryTint, borderColor: c.primary },
    activeFilters: { marginHorizontal: spacing.lg, gap: spacing.sm, flexDirection: 'row', alignItems: 'center' },
    activeLabel: { ...typography.meta, color: c.inkMuted, flex: 1 },
    clearButton: { minHeight: 44, justifyContent: 'center' },
    actionText: { ...typography.meta, color: c.primary, fontWeight: '600' },
    container: { padding: spacing.lg, paddingBottom: spacing.xxl, gap: spacing.sm },
    sectionTitle: { ...typography.meta, color: c.inkMuted, fontWeight: '600', paddingTop: spacing.sm },
    row: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm },
    rowContent: { flex: 1, gap: spacing.xs },
    rowTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
    rowMeta: { ...typography.meta, color: c.inkMuted },
    pressed: { opacity: 0.72 },
    loading: { marginTop: spacing.xl },
    message: { gap: spacing.sm },
    error: { ...typography.body, color: c.danger },
    accessError: { margin: spacing.lg, gap: spacing.sm },
    option: { flexDirection: 'row', alignItems: 'center', gap: spacing.sm, minHeight: 44, paddingHorizontal: spacing.md },
    optionLabel: { ...typography.body, color: c.ink, flex: 1 },
    sheetFooter: { paddingHorizontal: spacing.lg, paddingVertical: spacing.sm, backgroundColor: c.page },
    applyButton: {
      minHeight: 48,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: c.primary,
      borderRadius: radii.md,
    },
    applyLabel: { ...typography.body, color: c.onPrimary, fontWeight: '600' },
  });
}
