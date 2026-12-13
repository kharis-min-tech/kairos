import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  Pressable,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useRouter } from 'expo-router';
import { ChevronLeft, ChevronRight } from 'lucide-react-native';
import {
  EmptyState,
  Card,
  Chip,
  ChipRow,
  FilterBar,
  FilterGroup,
  FilterRow,
  FilterSheet,
  PickerSheet,
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
  StatusText,
} from '@kairos/ui-native';
import { formatShortDate } from '@kairos/core';
import type { FormSubmission, FormSubmissionStatus, FormType } from '@kairos/types';
import { FORM_SUBMISSION_STATUS_LABEL, isAwaitingAction } from '@kairos/types';
import { api } from '@/lib/api-client';
import { usePagedQuery } from '@/lib/use-paged-query';
import { ListFooter } from '@/components/list-footer';
import { useCapabilities, useRequireCapability } from '@/lib/capabilities';
import { useAuthStore } from '@/store/auth';
import { summarise, useFilterSheets, useListFilters } from '@/lib/list-filters';

const FORM_LABEL: Record<string, string> = {
  altar_call: 'Altar call',
  baptism: 'Baptism',
  testimony: 'Testimony',
  baby_naming: 'Baby naming',
  baby_dedication: 'Baby dedication',
  first_time_visitor: 'First-timer',
  signature_request: 'Signature request',
  marriage_pack: 'Marriage pack',
  kgroup_host: 'K-group host',
};

// Nine form types and rising, so this one sits behind a row and a picker
// rather than a chip row. The labels are the full ones from FORM_LABEL: a
// picker row has the width for "Baby dedication" where a chip did not.
const FORM_TYPE_OPTIONS = Object.keys(FORM_LABEL).map((k) => ({
  id: k,
  label: FORM_LABEL[k],
}));

type SubmissionStatusFilter = 'all' | 'new' | 'reviewed' | 'converted' | 'dismissed';

const STATUS_LABEL: Record<SubmissionStatusFilter, string> = {
  all: 'Any',
  new: 'New',
  reviewed: 'Reviewed',
  converted: 'Converted',
  dismissed: 'Dismissed',
};

const DEFAULT_FILTERS = {
  formType: null as FormType | null,
  status: 'all' as SubmissionStatusFilter,
};

export default function FormsSubmissions() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const { filters, setFilter, clear, activeCount } = useListFilters(
    'form-submissions',
    DEFAULT_FILTERS,
  );
  const sheets = useFilterSheets<'formType'>();
  const formTypeLabel = filters.formType ? FORM_LABEL[filters.formType] ?? filters.formType : null;

  const caps = useCapabilities();
  const branchId = useAuthStore((s) => s.user?.homeBranchId ?? null);
  // Reviewing everyone's submissions is a leader tool — members hit
  // /my-form-submissions for their own. Redirect them there instead of
  // letting them stare at an empty branch-scoped list.
  const canAccess =
    caps.systemRole === 'admin' ||
    (!!branchId && caps.has('branch:write', { kind: 'branch', id: branchId }));
  useRequireCapability(canAccess, '/my-form-submissions');

  const rows = usePagedQuery<FormSubmission>({
    queryKey: ['forms', 'submissions', { formType: filters.formType, status: filters.status }],
    fetchPage: (page, limit) =>
      api.forms.submissions.list({
        formType: filters.formType ?? undefined,
        status: filters.status === 'all' ? undefined : filters.status,
        page,
        limit,
      }),
  });

  const list = rows.rows;

  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      <View style={styles.headerBar}>
        <Pressable onPress={() => router.back()} hitSlop={8}>
          <ChevronLeft color={c.ink} size={24} strokeWidth={1.5} />
        </Pressable>
        <Text style={styles.headerTitle}>Form submissions</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={styles.filters}>
        <FilterBar
          activeCount={activeCount}
          activeSummary={summarise(
            formTypeLabel,
            filters.status !== 'all' && STATUS_LABEL[filters.status],
          )}
          onOpenFilters={sheets.openFilters}
          onClear={clear}
        />
      </View>

      <FilterSheet
        open={sheets.isFilters}
        onClose={sheets.close}
        onClearAll={activeCount > 0 ? clear : undefined}
        resultCount={rows.isLoading ? null : rows.total}
        resultNoun={{ one: 'submission', many: 'submissions' }}
      >
        <FilterGroup label="Form">
          <FilterRow
            label="Form type"
            value={formTypeLabel ?? 'Any'}
            active={!!filters.formType}
            onPress={() => sheets.drillTo('formType')}
            testID="filter-form-type"
          />
        </FilterGroup>

        <FilterGroup label="Status">
          <ChipRow>
            {(Object.keys(STATUS_LABEL) as SubmissionStatusFilter[]).map((k) => (
              <Chip
                key={k}
                label={STATUS_LABEL[k]}
                selected={filters.status === k}
                onPress={() => setFilter('status', k)}
              />
            ))}
          </ChipRow>
        </FilterGroup>
      </FilterSheet>

      <PickerSheet
        open={sheets.isOpen('formType')}
        onClose={sheets.back}
        title="Form type"
        options={FORM_TYPE_OPTIONS}
        selectedIds={filters.formType ? [filters.formType] : []}
        onChange={(ids) => setFilter('formType', (ids[0] as FormType) ?? null)}
        searchable
        searchPlaceholder="Search form types"
        testID="form-type-picker"
      />

      <ScrollView
        contentContainerStyle={styles.container}
        refreshControl={
          <RefreshControl
            refreshing={rows.isFetching}
            onRefresh={() => rows.refetch()}
            tintColor={c.primary}
          />
        }
      >
        {rows.isLoading ? (
          <ActivityIndicator color={c.primary} style={{ marginTop: spacing.xxl }} />
        ) : list.length === 0 ? (
          <Card padding="lg">
            <EmptyState
              title="No submissions"
              message={
                activeCount > 0
                  ? 'No submissions match these filters. Clear them to see the rest.'
                  : 'No forms have been submitted in this branch yet.'
              }
            />
          </Card>
        ) : (
          <>
            {list.map((s) => (
              <Row key={s.id} row={s} />
            ))}
            <ListFooter query={rows} noun="submissions" />
          </>
        )}
      </ScrollView>
    </SafeAreaView>
  );
}

function Row({ row }: { row: FormSubmission }) {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  const formLabel = FORM_LABEL[row.formType] ?? row.formType;
  const subject = (row.payload as { firstName?: string; lastName?: string }) ?? {};
  const name = [subject.firstName, subject.lastName].filter(Boolean).join(' ') || 'Submission';
  return (
    // The chevron promised a detail view for a long time before there was one.
    <Pressable
      onPress={() => router.push(`/forms/submissions/${row.id}` as never)}
      style={({ pressed }) => (pressed ? { opacity: 0.85 } : null)}
    >
      <Card padding="md" style={styles.row}>
      <View style={{ flex: 1, gap: 2 }}>
        <View style={styles.rowTitleLine}>
          <Text style={styles.rowTitle} numberOfLines={1}>
            {name}
          </Text>
        </View>
        <Text style={styles.rowMeta}>
          {formLabel} · {row.branchName ?? 'Branch'} ·{' '}
          {formatShortDate(row.createdAt as unknown as string)}
        </Text>
      </View>
      <StatusText
        label={FORM_SUBMISSION_STATUS_LABEL[row.status as FormSubmissionStatus] ?? row.status}
        awaiting={isAwaitingAction('formSubmission', row.status)}
      />
      <ChevronRight color={c.inkVeryFaded} size={16} strokeWidth={1.5} />
      </Card>
    </Pressable>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  headerBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
  },
  headerTitle: { ...typography.cardTitle, color: c.ink },
  filters: {
    paddingBottom: spacing.sm,
    gap: spacing.xs,
  },
  container: {
    padding: spacing.lg,
    paddingBottom: spacing.xxl,
    gap: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTitleLine: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  rowTitle: { ...typography.body, color: c.ink, fontWeight: '600', flex: 1 },
  rowMeta: { ...typography.meta, color: c.inkMuted },
});
}

