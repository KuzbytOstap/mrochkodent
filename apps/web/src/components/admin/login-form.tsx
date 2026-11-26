"use client";

import { useActionState, useEffect, useRef } from "react";
import { login } from "@/app/admin/login/actions";
import type { LoginState } from "@/lib/admin-types";

const ERRORS: Record<NonNullable<LoginState["error"]>, string> = {
  invalid: "Неправильний пароль.",
  rateLimited: "Забагато спроб. Спробуйте пізніше.",
  notConfigured: "Вхід не налаштовано на сервері.",
};

const INITIAL_STATE: LoginState = {};

export function LoginForm() {
  const [state, formAction, pending] = useActionState(login, INITIAL_STATE);
  const passwordRef = useRef<HTMLInputElement>(null);

  // На час нової спроби стара відмова зникає: коли прийде така сама, її буде
  // видно як нову, і екранний читач оголосить її ще раз.
  const error = pending ? undefined : state.error;

  useEffect(() => {
    // Після відповіді React очищує поле, а кнопка, вимкнена на час запиту,
    // губить фокус. Повертаємо його в поле, щоб пароль можна було ввести знову.
    if (state.error === "invalid") passwordRef.current?.focus();
  }, [state]);

  return (
    <form action={formAction} className="grid gap-5">
      <div>
        <label htmlFor="password" className="mb-1.5 block font-medium">
          Пароль
        </label>
        {/* 16px у полі: менший шрифт змушує iOS масштабувати сторінку при
            фокусі. scroll-margin лишає над клавіатурою місце для відмови. */}
        <input
          ref={passwordRef}
          id="password"
          name="password"
          type="password"
          autoComplete="current-password"
          autoFocus
          required
          enterKeyHint="go"
          aria-invalid={error === "invalid" ? true : undefined}
          aria-describedby={error ? "login-error" : undefined}
          className="block w-full scroll-mt-20 scroll-mb-40 rounded-lg border border-line bg-paper px-3.5 py-3 text-base focus:border-spruce focus:outline-2 focus:outline-offset-0 focus:outline-spruce aria-invalid:border-danger"
        />
      </div>

      {error && (
        <p
          id="login-error"
          role="alert"
          className="rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger"
        >
          {ERRORS[error]}
        </p>
      )}

      <button
        type="submit"
        disabled={pending}
        className="h-14 w-full touch-manipulation rounded-xl bg-spruce px-6 text-lg font-semibold text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce active:bg-spruce-deep disabled:bg-spruce/60"
      >
        {pending ? "Входимо…" : "Увійти"}
      </button>
    </form>
  );
}
