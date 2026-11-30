import { useQuery } from '@tanstack/react-query';
import { formatShortDate } from '@kairos/core';
import { FORM_DEFINITIONS, type FormFieldDef, type FormSubmission } from '@kairos/types';
import { api } from '@/lib/api-client';
import { useAuthStore } from '@/store/auth';

export function useFormSubmissionsAccount() {
  const memberId = useAuthStore((s) => s.user?.id);
  const branchId = useAuthStore((s) =>
    s.user?.isAtSecondaryBranch
      ? s.user.secondaryBranchId ?? s.user.homeBranchId
      : s.user?.homeBranchId,
  );
  return { memberId, branchId };
}

export function useFormReviewAccess() {
  const { memberId, branchId } = useFormSubmissionsAccount();
  return useQuery({
    queryKey: ['forms', 'capabilities', memberId, branchId],
    queryFn: async () => (await api.forms.myCapabilities()).data ?? null,
    enabled: !!memberId,
  });
}

export function submissionTitle(row: FormSubmission): string {
  return FORM_DEFINITIONS[row.formType]?.title ?? 'Submission';
}

function formPayload(row: FormSubmission): Record<string, unknown> {
  return (row.payload ?? {}) as unknown as Record<string, unknown>;
}

function hasAnonymousTestimony(row: FormSubmission): boolean {
  return row.formType === 'testimony' && formPayload(row)['shareAnonymously'] === true;
}

export function submissionSubject(row: FormSubmission): string | undefined {
  if (hasAnonymousTestimony(row)) return 'Anonymous';
  const payload = formPayload(row);
  const name = [payload['firstName'], payload['lastName']]
    .filter((value): value is string => typeof value === 'string')
    .map((value) => value.trim())
    .filter(Boolean)
    .join(' ');
  const baby = payload['babyFullName'];
  return name || (typeof baby === 'string' && baby.trim() ? baby.trim() : undefined);
}

export function submissionMatchesSearch(row: FormSubmission, search: string): boolean {
  const terms = search.toLocaleLowerCase().trim().split(/\s+/);
  const haystack = [submissionTitle(row), submissionSubject(row), row.branchName]
    .filter(Boolean)
    .join(' ')
    .toLocaleLowerCase();
  return terms.every((term) => haystack.includes(term));
}

export interface DisplayAnswer {
  key: string;
  label: string;
  value: string;
}

export interface AnswerGroup {
  key: string;
  label: string;
  rows: DisplayAnswer[][];
  itemLabel?: string;
}

const ANONYMOUS_KEYS = new Set(['firstName', 'lastName', 'phone', 'email']);
const MEMBER_REFERENCE = /MemberId$/;

function answerLabel(key: string): string {
  const words = key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

function formatAnswer(value: unknown, field?: FormFieldDef): string {
  if (value == null || value === '') return 'No answer';
  if (typeof value === 'boolean') return value ? 'Yes' : 'No';
  if (Array.isArray(value)) {
    return value.length ? value.map((item) => formatAnswer(item, field)).join(', ') : 'No answer';
  }
  if (typeof value === 'object') {
    return Object.entries(value)
      .map(([key, answer]) => `${answerLabel(key)}: ${formatAnswer(answer)}`)
      .join('\n') || 'No answer';
  }
  const text = String(value);
  if (field?.type === 'date') return formatShortDate(text, text);
  return field?.options?.find((option) => option.value === text)?.label ?? text;
}

function displayAnswer(key: string, value: unknown, field?: FormFieldDef): DisplayAnswer {
  const isReference = (key === field?.id && field.type === 'member') || MEMBER_REFERENCE.test(key);
  return {
    key,
    label: field?.label ?? answerLabel(key.replace(MEMBER_REFERENCE, '')),
    value: isReference && typeof value === 'string' && value
      ? 'Linked member'
      : formatAnswer(value, field),
  };
}

export function submissionAnswers(row: FormSubmission): AnswerGroup[] {
  const payload = formPayload(row);
  const anonymous = hasAnonymousTestimony(row);
  const used = new Set<string>();
  const groups: AnswerGroup[] = [];

  for (const block of FORM_DEFINITIONS[row.formType]?.blocks ?? []) {
    if (block.kind === 'repeatable') {
      const value = payload[block.id];
      if (!Array.isArray(value)) continue;
      used.add(block.id);
      const rows = value
        .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object' && !Array.isArray(item))
        .map((item) => Object.entries(item).map(([key, answer]) =>
          displayAnswer(key, answer, block.fields.find((field) => field.id === key || field.freeTextFieldId === key)),
        ))
        .filter((answers) => answers.length > 0);
      if (rows.length) {
        groups.push({ key: block.id, label: block.label, rows, itemLabel: block.itemLabel ?? 'Entry' });
      }
      continue;
    }

    const answers = block.fields.flatMap((field) => {
      const key = field.freeTextFieldId && payload[field.freeTextFieldId]
        ? field.freeTextFieldId
        : field.id;
      used.add(field.id);
      if (field.freeTextFieldId) used.add(field.freeTextFieldId);
      if (!Object.prototype.hasOwnProperty.call(payload, key) || (anonymous && ANONYMOUS_KEYS.has(key))) return [];
      return [displayAnswer(key, payload[key], field)];
    });
    if (answers.length) groups.push({ key: block.id, label: block.title, rows: [answers] });
  }

  const other = Object.entries(payload)
    .filter(([key]) => !used.has(key) && (!anonymous || !ANONYMOUS_KEYS.has(key)))
    .map(([key, value]) => displayAnswer(key, value));
  if (other.length) groups.push({ key: 'other', label: 'Other answers', rows: [other] });
  return groups;
}
