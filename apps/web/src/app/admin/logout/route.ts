import { ADMIN_LOGIN_PATH, endAdminSession } from "@/lib/admin-session";

/**
 * Вихід персоналу. Це звичайний POST форми, а не server function: браузер
 * сам завантажує сторінку входу як новий документ. Після переходу засобами
 * Next.js сторінка зі списком лишалася б прихованою в DOM разом із
 * контактами пацієнтів, аж доки вкладку не перезавантажать.
 */
export async function POST(request: Request): Promise<Response> {
  if (!isSameOrigin(request)) return new Response(null, { status: 403 });

  await endAdminSession();
  return new Response(null, {
    // 303: після POST браузер відкриває сторінку входу методом GET.
    status: 303,
    // Відносна адреса: за reverse proxy сервер не знає свого зовнішнього імені.
    headers: { Location: ADMIN_LOGIN_PATH, "Cache-Control": "no-store" },
  });
}

/**
 * Запит з іншого сайту не має завершувати сесію адміністратора. Для server
 * functions походження запиту перевіряє Next.js, а route handler мусить
 * зробити це сам.
 */
function isSameOrigin(request: Request): boolean {
  // Sec-Fetch-Site виставляє браузер, сторінка підробити його не може.
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";

  // Браузер не надсилає Sec-Fetch-Site по http поза localhost: тоді
  // порівнюємо Origin з адресою, на яку прийшов запит.
  const origin = request.headers.get("origin");
  // Без Origin це не форма з чужої сторінки, а, наприклад, curl.
  if (origin === null) return true;
  const host =
    request.headers.get("x-forwarded-host") ?? request.headers.get("host");
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}
