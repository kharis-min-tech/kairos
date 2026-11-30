import { Pressable, type StyleProp, type ViewStyle } from 'react-native';
import { Search, X } from 'lucide-react-native';
import { Input, useColors } from '@kairos/ui-native';

export function DirectorySearch({
  label,
  value,
  onChangeText,
  style,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  style?: StyleProp<ViewStyle>;
}) {
  const colors = useColors();

  return (
    <Input
      accessibilityLabel={label}
      placeholder={label}
      value={value}
      onChangeText={onChangeText}
      containerStyle={style}
      autoCapitalize="none"
      autoCorrect={false}
      returnKeyType="search"
      leadingSlot={<Search color={colors.inkFaded} size={17} strokeWidth={1.7} />}
      trailingSlot={value ? (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Clear search"
          hitSlop={10}
          onPress={() => onChangeText('')}
        >
          <X color={colors.inkMuted} size={18} strokeWidth={1.7} />
        </Pressable>
      ) : null}
    />
  );
}
