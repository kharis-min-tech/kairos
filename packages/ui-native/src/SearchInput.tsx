import React from 'react';
import { Pressable } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { Input } from './Input';
import { useColors } from './theme';

/**
 * The search field for a list screen.
 *
 * Six screens had this exact block, differing only in placeholder, and two
 * more used a raw `TextInput` with no clear button and no debounce, which is
 * the drift this exists to stop. Debouncing stays the caller's job through
 * `useDebounced`, because the caller owns the query.
 */
export interface SearchInputProps {
  value: string;
  onChangeText: (value: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
  testID?: string;
  /** Defaults to the placeholder. */
  accessibilityLabel?: string;
}

export function SearchInput({
  value,
  onChangeText,
  placeholder = 'Search',
  autoFocus = false,
  testID,
  accessibilityLabel,
}: SearchInputProps) {
  const c = useColors();

  return (
    <Input
      value={value}
      onChangeText={onChangeText}
      placeholder={placeholder}
      autoCapitalize="none"
      autoCorrect={false}
      autoFocus={autoFocus}
      testID={testID}
      accessibilityLabel={accessibilityLabel ?? placeholder}
      leadingSlot={<Search color={c.inkFaded} size={16} strokeWidth={1.5} />}
      trailingSlot={
        value.length > 0 ? (
          <Pressable
            onPress={() => onChangeText('')}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Clear search"
            testID={testID ? `${testID}-clear` : undefined}
          >
            <X color={c.inkFaded} size={14} strokeWidth={1.5} />
          </Pressable>
        ) : null
      }
    />
  );
}
