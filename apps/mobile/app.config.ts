import type { ExpoConfig, ConfigContext } from 'expo/config';

/**
 * Every host whose https links this app claims.
 *
 * Production moved from `kairos.kharis.org` to `ikharis.kharis.org` on
 * 25/12/2026, so that nothing a member sees carries the old product name.
 * The old host is still claimed on purpose, and
 * `packages/types/src/brand-invariants.test.ts` requires it to be: an app
 * that stops claiming a host stops resolving its universal links, and any
 * build already on a tester's phone is pinned to whatever it claimed when it
 * was built. Retire it one release AFTER the first store release, not before.
 *
 * Two consequences for whoever sets up DNS. Both hosts must serve
 * `/.well-known/apple-app-site-association` and `/.well-known/assetlinks.json`
 * directly: Apple does not follow redirects when fetching the AASA, so a
 * blanket 301 on the old host silently un-verifies it. And `autoVerify` means
 * Android re-checks on install, so a host listed here that serves no
 * assetlinks.json just fails quietly and falls back to the browser.
 */
const DEEP_LINK_HOSTS = [
  'ikharis.kharis.org',
  'kairos.kharis.org',
  'staging.kairos.kharis.org',
] as const;

/** The paths the app intercepts. Everything else stays in the browser. */
const DEEP_LINK_PATHS = [
  '/reset-password',
  '/verify-email',
  '/oauth-callback',
  '/oauth-confirm-link',
] as const;

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: 'iKharis',
  slug: 'kairos-mobile',
  version: '1.0.0',
  runtimeVersion: { policy: 'appVersion' },
  orientation: 'portrait',
  icon: './assets/icon.png',
  scheme: 'kairos',
  userInterfaceStyle: 'automatic',
  ios: {
    supportsTablet: true,
    bundleIdentifier: 'com.kharis.kairos',
    // Universal-links: when the OS sees an https link on a claimed host whose
    // path matches the AASA file, it opens the app instead of Safari. AASA
    // files live at apps/web/public/.well-known/.
    associatedDomains: DEEP_LINK_HOSTS.map((host) => `applinks:${host}`),
    infoPlist: {
      // App Store Connect asks the export-compliance question on every single
      // upload unless the binary answers it. Declared false because this app
      // implements no encryption of its own: there is no crypto library in
      // package.json, network traffic is TLS through the OS networking stack,
      // tokens sit in the iOS Keychain via expo-secure-store, and MFA codes
      // are verified server-side rather than computed here. That is exactly
      // the "none of the algorithms mentioned above" answer, and it is the
      // exemption this key claims.
      //
      // REVISIT IF THE APP EVER ENCRYPTS ANYTHING ITSELF, for instance
      // encrypting safeguarding notes on the device before upload. This is a
      // self-certification to a US export authority, not a build setting.
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: 'com.kharis.kairos',
    adaptiveIcon: {
      foregroundImage: './assets/adaptive-icon.png',
      backgroundColor: '#5D3FD3',
    },
    // App-links: same idea as iOS. `autoVerify: true` tells the OS to verify
    // the assetlinks.json from the domain on install; when it passes, the app
    // wins the deep-link intent silently. Password reset, email verify, and
    // the OAuth SSO callbacks are the paths currently intercepted.
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: DEEP_LINK_HOSTS.flatMap((host) =>
          DEEP_LINK_PATHS.map((pathPrefix) => ({ scheme: 'https', host, pathPrefix })),
        ),
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    favicon: './assets/favicon.png',
  },
  plugins: [
    'expo-router',
    'expo-secure-store',
    'expo-font',
    // Biometric sign-in. This plugin is what puts NSFaceIDUsageDescription in
    // the iOS Info.plist and USE_BIOMETRIC in the Android manifest, so adding
    // it REQUIRES a new native build — an OTA update cannot ship it.
    [
      'expo-local-authentication',
      {
        faceIDPermission: 'iKharis uses Face ID to unlock your saved sign-in.',
      },
    ],
    [
      'expo-splash-screen',
      {
        image: './assets/splash-icon.png',
        imageWidth: 200,
        resizeMode: 'contain',
        backgroundColor: '#5D3FD3',
      },
    ],
    [
      'expo-image-picker',
      {
        photosPermission:
          'iKharis needs access to your photo library so you can pick a profile photo.',
      },
    ],
    '@react-native-community/datetimepicker',
    [
      '@rnmapbox/maps',
      {
        // Native SDK download uses this secret token at build time. Set via
        // EAS secret `MAPBOX_DOWNLOAD_TOKEN` — never committed.
        RNMapboxMapsDownloadToken: process.env.MAPBOX_DOWNLOAD_TOKEN,
      },
    ],
    // Brand-tints the Android app theme so the native datetime picker (and
    // other Material widgets) render highlights + buttons in Modern Sanctuary
    // purple instead of the default Material teal. Dark mode uses the lighter
    // `primaryLight` (#a488ff) to keep the accent readable on the dark
    // picker surface. iOS uses the accentColor prop on the picker component
    // itself, wired inside DatePicker.tsx / TimePicker.tsx.
    [
      './plugins/with-android-brand-tint',
      { color: '#5D3FD3', colorNight: '#a488ff' },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  owner: 'kharis-tech',
  updates: {
    url: 'https://u.expo.dev/8f936297-f8c8-4257-97f1-e079ae99921f',
  },
  extra: {
    apiBaseUrl: process.env.EXPO_PUBLIC_API_URL ?? 'http://localhost:3001',
    // OAuth (Better-Auth Phase 1): the API server redirects to
    // `${FRONTEND_URL}/oauth-callback#...` after the IdP handshake. The
    // mobile OAuth flow needs to know this base URL so
    // `WebBrowser.openAuthSessionAsync` can detect the return and close the
    // in-app browser. Falls back to same-host as the API for prod/staging.
    frontendBaseUrl: process.env.EXPO_PUBLIC_FRONTEND_URL,
    mapboxPublicToken:
      process.env.MAPBOX_PUBLIC_TOKEN ?? process.env.EXPO_PUBLIC_MAPBOX_TOKEN,
    eas: {
      projectId: '8f936297-f8c8-4257-97f1-e079ae99921f',
    },
  },
});
