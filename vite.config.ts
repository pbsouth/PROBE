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
    // The night-sky tests step a simulated minute and a half frame by frame, painting each one.
    // With coverage on they take over the 5 s default here, and longer on a CI runner.
    testTimeout: 20_000,
    coverage: {
      provider: 'v8',
      include: ['src/game/**/*.ts', 'src/app/**/*.ts', 'src/online/**/*.ts', 'src/storage.ts', 'src/motion/tokens.ts'],
      exclude: ['**/*.test.ts'],
      // The rules and the matcher are covered branch for branch; keep them that way.
      thresholds: {
        'src/game/{engine,match}.ts': { statements: 100, branches: 100, functions: 100, lines: 100 },
        // The score upload and its outbox. Set a few points under the measured figures, so a
        // difference between Node versions does not fail the build.
        'src/online/scores.ts': { statements: 94, branches: 93, functions: 95, lines: 95 },
      },
    },
  },
});
