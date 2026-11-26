import { defineConfig } from 'vitest/config';

// Інтеграційні тести на справжній PostgreSQL (pnpm test:db). Працюють в окремій
// базі з суфіксом _test, яку створює і мігрує test/db/global-setup.ts.
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    root: './',
    include: ['test/db/**/*.db-spec.ts'],
    globalSetup: ['test/db/global-setup.ts'],
    setupFiles: ['test/db/setup-env.ts'],
    // Усі файли ділять одну базу, тому запускаються по черзі.
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
