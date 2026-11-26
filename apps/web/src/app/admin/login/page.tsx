import type { Metadata } from "next";
import { redirect, unstable_rethrow } from "next/navigation";
import { Suspense } from "react";
import { LoginForm } from "@/components/admin/login-form";
import { ADMIN_PATH, hasAdminSession } from "@/lib/admin-session";

export const metadata: Metadata = {
  title: "Вхід для персоналу | MrochkoDent",
  // Службова сторінка: пошуковикам вона не потрібна.
  robots: { index: false, follow: false },
};

export default function AdminLoginPage() {
  return (
    <main className="mx-auto w-full max-w-sm flex-1 px-4 pt-10 pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-24">
      <p className="font-display text-sm font-medium text-spruce">MrochkoDent</p>
      <h1 className="mt-3 font-display text-[clamp(1.5rem,7vw,2rem)] leading-[1.15] font-medium text-balance">
        Вхід для персоналу
      </h1>

      <div className="mt-8">
        <LoginForm />
      </div>

      {/* Форма не залежить від запиту і входить у статичну оболонку. Cookie
          читає лише ця перевірка, тому Suspense огортає тільки її. */}
      <Suspense fallback={null}>
        <SignedInRedirect />
      </Suspense>
    </main>
  );
}

/**
 * Відвідувачу з чинною сесією форма входу не потрібна. Зазвичай його раніше
 * перенаправляє proxy.ts, ця перевірка лишається на випадок, коли запит
 * пройшов повз нього.
 */
async function SignedInRedirect() {
  let signedIn = false;
  try {
    signedIn = await hasAdminSession();
  } catch (error) {
    unstable_rethrow(error);
    // Next.js 16.4 у режимі розробки: коли форму відправлено без JavaScript і
    // вхід не вдався, сторінка рендериться ще у фазі server function, і
    // cookies() кидає InvariantError. Редирект тут лише зручність, тому без
    // відповіді про сесію просто лишаємо форму.
  }
  if (signedIn) redirect(ADMIN_PATH);
  return null;
}
