import "server-only";
import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";
import type { LoginState } from "./admin-types";

// Сесія персоналу без сховища на сервері: підписаний токен у HttpOnly cookie.
// Тут зібране все, що відповідає на питання "чи це персонал": пароль, токен,
// cookie і ліміт спроб входу.

export const ADMIN_PATH = "/admin";
export const ADMIN_LOGIN_PATH = "/admin/login";
/** Куди форма «Вийти» надсилає POST: app/admin/logout/route.ts. */
export const ADMIN_LOGOUT_PATH = "/admin/logout";

/** Назва cookie сесії. Її читає і proxy.ts для ранньої перевірки. */
export const ADMIN_SESSION_COOKIE = "mrochkodent_admin";

const SESSION_TTL_SECONDS = 12 * 60 * 60;
const MIN_PASSWORD_LENGTH = 12;
const TOKEN_VERSION = "v1";

const COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax",
  // У розробці сайт відкривають по http, де cookie з Secure не працює.
  secure: process.env.NODE_ENV === "production",
  // Cookie потрібна лише адмінці: на публічні сторінки браузер її не надсилає.
  path: ADMIN_PATH,
} as const;

type LoginError = NonNullable<LoginState["error"]>;

interface Secrets {
  apiKey: string;
  password: string;
}

/** Секрети адмінки або null, якщо вхід не налаштовано. */
function readSecrets(): Secrets | null {
  const apiKey = process.env.ADMIN_API_KEY ?? "";
  const password = process.env.ADMIN_PANEL_PASSWORD ?? "";
  if (apiKey === "" || password.length < MIN_PASSWORD_LENGTH) return null;
  return { apiKey, password };
}

/**
 * Підпис токена. Ключ виводиться з обох секретів, тож окремий секрет у .env
 * не потрібен, а зміна пароля чи ключа API одразу скасовує всі видані сесії.
 */
function sign(payload: string, { apiKey, password }: Secrets): string {
  const key = createHmac("sha256", apiKey)
    .update(`mrochkodent-admin-session:${password}`)
    .digest();
  return createHmac("sha256", key).update(payload).digest("base64url");
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value).digest();
}

/** Порівнює хеші однакової довжини, щоб час відповіді не видавав секрет. */
function sameSecret(a: string, b: string): boolean {
  return timingSafeEqual(digest(a), digest(b));
}

/** Токен: v1.<коли спливає, мс>.<випадкове значення>.<HMAC-SHA256>. */
function createSessionToken(secrets: Secrets, now: number): string {
  const expiresAt = now + SESSION_TTL_SECONDS * 1000;
  const nonce = randomBytes(16).toString("base64url");
  const payload = `${TOKEN_VERSION}.${expiresAt}.${nonce}`;
  return `${payload}.${sign(payload, secrets)}`;
}

/**
 * true, якщо токен підписаний чинними секретами і ще не сплив. Не залежить
 * від запиту, тому підходить і для proxy.ts.
 */
export function verifySessionToken(token: string | undefined): boolean {
  const secrets = readSecrets();
  if (!token || !secrets) return false;

  const parts = token.split(".");
  if (parts.length !== 4 || parts[0] !== TOKEN_VERSION) return false;
  const [version, expiresAt, nonce, signature] = parts;

  // Спершу підпис: до нього вміст токена це лише те, що надіслав клієнт.
  const payload = `${version}.${expiresAt}.${nonce}`;
  if (!sameSecret(signature, sign(payload, secrets))) return false;

  // Термін дії перевіряє сервер: Max-Age у cookie це лише прохання до браузера.
  const expires = Number(expiresAt);
  return Number.isSafeInteger(expires) && Date.now() < expires;
}

/** true, якщо запит має чинну сесію персоналу. */
export async function hasAdminSession(): Promise<boolean> {
  // Чинність сесії залежить від поточного часу, а не лише від cookie. Для
  // Next.js це означає справжній запит: відповідь не можна підготувати
  // наперед, під час пререндеру чи prefetch.
  await connection();
  return verifySessionToken((await cookies()).get(ADMIN_SESSION_COOKIE)?.value);
}

/** Для сторінок і завантаження даних: без чинної сесії веде на сторінку входу. */
export async function requireAdminSession(): Promise<void> {
  if (!(await hasAdminSession())) redirect(ADMIN_LOGIN_PATH);
}

// Захист від перебору пароля. Лічильники живуть у пам'яті процесу: для одного
// екземпляра сайту цього досить, після перезапуску відлік починається знову.
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES_PER_CLIENT = 5;
// Загальна межа потрібна, бо X-Forwarded-For можна підробити і з кожною
// спробою називатися новим клієнтом.
const MAX_FAILURES_TOTAL = 50;
const ALL_CLIENTS = "all";

interface FailureCount {
  count: number;
  resetAt: number;
}

// На globalThis, а не в змінній модуля: у розробці модуль перезавантажується
// після кожної правки, і лічильники обнулялися б.
const globalStore = globalThis as typeof globalThis & {
  __mrochkodentAdminLoginFailures?: Map<string, FailureCount>;
};
const failures = (globalStore.__mrochkodentAdminLoginFailures ??= new Map());

function isBlocked(key: string, limit: number, now: number): boolean {
  const entry = failures.get(key);
  return entry !== undefined && now < entry.resetAt && entry.count >= limit;
}

function recordFailure(key: string, limit: number, now: number): void {
  let entry = failures.get(key);
  if (entry && now < entry.resetAt) {
    entry.count += 1;
  } else {
    entry = { count: 1, resetAt: now + FAILURE_WINDOW_MS };
    failures.set(key, entry);
  }
  if (entry.count === limit) {
    // JSON.stringify: адреса клієнта приходить із заголовка, який він сам задає.
    console.warn(
      `Admin sign-in is blocked for ${JSON.stringify(key)} until ${new Date(entry.resetAt).toISOString()}`,
    );
  }
}

/** Адреса клієнта, визначена так само, як у lib/api.ts. */
async function clientAddress(): Promise<string> {
  const forwarded = (await headers()).get("x-forwarded-for");
  return forwarded?.split(",")[0].trim() || "unknown";
}

/**
 * Перевіряє пароль і відкриває сесію. Повертає причину відмови або undefined,
 * якщо вхід вдався. Ставить cookie, тому викликається лише із server function.
 */
export async function signInAdmin(
  password: string,
): Promise<LoginError | undefined> {
  const secrets = readSecrets();
  if (!secrets) {
    console.warn(
      `Admin sign-in is disabled: set ADMIN_API_KEY and an ADMIN_PANEL_PASSWORD of at least ${MIN_PASSWORD_LENGTH} characters`,
    );
    return "notConfigured";
  }

  const client = `client:${await clientAddress()}`;
  const now = Date.now();
  // Поки діє обмеження, пароль не перевіряється зовсім: відповідь не має
  // підказувати, чи була б спроба вдалою.
  if (
    isBlocked(client, MAX_FAILURES_PER_CLIENT, now) ||
    isBlocked(ALL_CLIENTS, MAX_FAILURES_TOTAL, now)
  ) {
    return "rateLimited";
  }

  // NFKC: той самий пароль із різних клавіатур може прийти різними кодами
  // (наприклад, "й" одним символом або літерою з окремим діакритичним знаком).
  if (!sameSecret(password.normalize("NFKC"), secrets.password.normalize("NFKC"))) {
    // Прострочені лічильники прибираємо тут же: нові з'являються лише з
    // невдалими спробами, тож пам'ять не росте без меж.
    for (const [key, entry] of failures) {
      if (now >= entry.resetAt) failures.delete(key);
    }
    recordFailure(client, MAX_FAILURES_PER_CLIENT, now);
    recordFailure(ALL_CLIENTS, MAX_FAILURES_TOTAL, now);
    return "invalid";
  }

  failures.delete(client);
  (await cookies()).set(
    ADMIN_SESSION_COOKIE,
    createSessionToken(secrets, now),
    { ...COOKIE_OPTIONS, maxAge: SESSION_TTL_SECONDS },
  );
  return undefined;
}

/**
 * Завершує сесію в браузері. Змінює cookie, тому викликається лише з route
 * handler виходу (app/admin/logout/route.ts), а не під час рендеру сторінки.
 */
export async function endAdminSession(): Promise<void> {
  // Браузер видаляє cookie лише за тим самим Path, з яким її отримав.
  (await cookies()).delete({ name: ADMIN_SESSION_COOKIE, ...COOKIE_OPTIONS });
}
