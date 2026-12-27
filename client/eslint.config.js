// ESLint v9 flat config for the client (React 18 + TypeScript).
//
// Policy: real bugs are errors, hygiene is a warning, formatting/style is off.
// TypeScript already reports undefined identifiers and bad imports, so the
// core rules that duplicate the compiler (no-undef, no-unused-vars, no-redeclare)
// are switched off in favour of `tsc` and the @typescript-eslint equivalents.
import js from '@eslint/js';
import tsPlugin from '@typescript-eslint/eslint-plugin';
import tsParser from '@typescript-eslint/parser';
import reactHooks from 'eslint-plugin-react-hooks';

export default [
  {
    ignores: ['dist/**', 'node_modules/**', 'DynamicFormApp/**', 'public/**'],
  },
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        ecmaFeatures: { jsx: true },
      },
    },
    linterOptions: {
      // Existing code carries disable comments for plugins that are not
      // installed here; do not fail on them.
      reportUnusedDisableDirectives: 'off',
    },
    plugins: {
      '@typescript-eslint': tsPlugin,
      'react-hooks': reactHooks,
    },
    rules: {
      ...js.configs.recommended.rules,

      // ── Handled by the TypeScript compiler ────────────────────────────
      'no-undef': 'off',
      'no-unused-vars': 'off',
      'no-redeclare': 'off',
      'no-dupe-class-members': 'off',

      // ── Real bugs: errors ─────────────────────────────────────────────
      'react-hooks/rules-of-hooks': 'error',
      'no-debugger': 'error',
      '@typescript-eslint/no-unsafe-function-type': 'off',
      '@typescript-eslint/no-misused-new': 'error',
      '@typescript-eslint/no-non-null-asserted-optional-chain': 'error',
      '@typescript-eslint/no-duplicate-enum-values': 'error',

      // ── Hygiene: warnings ─────────────────────────────────────────────
      'react-hooks/exhaustive-deps': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          ignoreRestSiblings: true,
        },
      ],
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/ban-ts-comment': 'warn',
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'no-console': ['warn', { allow: ['warn', 'error'] }],
      'prefer-const': 'warn',
      'no-useless-escape': 'warn',
      'no-case-declarations': 'warn',
      'no-prototype-builtins': 'warn',
      'no-control-regex': 'warn',
      'no-extra-boolean-cast': 'warn',
      'no-useless-catch': 'warn',

      // ── Style: off ────────────────────────────────────────────────────
      'no-mixed-spaces-and-tabs': 'off',
      'no-irregular-whitespace': 'off',
    },
  },
];
