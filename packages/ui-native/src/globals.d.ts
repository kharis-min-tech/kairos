/**
 * React Native's development flag, which this package's tsconfig does not pull
 * in because it sets `"types": []` on purpose.
 *
 * Declared here rather than per file so a guard that should only fire in
 * development does not become a reason to skip writing the guard.
 */
declare const __DEV__: boolean;
