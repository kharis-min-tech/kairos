import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

/**
 * Token storage, with a web fallback so the app can be run in a browser.
 *
 * ── Why this exists ───────────────────────────────────────────────────────
 *
 * `expo-secure-store` is a native module: it has no web implementation at
 * all, and the first call fails with
 * `ExpoSecureStore.default.setValueWithKeyAsync is not a function` — which
 * happens during sign-in, so the app is unusable in a browser before you
 * reach any screen. That matters because `expo start --web` is the only way
 * to look at this app on a machine with no Xcode and no device attached.
 *
 * ── What the web branch is, and is NOT ────────────────────────────────────
 *
 * `localStorage` is NOT secure storage. It is readable by any script on the
 * origin, survives until explicitly cleared, and has none of the Keychain's
 * or Keystore's protection. It is acceptable here only because the web
 * target is a development preview: `app.config.ts` ships no web build, and
 * nothing deploys this bundle to a browser anyone else uses.
 *
 * If the web target ever becomes a real product surface, this file is the
 * thing to come back to, and the answer will not be "localStorage with a
 * nicer comment" — refresh tokens belong in an httpOnly cookie the
 * JavaScript cannot read, which is a change to the API as much as to here.
 *
 * ── The keys are deliberately unchanged ───────────────────────────────────
 *
 * `kairos.access_token` and the rest stay exactly as they are on every
 * platform. They are identifiers, not display text, and a rename signs
 * everyone out — see `packages/types/src/brand-invariants.test.ts`.
 */

const isWeb = Platform.OS === 'web';

/**
 * Storage can throw rather than return null: Safari in private browsing and
 * a browser with site data blocked both refuse it outright. A refusal must
 * read as "no stored session", not as a crash on launch.
 */
function webStore(): Storage | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    return localStorage;
  } catch {
    return null;
  }
}

export async function getItemAsync(
  key: string,
  options?: SecureStore.SecureStoreOptions,
): Promise<string | null> {
  if (isWeb) {
    try {
      return webStore()?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  return SecureStore.getItemAsync(key, options);
}

export async function setItemAsync(
  key: string,
  value: string,
  options?: SecureStore.SecureStoreOptions,
): Promise<void> {
  if (isWeb) {
    try {
      webStore()?.setItem(key, value);
    } catch {
      // Full, or blocked. The session stays in memory for this tab, which
      // is enough to use the app; it simply will not survive a reload.
    }
    return;
  }
  await SecureStore.setItemAsync(key, value, options);
}

export async function deleteItemAsync(
  key: string,
  options?: SecureStore.SecureStoreOptions,
): Promise<void> {
  if (isWeb) {
    try {
      webStore()?.removeItem(key);
    } catch {
      // Nothing to do: if it cannot be removed it was never written.
    }
    return;
  }
  await SecureStore.deleteItemAsync(key, options);
}

/**
 * Re-exported so callers that pass a Keychain accessibility class keep
 * compiling. On web it is ignored, because there is no Keychain.
 */
export const WHEN_PASSCODE_SET_THIS_DEVICE_ONLY = SecureStore.WHEN_PASSCODE_SET_THIS_DEVICE_ONLY;
