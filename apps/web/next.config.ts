import { resolve } from "node:path";
import type { NextConfig } from "next";

// Один .env у корені репозиторію для всіх застосунків (див. CLAUDE.md).
// Якщо файлу немає (наприклад, у CI), беремо значення з оточення процесу.
try {
  process.loadEnvFile(resolve(import.meta.dirname, "../../.env"));
} catch {
  // .env не обов'язковий
}

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
