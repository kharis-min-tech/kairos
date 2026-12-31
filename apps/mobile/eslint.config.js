const expoConfig = require('eslint-config-expo/flat');
const globals = require('globals');

module.exports = [
  ...expoConfig,
  {
    ignores: ['node_modules/**', '.expo/**', 'dist/**', 'coverage/**'],
  },
  {
    rules: {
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
      'import/no-unresolved': 'off',
      '@typescript-eslint/no-require-imports': 'off',
    },
  },
  {
    files: ['*.config.js', 'jest.setup.ts'],
    languageOptions: {
      globals: { ...globals.node, ...globals.jest },
    },
  },
  {
    files: ['**/*.test.ts', '**/*.test.tsx'],
    languageOptions: {
      globals: { ...globals.jest },
    },
  },
];
