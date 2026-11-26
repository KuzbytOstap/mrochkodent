import { testDatabaseUrl } from './test-database.js';

export const ADMIN_KEY = 'test-admin-key-0123456789abcdef0123456789';

// Змінні процесу мають пріоритет над .env, тож API у тестах піде в тестову базу.
process.env.DATABASE_URL = testDatabaseUrl();
process.env.ADMIN_API_KEY = ADMIN_KEY;
