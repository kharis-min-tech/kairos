import { useState } from 'react';
import { DirectoryFilterGroup, DirectoryFilterOption, DirectoryFilterSheet } from './directory-filter-sheet';
import { DirectoryToolbar } from './directory-toolbar';

export function DirectorySingleFilter<T extends string | number>({
  label,
  options,
  value,
  defaultValue,
  onChange,
}: {
  label: string;
  options: readonly { value: T; label: string }[];
  value: T;
  defaultValue: T;
  onChange: (value: T) => void;
}) {
  const [draft, setDraft] = useState<T | null>(null);
  const active = value === defaultValue ? undefined : options.find((option) => option.value === value);

  return (
    <>
      <DirectoryToolbar
        filters={active ? [{ label: active.label, onRemove: () => onChange(defaultValue) }] : []}
        expanded={draft !== null}
        onOpenFilters={() => setDraft(value)}
      />
      <DirectoryFilterSheet
        visible={draft !== null}
        onClose={() => setDraft(null)}
        onReset={() => setDraft(defaultValue)}
        onApply={() => {
          if (draft === null) return;
          onChange(draft);
          setDraft(null);
        }}
      >
        <DirectoryFilterGroup label={label}>
          {options.map((option) => (
            <DirectoryFilterOption
              key={option.value}
              label={option.label}
              selected={option.value === draft}
              onPress={() => setDraft(option.value)}
            />
          ))}
        </DirectoryFilterGroup>
      </DirectoryFilterSheet>
    </>
  );
}
