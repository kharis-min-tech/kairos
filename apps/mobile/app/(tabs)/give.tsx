import { View, Text, StyleSheet, ActivityIndicator, Pressable } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';
import { useRouter } from 'expo-router';
import { ChevronRight, HeartHandshake } from 'lucide-react-native';
import {
  spacing,
  typography,
  useThemedStyles,
  type ThemeColors,
  useColors,
} from '@kairos/ui-native';

const GIVING_URL = 'https://kharis.org/giving/';

export default function Give() {
  const styles = useThemedStyles(makeStyles);
  const c = useColors();
  const router = useRouter();
  return (
    <SafeAreaView style={styles.safe} edges={['top']}>
      {/* Giving itself stays on the website, but the Gift Aid declaration is
          ours and lives in the app — a donor who only uses the app previously
          had no way to make one, so 25% went unclaimed on their giving. */}
      <Pressable style={styles.giftAidBar} onPress={() => router.push('/gift-aid' as never)}>
        <HeartHandshake color={c.primary} size={18} strokeWidth={1.5} />
        <View style={{ flex: 1 }}>
          <Text style={styles.giftAidTitle}>Add Gift Aid</Text>
          <Text style={styles.giftAidMeta}>Make your giving worth 25% more, at no extra cost</Text>
        </View>
        <ChevronRight color={c.inkVeryFaded} size={18} strokeWidth={1.5} />
      </Pressable>
      <WebView
        source={{ uri: GIVING_URL }}
        style={styles.webview}
        startInLoadingState
        renderLoading={() => (
          <View style={styles.loading}>
            <ActivityIndicator color={c.primary} size="large" />
          </View>
        )}
        // Giving stays on the web; keep any Stripe redirects inside the WebView.
        setSupportMultipleWindows={false}
      />
    </SafeAreaView>
  );
}

function makeStyles(c: ThemeColors) {
  return StyleSheet.create({
  safe: { flex: 1, backgroundColor: c.page },
  giftAidBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    backgroundColor: c.card,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: c.border,
  },
  giftAidTitle: { ...typography.body, color: c.ink, fontWeight: '600' },
  giftAidMeta: { ...typography.meta, color: c.inkMuted },
  webview: { flex: 1 },
  loading: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: c.page,
  },
});
}

