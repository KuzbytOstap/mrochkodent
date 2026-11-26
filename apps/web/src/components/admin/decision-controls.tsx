"use client";

import { unstable_rethrow } from "next/navigation";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { flushSync } from "react-dom";
import { confirmAppointment, rejectAppointment } from "@/app/admin/actions";
import {
  APPOINTMENT_STATUS_LABELS,
  REASON_MAX_LENGTH,
  type DecisionResult,
} from "@/lib/admin-types";
import { useNotice } from "./notices";

type Decision = "confirm" | "reject";

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

// Висота 48px: кнопки рішення натискають пальцем, часто на ходу.
const BUTTON =
  "min-h-12 flex-1 touch-manipulation rounded-xl px-4 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed";

/**
 * Підтвердження і відхилення заявки, що очікує рішення. Після рішення сервер
 * сам перемальовує список (refresh() у server function), тому тут лишається
 * показати результат: повідомлення живе в NoticeBoard і переживає зникнення
 * цієї картки.
 */
export function DecisionControls({
  appointmentId,
  summary,
  describedBy,
  stackOnLarge = false,
}: {
  appointmentId: string;
  /** Пацієнт і час прийому для повідомлення про результат. */
  summary: string;
  /** id заголовка картки: з ним екранний читач каже, чия це кнопка. */
  describedBy: string;
  /**
   * На широкому екрані кнопки одна під одною: тиждень календаря там іде
   * вузькими колонками. На телефоні той самий тиждень це список на всю
   * ширину, і кнопки лишаються поруч.
   */
  stackOnLarge?: boolean;
}) {
  const showNotice = useNotice();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();
  const reasonId = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const rejectRef = useRef<HTMLButtonElement>(null);
  const retryFocus = useRef<HTMLElement | null>(null);

  // Кнопка, вимкнена на час запиту, губить фокус. Якщо рішення не збереглося
  // і картка лишилась, повертаємо його: спробу можна повторити з клавіатури,
  // не шукаючи кнопку заново. preventScroll: сторінку за цей час могли
  // прокрутити.
  useEffect(() => {
    if (isPending) return;
    const button = retryFocus.current;
    retryFocus.current = null;
    if (button?.isConnected && document.activeElement === document.body) {
      button.focus({ preventScroll: true });
    }
  }, [isPending]);

  // Після переходу на інший фільтр Next.js не знімає сторінку, а ховає її зі
  // збереженим станом. Відкрита форма з чернеткою причини не має чекати там
  // на повернення: до того часу про неї вже забудуть.
  useLayoutEffect(
    () => () => {
      setRejecting(false);
      setReason("");
    },
    [],
  );

  function decide(decision: Decision, button: HTMLElement | null) {
    if (isPending) return;
    retryFocus.current = document.activeElement === button ? button : null;
    startTransition(async () => {
      const result = await (
        decision === "confirm"
          ? confirmAppointment(appointmentId)
          : rejectAppointment(appointmentId, reason.trim() || undefined)
      ).catch((error: unknown): DecisionResult => {
        // Перенаправлення з server function теж приходить винятком: його має
        // обробити Next.js, а не це повідомлення про збій.
        unstable_rethrow(error);
        return { ok: false, kind: "unavailable" };
      });
      report(decision, result);
    });
  }

  function report(decision: Decision, result: DecisionResult) {
    if (result.ok) {
      showNotice(
        "success",
        decision === "confirm"
          ? `Заявку підтверджено: ${summary}.`
          : `Заявку відхилено: ${summary}.`,
      );
      return;
    }
    switch (result.kind) {
      case "alreadyDecided":
        // Не збій: рішення вже є, просто його ухвалили раніше або в іншій
        // вкладці. Сервер уже оновив список.
        showNotice(
          "warning",
          result.status
            ? `Цю заявку вже обробили раніше: зараз вона має статус «${APPOINTMENT_STATUS_LABELS[result.status]}». Список оновлено.`
            : "Цю заявку вже обробили раніше. Список оновлено.",
        );
        return;
      case "notFound":
        showNotice("error", "Заявку не знайдено. Оновіть сторінку.");
        return;
      case "invalid":
        showNotice(
          "error",
          "Не вдалося зберегти: причина задовга або дані некоректні.",
        );
        return;
      case "unauthorized":
        showNotice("error", "Сесія закінчилась. Увійдіть знову.");
        // Коротка пауза, щоб повідомлення встигли прочитати: на сторінці
        // входу його вже не буде, і форма з'явилася б без пояснення.
        // Перехід засобами браузера, а не роутера Next.js: той лишив би цю
        // сторінку прихованою в DOM разом із контактами пацієнтів. replace:
        // кнопка «Назад» після входу не має вести на сторінку без сесії.
        window.setTimeout(
          () => window.location.replace("/admin/login"),
          SESSION_NOTICE_MS,
        );
        return;
      case "unavailable":
        showNotice("error", "Не вдалося зберегти рішення. Спробуйте ще раз.");
        return;
    }
  }

  function openReject() {
    // flushSync: форма має бути в розмітці ще до того, як переводити фокус.
    flushSync(() => setRejecting(true));
    // Причина необов'язкова. На сенсорному екрані фокус у полі підняв би
    // клавіатуру і сховав кнопки, тому там фокус отримує сама форма, а поле
    // чекає на дотик. З клавіатурою і мишею можна одразу писати.
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      reasonRef.current?.focus();
    } else {
      formRef.current?.focus();
    }
  }

  function closeReject() {
    flushSync(() => setRejecting(false));
    // Форма зникла разом із фокусом: повертаємо його туди, звідки її відкрили.
    rejectRef.current?.focus();
  }

  function handleReject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    decide("reject", (event.nativeEvent as SubmitEvent).submitter);
  }

  function handleFormKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    if (!isPending) closeReject();
  }

  if (rejecting) {
    return (
      <form
        ref={formRef}
        tabIndex={-1}
        aria-label="Відхилення заявки"
        aria-describedby={describedBy}
        onSubmit={handleReject}
        onKeyDown={handleFormKeyDown}
        className="scroll-my-4 outline-none"
      >
        <label htmlFor={reasonId} className="mb-1.5 block font-medium">
          Причина
          <span className="font-normal text-ink-soft">
            {" "}
            (необов&apos;язково)
          </span>
        </label>
        {/* 16px у полі: менший шрифт змушує iOS масштабувати сторінку при
            фокусі. Нижній scroll-margin лишає кнопки видимими над
            клавіатурою. */}
        <textarea
          id={reasonId}
          ref={reasonRef}
          name="reason"
          rows={3}
          maxLength={REASON_MAX_LENGTH}
          autoCapitalize="sentences"
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          readOnly={isPending}
          className="block w-full scroll-mt-20 scroll-mb-40 rounded-lg border border-line bg-paper px-3.5 py-3 text-base focus:border-spruce focus:outline-2 focus:outline-offset-0 focus:outline-spruce read-only:text-ink-soft"
        />
        <p
          aria-hidden
          className="mt-1 text-right text-sm text-ink-soft tabular-nums"
        >
          {reason.length}/{REASON_MAX_LENGTH}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          <button
            type="submit"
            disabled={isPending}
            className={`${BUTTON} bg-danger font-semibold whitespace-nowrap text-white hover:bg-danger/90 focus-visible:outline-danger active:bg-danger/90 disabled:bg-danger/60`}
          >
            {isPending ? "Зберігаємо…" : "Відхилити заявку"}
          </button>
          <button
            type="button"
            disabled={isPending}
            onClick={closeReject}
            className={`${BUTTON} border border-line bg-paper font-medium text-ink hover:border-ink-soft focus-visible:outline-spruce disabled:text-ink-soft/60`}
          >
            Скасувати
          </button>
        </div>
      </form>
    );
  }

  return (
    <div className={`flex gap-2 ${stackOnLarge ? "lg:flex-col" : ""}`}>
      <button
        type="button"
        disabled={isPending}
        onClick={(event) => decide("confirm", event.currentTarget)}
        aria-describedby={describedBy}
        className={`${BUTTON} bg-spruce font-semibold text-white hover:bg-spruce-deep focus-visible:outline-spruce active:bg-spruce-deep disabled:bg-spruce/60`}
      >
        {isPending ? "Зберігаємо…" : "Підтвердити"}
      </button>
      <button
        ref={rejectRef}
        type="button"
        disabled={isPending}
        onClick={openReject}
        aria-describedby={describedBy}
        className={`${BUTTON} border border-danger/50 font-semibold text-danger hover:bg-danger-soft focus-visible:outline-danger active:bg-danger-soft disabled:border-line disabled:text-ink-soft/60`}
      >
        Відхилити
      </button>
    </div>
  );
}
