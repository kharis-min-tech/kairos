const path = require('path');

const workspaceRoot = path.resolve(__dirname, '../..');

module.exports = {
  preset: 'jest-expo',
  // The first test in a file pays the whole jest-expo transform cost, which
  // blew the 5s default on a CI runner. Timing, not a defect.
  testTimeout: 30000,
  setupFiles: ['<rootDir>/jest.setup.ts'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    '^@kairos/api-client$': path.join(workspaceRoot, 'packages/api-client/src/index.ts'),
    '^@kairos/api-client/(.*)$': path.join(workspaceRoot, 'packages/api-client/src/$1'),
    '^@kairos/core$': path.join(workspaceRoot, 'packages/core/src/index.ts'),
    '^@kairos/core/(.*)$': path.join(workspaceRoot, 'packages/core/src/$1'),
    '^@kairos/types$': path.join(workspaceRoot, 'packages/types/src/index.ts'),
    '^@kairos/types/(.*)$': path.join(workspaceRoot, 'packages/types/src/$1'),
    '^@kairos/ui-native$': path.join(workspaceRoot, 'packages/ui-native/src/index.ts'),
    '^@kairos/ui-native/(.*)$': path.join(workspaceRoot, 'packages/ui-native/src/$1'),
    // lucide-react-native 1.x publishes a `react-native` export condition
    // pointing at an ESM `.mjs` build. Jest resolves that condition, and
    // jest-expo's transform only matches `.[jt]sx?`, so the `.mjs` is never
    // transformed and every suite that renders an icon fails to load with
    // "Jest encountered an unexpected token" on `export {`. Adding it to
    // transformIgnorePatterns does not help, because the file is not being
    // ignored, it is not being matched. Point Jest at the CJS build, which is
    // the same icons and needs no transform. 0.469 served CJS here, which is
    // why this only became necessary at the 1.x bump.
    '^lucide-react-native$': path.join(
      workspaceRoot,
      'node_modules/lucide-react-native/dist/cjs/lucide-react-native.js',
    ),
  },
  testPathIgnorePatterns: ['/node_modules/', '/.expo/'],
  transformIgnorePatterns: [
    'node_modules/(?!((jest-)?react-native|@react-native(-community)?|expo(nent)?|@expo(nent)?/.*|@expo-google-fonts/.*|react-navigation|@react-navigation/.*|@unimodules/.*|unimodules|sentry-expo|native-base|react-native-svg|@kairos/.*))',
  ],
};
