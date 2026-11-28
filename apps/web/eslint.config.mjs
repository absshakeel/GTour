import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import next from 'eslint-config-next/core-web-vitals';
import prettier from 'eslint-config-prettier';
import globals from 'globals';

export default tseslint.config(
  { ignores: ['.next/**', 'coverage/**', 'playwright-report/**', 'test-results/**'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...next,
  prettier,
  {
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    rules: {
      '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-explicit-any': 'warn',
      /**
       * React Compiler's `set-state-in-effect` rule flags every "sync with
       * localStorage after hydration" mount effect. Reading the session token on
       * mount is exactly what these components need (localStorage is unavailable
       * during SSR), and `readToken()` is a synchronous external read, not a
       * cascading render loop. Tracked for a `useSyncExternalStore` refactor.
       */
      'react-hooks/set-state-in-effect': 'off',
    },
  },
  {
    name: 'tooling-config-files',
    files: ['jest.config.js', '*.config.js', '*.config.cjs'],
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
  {
    /**
     * Playwright fixtures receive a `use` callback, so the React Compiler's
     * `rules-of-hooks` rule mistakes it for React's `use` hook.
     */
    name: 'playwright-e2e',
    files: ['e2e/**/*.ts'],
    rules: { 'react-hooks/rules-of-hooks': 'off' },
  }
);
