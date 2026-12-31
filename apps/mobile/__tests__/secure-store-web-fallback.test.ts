/**
 * The web token store is a development convenience, and must stay one.
 *
 * `lib/secure-store.ts` falls back to `localStorage` on web so the app can be
 * opened in a browser without Xcode or a device. `localStorage` is not secure
 * storage: any script on the origin can read it, it survives until cleared,
 * and it has none of the Keychain's or Keystore's protection. The file says so
 * at length, and its argument for why that is acceptable is a factual claim
 * about this repository:
 *
 *   "app.config.ts ships no web build, and nothing deploys this bundle to a
 *    browser anyone else uses."
 *
 * That is true today. It is also a convention rather than a guarantee —
 * `expo export --platform web` works whether or not a script exists — so the
 * day somebody adds a web target, the reasoning silently stops holding and
 * nothing says so.
 *
 * This is that something. It is the same instinct as
 * `brand-invariants.test.ts` and `routes-dir-contains-only-routes.test.ts`:
 * where a comment states a condition the code depends on, make the condition
 * fail loudly when it stops being true.
 *
 * If you are here because this test is failing, it is not asking you to undo
 * your work. It is asking you to deal with token storage first — refresh
 * tokens on a real web target belong in an httpOnly cookie the JavaScript
 * cannot read, which is a change to the API as much as to the client.
 */
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const MOBILE = join(__dirname, '..');

function readJson(file: string): Record<string, unknown> {
  const path = join(MOBILE, file);
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, 'utf8')) as Record<string, unknown>;
}

/** Does the web fallback still hand tokens to `localStorage`? */
function shimUsesLocalStorage(): boolean {
  const src = readFileSync(join(MOBILE, 'lib', 'secure-store.ts'), 'utf8');
  return src.includes('localStorage');
}

describe('web token storage stays a development-only fallback', () => {
  it('reads the shim at all, so the test cannot pass by finding nothing', () => {
    const src = readFileSync(join(MOBILE, 'lib', 'secure-store.ts'), 'utf8');
    expect(src).toContain('getItemAsync');
    expect(src).toContain("Platform.OS === 'web'");
  });

  it('ships no web build script while the shim uses localStorage', () => {
    if (!shimUsesLocalStorage()) return; // The premise changed; nothing to guard.

    const pkg = readJson('package.json');
    const scripts = (pkg['scripts'] ?? {}) as Record<string, string>;

    // `expo start --web` is the development preview this exists for and is
    // fine. What must not appear is a BUILD or EXPORT that produces a
    // deployable bundle.
    const offenders = Object.entries(scripts).filter(([, cmd]) =>
      /\bexpo\s+export\b/.test(cmd) && /--platform[= ]web|\bweb\b/.test(cmd),
    );

    if (offenders.length > 0) {
      throw new Error(
        'A web export script now exists while lib/secure-store.ts still puts ' +
          'refresh tokens in localStorage:\n  ' +
          offenders.map(([k, v]) => `${k}: ${v}`).join('\n  ') +
          '\nMove token storage to an httpOnly cookie before shipping a web build.',
      );
    }
    expect(offenders).toEqual([]);
  });

  it('declares no web build profile in eas.json while the shim uses localStorage', () => {
    if (!shimUsesLocalStorage()) return;

    const eas = readJson('eas.json');
    const build = (eas['build'] ?? {}) as Record<string, Record<string, unknown>>;
    const offenders = Object.entries(build)
      .filter(([, profile]) => 'web' in (profile ?? {}))
      .map(([name]) => name);

    if (offenders.length > 0) {
      throw new Error(
        `eas.json build profiles now target web (${offenders.join(', ')}) while ` +
          'lib/secure-store.ts still puts refresh tokens in localStorage. Move token ' +
          'storage to an httpOnly cookie before shipping a web build.',
      );
    }
    expect(offenders).toEqual([]);
  });

  /**
   * The shim must refuse the options it cannot honour rather than drop them.
   *
   * A caller asking for `requireAuthentication: true` and receiving plaintext
   * `localStorage` with no error is the failure mode this guards: the
   * signature promises a guarantee the web branch does not make.
   */
  it('refuses requireAuthentication on the web branch instead of ignoring it', () => {
    const src = readFileSync(join(MOBILE, 'lib', 'secure-store.ts'), 'utf8');
    expect(src).toContain('requireAuthentication');
    expect(src).toMatch(/throw new Error/);
  });

  /**
   * Biometric sign-in seals refresh tokens behind a passcode. It must not be
   * quietly moved onto the shim, which cannot offer one.
   */
  it('keeps biometric.ts on expo-secure-store, not on the shim', () => {
    const src = readFileSync(join(MOBILE, 'lib', 'biometric.ts'), 'utf8');

    expect(src).toContain("from 'expo-secure-store'");
    if (/from ['"]@\/lib\/secure-store['"]/.test(src)) {
      throw new Error(
        'lib/biometric.ts now imports the web shim. It seals refresh tokens with ' +
          'requireAuthentication and WHEN_PASSCODE_SET_THIS_DEVICE_ONLY, neither of ' +
          'which localStorage can provide. Keep it on expo-secure-store.',
      );
    }
  });
});
