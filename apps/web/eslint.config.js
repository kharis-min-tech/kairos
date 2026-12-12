import { defineConfig } from 'eslint/config';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import reactPlugin from 'eslint-plugin-react';
import reactHooksPlugin from 'eslint-plugin-react-hooks';

export default defineConfig([
  {
    files: ['src/**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      react: reactPlugin,
      'react-hooks': reactHooksPlugin,
    },
    rules: {
      // TypeScript
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/consistent-type-imports': ['error', { prefer: 'type-imports' }],
      // React
      'react/jsx-no-target-blank': 'error',
      'react/no-unknown-property': 'error',
      'react-hooks/rules-of-hooks': 'error',
      'react-hooks/exhaustive-deps': 'warn',
      // General
      'no-console': 'warn',
      // Bans the LOCALE-LESS date and time calls, which is the actual defect:
      // `toLocaleDateString()` and `toLocaleDateString(undefined, ...)` both
      // follow the DEVICE's locale, so they render 05/21/2026 on a phone set
      // to a US locale and dd/mm/yyyy on the reviewer's. That asymmetry is why
      // thirty three of them survived in a UK church's product: a UK device
      // cannot show the bug.
      //
      // Calls that pass 'en-GB' explicitly are NOT banned. They are correct,
      // there are about sixty of them, and migrating them to @kairos/core is a
      // tidying job rather than a fix. Number formatting via
      // `toLocaleString()` is not restricted either: most of those are
      // thousands separators on numbers.
      'no-restricted-syntax': [
        'error',
        {
          selector:
            'CallExpression[callee.property.name=/^toLocale(Date|Time)String$/][arguments.length=0]',
          message:
            'Use formatShortDate / formatShortDateTime / formatShortTime from @kairos/core. toLocaleDateString() with no locale follows the DEVICE locale, so it renders 05/21/2026 on a US phone.',
        },
        {
          // Matches the `undefined` Identifier itself rather than testing the
          // call's first argument. An attribute selector such as
          // [arguments.0.name='undefined'] looks right and is not: on a call
          // passing the string 'en-GB' the attribute is absent, and esquery
          // compares the absent value against the text "undefined" and
          // matches. That version flagged all sixty of the CORRECT call sites
          // and none of the wrong ones.
          selector:
            "CallExpression[callee.property.name=/^toLocale(Date|Time)String$/] > Identifier.arguments[name='undefined']",
          message:
            "Use formatDate(value, options) from @kairos/core instead of passing undefined as the locale. undefined means 'the device decides', which is the bug, not the default.",
        },
      ],
      eqeqeq: ['error', 'always'],
    },
    settings: {
      react: { version: 'detect' },
    },
  },
  {
    ignores: ['dist/**', '.next/**', 'node_modules/**'],
  },
]);
