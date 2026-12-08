import { defineConfig, globalIgnores } from 'eslint/config';
import js from '@eslint/js';
import globals from 'globals';

export default defineConfig([
  js.configs.recommended,
  {
    languageOptions: {
      sourceType: 'module',
      ecmaVersion: 'latest',
      globals: { ...globals.node, nunjucks: false },
    },

    rules: {
      'space-before-function-paren': [
        'error',
        {
          anonymous: 'never',
          named: 'never',
          asyncArrow: 'always',
        },
      ],
      'no-cond-assign': ['error', 'except-parens'],
      'no-unused-vars': [
        'error',
        {
          args: 'none',
          caughtErrors: 'none',
        },
      ],
      'no-useless-escape': 'off',
    },
  },
  {
    files: ['browser.js', 'src/environment.js', 'src/web-loaders.js'],
    languageOptions: {
      globals: globals.browser,
    },
  },
  globalIgnores([
    '**/node_modules',
    '**/spm_modules',
    '**/coverage',
    '**/dist',
    '**/browser',
    '**/docs',
    'tests/express-sample',
    'tests/express',
    'tests/browser',
    '**/bench',
  ]),
]);
