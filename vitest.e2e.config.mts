import { fileURLToPath } from 'node:url';
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

// Same transform as vitest.config.mts. Each worker gets its own database
// clone (test/global-setup.ts and test/setup-env.ts)
export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  oxc: false,
  resolve: {
    alias: { '@': fileURLToPath(new URL('./src', import.meta.url)) },
  },
  test: {
    globals: true,
    environment: 'node',
    pool: 'forks',
    include: ['test/**/*.e2e-spec.ts'],
    setupFiles: ['./vitest.setup.ts', './test/setup-env.ts'],
    globalSetup: ['./test/global-setup.ts'],
    testTimeout: 30000,
    hookTimeout: 30000,
  },
});
