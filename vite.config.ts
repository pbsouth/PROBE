import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    // Coverage reports are written into the project; they are not app files.
    watch: { ignored: ['**/coverage/**'] },
  },
  css: {
    modules: {
      localsConvention: 'camelCaseOnly',
    },
  },
  test: {
    include: ['src/**/*.test.ts', 'scripts/**/*.test.ts', 'studio/server/**/*.test.ts', 'studio/app/**/*.test.ts'],
    environment: 'node',
    // A fixed zone with known daylight-saving dates, so schedule tests mean the same everywhere.
    env: { TZ: 'America/New_York' },
    coverage: {
      provider: 'v8',
      include: ['src/game/**/*.ts', 'src/app/**/*.ts', 'src/storage.ts', 'src/motion/tokens.ts'],
      exclude: ['**/*.test.ts'],
      // The rules and the matcher are covered branch for branch; keep them that way.
      thresholds: {
        'src/game/{engine,match}.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
      },
    },
  },
});
