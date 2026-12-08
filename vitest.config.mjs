import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';
import { playwright } from '@vitest/browser-playwright';
import { serveTestTemplates } from './tests/serve-templates-plugin.mjs';

// The same files run against index.js under Node and against browser.js (aliased) in a real browser.

// Node runs every spec. core/express/precompile are Node-only.
const NODE_FILES = [
  'tests/api.js',
  'tests/compiler.js',
  'tests/core.js',
  'tests/express.js',
  'tests/filters.js',
  'tests/globals.js',
  'tests/jinja-compat.js',
  'tests/lexer.js',
  'tests/loader.js',
  'tests/parser.js',
  'tests/precompile.js',
  'tests/runtime.js',
  'tests/tests.js',
];

const BROWSER_FULL_FILES = [
  'tests/api.js',
  'tests/lexer.js',
  'tests/loader.js',
  'tests/parser.js',
  'tests/compiler.js',
  'tests/runtime.js',
  'tests/filters.js',
  'tests/globals.js',
  'tests/jinja-compat.js',
  'tests/tests.js',
];

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: 'node',
          globals: true,
          environment: 'node',
          include: NODE_FILES,
          setupFiles: ['./tests/vitest.setup.node.js'],
        },
      },
      {
        plugins: [serveTestTemplates()],
        resolve: {
          alias: [{ find: /^\.\.\/index\.js$/, replacement: fileURLToPath(new URL('./browser.js', import.meta.url)) }],
        },
        test: {
          name: 'browser',
          globals: true,
          include: BROWSER_FULL_FILES,
          browser: {
            enabled: true,
            provider: playwright(),
            headless: true,
            screenshotFailures: false,
            instances: [{ browser: 'chromium' }],
          },
        },
      },
    ],
    coverage: {
      provider: 'v8',
      include: ['src/**'],
      reporter: ['text', 'html', 'lcovonly'],
    },
  },
});
