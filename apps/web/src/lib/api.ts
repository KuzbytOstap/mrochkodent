import "server-only";
import { headers } from "next/headers";

// Адреса API відома лише серверу Next.js: браузер ходить до API через
// сторінки, route handlers і server functions цього застосунку.
const API_URL = (
  process.env.API_URL ?? `http://localhost:${process.env.API_PORT ?? 4000}`
).replace(/\/+$/, "");

const TIMEOUT_MS = 8000;

export class ApiError extends Error {
  constructor(
    readonly status: number,
    /** Поле message з тіла помилки NestJS: рядок або список рядків. */
    readonly detail: string | string[] | undefined,
    /** Усе тіло помилки, якщо API додав до нього подробиці. */
    readonly body: unknown = null,
  ) {
    super(`API responded with ${status}`);
  }
}

/**
 * Запит до API. Передає адресу клієнта в X-Forwarded-For, щоб ліміт запитів
 * API рахувався для відвідувача, а не для сервера сайту (API має мати
 * TRUST_PROXY=1). Кидає ApiError на відповідь не 2xx і TypeError, якщо API
 * недоступний.
 */
export async function api<T>(
  path: string,
  init: {
    method?: "GET" | "POST" | "PUT" | "DELETE";
    body?: unknown;
    /** Додаткові заголовки запиту, наприклад Authorization. */
    headers?: Record<string, string>;
  } = {},
): Promise<T> {
  // Спершу передані заголовки: Accept, X-Forwarded-For і Content-Type
  // функція задає сама.
  const requestHeaders: Record<string, string> = {
    ...init.headers,
    Accept: "application/json",
  };
  const clientIp = (await headers())
    .get("x-forwarded-for")
    ?.split(",")[0]
    .trim();
  if (clientIp) requestHeaders["X-Forwarded-For"] = clientIp;
  if (init.body !== undefined) {
    requestHeaders["Content-Type"] = "application/json";
  }

  const response = await fetch(`${API_URL}${path}`, {
    method: init.method ?? "GET",
    headers: requestHeaders,
    body: init.body === undefined ? undefined : JSON.stringify(init.body),
    cache: "no-store",
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) {
    const payload = (await response.json().catch(() => null)) as {
      message?: string | string[];
    } | null;
    throw new ApiError(response.status, payload?.message, payload);
  }
  // 204 No Content, наприклад після DELETE: тіла немає.
  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}
