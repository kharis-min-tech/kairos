import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import { resolve } from 'path';

const webStorageOff = process.allowedNodeEnvironmentFlags.has('--no-experimental-webstorage')
  ? ['--no-experimental-webstorage']
  : [];

export default defineConfig({
  plugins: [react()],
  test: {
    globals: true,
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    // Component tests are slow on a cold or busy machine (a CI runner, or the
    // whole monorepo's suites running at once). The 5s default failed them on
    // timing alone, with nothing wrong in the code under test.
    testTimeout: 20_000,
    hookTimeout: 20_000,

    /**
     * Keep Node's Web Storage globals out of the way of jsdom's.
     *
     * Node 22.4 added a global `localStorage` behind a flag; by Node 26 the
     * globals `localStorage` and `Storage` are always defined, and
     * `localStorage` only works when the process was started with
     * `--localstorage-file`. Without it the getter returns `undefined` and
     * logs "localStorage is not available because --localstorage-file was not
     * provided".
     *
     * jsdom implements Web Storage properly, but vitest's jsdom environment
     * does not install a global over one Node has already defined — so Node's
     * dead `localStorage` won, and its `Storage` class won too, a *different*
     * class from the one jsdom's `sessionStorage` instances inherit from
     * despite having the same name.
     *
     * That took down 43 tests across six files, none of which looked like a
     * storage problem:
     *
     *   - zustand's `persist` defaults to `createJSONStorage(() => localStorage)`,
     *     so `src/lib/auth-store.ts` got `storage === undefined` and every
     *     write threw "Cannot read properties of undefined (reading 'setItem')"
     *     from inside zustand. That failed `auth-store`, `use-auth`,
     *     `use-oauth-connections`, `enrollment-detail-drawer` and
     *     `reports/page` — the last four only because they touch the store.
     *   - `oauth-flow-marker.test.ts` spies on `Storage.prototype.getItem` to
     *     prove SSO still works when storage is blocked. The spy landed on
     *     Node's class while the instance used jsdom's, so it never fired.
     *
     * CI pins Node 22 (`.github/workflows/ci.yml`), where none of this
     * exists, so it was green throughout and the failures appeared only for
     * whoever was on a newer Node locally — the worst shape for a test
     * failure, because it looks like your branch.
     *
     * Turning the globals off is the whole fix: jsdom then installs its own
     * `localStorage`, `sessionStorage` and `Storage`, and the suite behaves
     * identically on every Node. Guarded by `allowedNodeEnvironmentFlags` so
     * a Node that does not know the flag does not fail to start.
     */
    poolOptions: {
      forks: { execArgv: webStorageOff },
      threads: { execArgv: webStorageOff },
    },
  },
  resolve: {
    alias: {
      '@': resolve(__dirname, './src'),
    },
  },
});
