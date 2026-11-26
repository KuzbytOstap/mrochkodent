import { NextResponse, type NextRequest } from "next/server";
import {
  ADMIN_LOGIN_PATH,
  ADMIN_PATH,
  ADMIN_SESSION_COOKIE,
  verifySessionToken,
} from "@/lib/admin-session";

/**
 * Рання перевірка для адмінки: без чинної сесії відвідувач отримує справжній
 * HTTP-редирект на сторінку входу ще до того, як сервер надішле хоч якийсь
 * HTML. Це зручність, а не захист: доступ до даних перевіряють
 * requireAdminSession() і server functions у app/admin.
 */
export function proxy(request: NextRequest) {
  // Server functions приходять як POST на адресу сторінки. Вони мають дійти
  // до власної перевірки і повернути unauthorized, а не отримати редирект.
  if (request.method !== "GET" && request.method !== "HEAD") {
    return NextResponse.next();
  }

  const signedIn = verifySessionToken(
    request.cookies.get(ADMIN_SESSION_COOKIE)?.value,
  );
  const onLoginPage =
    request.nextUrl.pathname.replace(/\/+$/, "") === ADMIN_LOGIN_PATH;

  if (onLoginPage) {
    // З чинною сесією форма входу не потрібна.
    return signedIn
      ? NextResponse.redirect(new URL(ADMIN_PATH, request.url))
      : NextResponse.next();
  }
  return signedIn
    ? NextResponse.next()
    : NextResponse.redirect(new URL(ADMIN_LOGIN_PATH, request.url));
}

// Лише адмінка: /booking, /_next/* та решта публічних адрес proxy не проходять.
export const config = {
  matcher: "/admin/:path*",
};
