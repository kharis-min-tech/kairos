import React from 'react';
import {
  View,
  Text,
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { radii, spacing, typography } from './tokens';
import { useThemedStyles, type ThemeColors } from './theme';

/**
 * The bottom sheet, once.
 *
 * Every sheet in the app was a hand-rolled `Modal` with its own backdrop
 * colour, its own handle and its own cancel row, which is why no two of them
 * closed the same way. There is no `@gorhom/bottom-sheet` here and this does
 * not add one: the shape below is what the hand-rolled copies already did,
 * collected so a fix lands everywhere.
 *
 * The body scrolls and the footer does not, so the apply button cannot be
 * pushed off a short screen by a long list of options.
 */
export interface SheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  /** Text action on the title row, such as "Clear all". */
  action?: { label: string; onPress: () => void; testID?: string };
  /** Pinned below the scrolling body. */
  footer?: React.ReactNode;
  /** Cap for the scrolling body. Defaults to 420pt. */
  maxBodyHeight?: number;
  children: React.ReactNode;
  testID?: string;
}

export function Sheet({
  open,
  onClose,
  title,
  subtitle,
  action,
  footer,
  maxBodyHeight = 420,
  children,
  testID,
}: SheetProps) {
  const styles = useThemedStyles(makeStyles);

  return (
    <Modal visible={open} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView
        style={{ flex: 1 }}
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
      >
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close">
          <Pressable
            style={styles.sheet}
            // Absorbs taps that land on the sheet's own padding, or on a
            // disabled row, so they do not reach the backdrop and close it.
            // An empty handler is enough: claiming the touch responder is
            // what stops the press, not stopping propagation on an event the
            // caller may not have given us.
            onPress={() => {}}
            accessibilityViewIsModal
            testID={testID}
          >
            <View style={styles.handle} />

            <View style={styles.titleRow}>
              <Text style={styles.title}>{title}</Text>
              {action ? (
                <Pressable onPress={action.onPress} hitSlop={8} testID={action.testID}>
                  <Text style={styles.action}>{action.label}</Text>
                </Pressable>
              ) : null}
            </View>
            {subtitle ? <Text style={styles.subtitle}>{subtitle}</Text> : null}

            <ScrollView style={{ maxHeight: maxBodyHeight }} keyboardShouldPersistTaps="handled">
              {children}
            </ScrollView>

            {footer ? <View style={styles.footer}>{footer}</View> : null}
          </Pressable>
        </Pressable>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
    backdrop: {
      flex: 1,
      backgroundColor: c.scrim,
      justifyContent: 'flex-end',
    },
    sheet: {
      backgroundColor: c.card,
      borderTopLeftRadius: radii.lg,
      borderTopRightRadius: radii.lg,
      paddingHorizontal: spacing.lg,
      paddingTop: spacing.md,
      paddingBottom: spacing.xl,
      gap: spacing.md,
    },
    handle: {
      width: 40,
      height: 4,
      borderRadius: 2,
      backgroundColor: c.inkGhost,
      alignSelf: 'center',
    },
    titleRow: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: spacing.md,
    },
    title: { ...typography.cardTitle, color: c.ink, flexShrink: 1 },
    action: { ...typography.meta, color: c.primary, fontWeight: '600' },
    subtitle: { ...typography.meta, color: c.inkMuted, marginTop: -spacing.sm },
    footer: { gap: spacing.sm },
  });
}
