import { resolve } from 'node:path';

/**
 * Адреса тестової бази: TEST_DATABASE_URL або DATABASE_URL із назвою бази,
 * доповненою суфіксом _test. Робоча база тестами не зачіпається.
 */
export function testDatabaseUrl(): string {
  try {
    process.loadEnvFile(resolve(import.meta.dirname, '../../../../.env'));
  } catch {
    // .env не обов'язковий
  }
  if (process.env.TEST_DATABASE_URL) return process.env.TEST_DATABASE_URL;

  const base = process.env.DATABASE_URL;
  if (!base) throw new Error('DATABASE_URL or TEST_DATABASE_URL is required');
  const url = new URL(base);
  if (!url.pathname.endsWith('_test')) url.pathname += '_test';
  return url.toString();
}
