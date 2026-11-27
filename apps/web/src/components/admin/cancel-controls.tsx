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
import { cancelAppointment } from "@/app/admin/actions";
import {
  APPOINTMENT_STATUS_LABELS,
  REASON_MAX_LENGTH,
  type DecisionResult,
} from "@/lib/admin-types";
import { useNotice } from "./notices";

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

// Висота 48px: кнопки натискають пальцем, часто на ходу.
const BUTTON =
  "min-h-12 flex-1 touch-manipulation rounded-xl px-4 focus-visible:outline-2 focus-visible:outline-offset-2 disabled:cursor-not-allowed";

/**
 * Скасування підтвердженого прийому. Спершу питає підтвердження: дію не
 * можна відкотити, а пацієнта доведеться повідомити окремо. Після
 * скасування сервер сам перемальовує сторінку (refresh() у server function),
 * а повідомлення живе в NoticeBoard.
 */
export function CancelControls({
  appointmentId,
  summary,
  describedBy,
}: {
  appointmentId: string;
  /** Пацієнт і час прийому: для питання і повідомлення про результат. */
  summary: string;
  /** id заголовка запису: з ним екранний читач каже, чий це прийом. */
  describedBy: string;
}) {
  const showNotice = useNotice();
  const [confirming, setConfirming] = useState(false);
  const [reason, setReason] = useState("");
  const [isPending, startTransition] = useTransition();
  const id = useId();
  const formRef = useRef<HTMLFormElement>(null);
  const reasonRef = useRef<HTMLTextAreaElement>(null);
  const openRef = useRef<HTMLButtonElement>(null);
  const retryFocus = useRef<HTMLElement | null>(null);

  // Якщо скасування не вдалося і форма лишилась, повертаємо фокус на кнопку.
  useEffect(() => {
    if (isPending) return;
    const button = retryFocus.current;
    retryFocus.current = null;
    if (button?.isConnected && document.activeElement === document.body) {
      button.focus({ preventScroll: true });
    }
  }, [isPending]);

  // Після переходу на інший екран Next.js ховає сторінку зі станом.
  // Відкрите питання з чернеткою причини не має чекати там на повернення.
  useLayoutEffect(
    () => () => {
      setConfirming(false);
      setReason("");
    },
    [],
  );

  function open() {
    flushSync(() => setConfirming(true));
    // На сенсорному екрані фокус у полі підняв би клавіатуру і сховав кнопки.
    if (window.matchMedia("(hover: hover) and (pointer: fine)").matches) {
      reasonRef.current?.focus();
    } else {
      formRef.current?.focus();
    }
  }

  function close() {
    flushSync(() => setConfirming(false));
    openRef.current?.focus();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (isPending) return;
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    retryFocus.current = document.activeElement === submitter ? submitter : null;
    startTransition(async () => {
      const result = await cancelAppointment(
        appointmentId,
        reason.trim() || undefined,
      ).catch((error: unknown): DecisionResult => {
        unstable_rethrow(error);
        return { ok: false, kind: "unavailable" };
      });
      report(result);
    });
  }

  function report(result: DecisionResult) {
    if (result.ok) {
      showNotice("success", `Прийом скасовано: ${summary}.`);
      return;
    }
    switch (result.kind) {
      case "alreadyDecided":
        showNotice(
          "warning",
          result.status
            ? `Цей прийом уже не підтверджений: зараз він має статус «${APPOINTMENT_STATUS_LABELS[result.status]}». Сторінку оновлено.`
            : "Цей прийом уже змінили раніше. Сторінку оновлено.",
        );
        return;
      case "notFound":
        showNotice("error", "Запис не знайдено. Оновіть сторінку.");
        return;
      case "invalid":
        showNotice("error", "Не вдалося скасувати: причина задовга.");
        return;
      case "unauthorized":
        showNotice("error", "Сесія закінчилась. Увійдіть знову.");
        window.setTimeout(
          () => window.location.replace("/admin/login"),
          SESSION_NOTICE_MS,
        );
        return;
      case "unavailable":
        showNotice("error", "Не вдалося скасувати прийом. Спробуйте ще раз.");
        return;
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    if (event.key !== "Escape" || event.nativeEvent.isComposing) return;
    if (!isPending) close();
  }

  if (!confirming) {
    return (
      <button
        ref={openRef}
        type="button"
        onClick={open}
        aria-describedby={describedBy}
        className={`${BUTTON} w-full border border-danger/50 font-semibold text-danger hover:bg-danger-soft focus-visible:outline-danger active:bg-danger-soft`}
      >
        Скасувати прийом
      </button>
    );
  }

  return (
    <form
      ref={formRef}
      tabIndex={-1}
      aria-labelledby={`${id}-question`}
      aria-describedby={describedBy}
      onSubmit={handleSubmit}
      onKeyDown={handleKeyDown}
      className="scroll-my-4 rounded-xl border border-danger/40 bg-danger-soft/60 p-3 outline-none"
    >
      <p id={`${id}-question`} className="font-semibold text-danger">
        Скасувати прийом?
      </p>
      <p className="mt-0.5 text-sm wrap-anywhere">{summary}</p>
      <p className="mt-1 text-sm text-ink-soft">
        Запис лишиться в історії зі статусом «Скасована», а час стане вільним.
        Пацієнта повідомте самі.
      </p>

      <label htmlFor={`${id}-reason`} className="mt-3 mb-1.5 block font-medium">
        Причина
        <span className="font-normal text-ink-soft"> (необов&apos;язково)</span>
      </label>
      {/* 16px у полі: менший шрифт змушує iOS масштабувати сторінку. */}
      <textarea
        id={`${id}-reason`}
        ref={reasonRef}
        name="cancelReason"
        rows={2}
        maxLength={REASON_MAX_LENGTH}
        autoCapitalize="sentences"
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        readOnly={isPending}
        className="block w-full scroll-mt-20 scroll-mb-40 rounded-lg border border-line bg-paper px-3.5 py-3 text-base focus:border-spruce focus:outline-2 focus:outline-offset-0 focus:outline-spruce read-only:text-ink-soft"
      />
      <div className="mt-3 flex flex-wrap gap-2">
        <button
          type="submit"
          disabled={isPending}
          className={`${BUTTON} bg-danger font-semibold whitespace-nowrap text-white hover:bg-danger/90 focus-visible:outline-danger active:bg-danger/90 disabled:bg-danger/60`}
        >
          {isPending ? "Скасовуємо…" : "Так, скасувати"}
        </button>
        <button
          type="button"
          disabled={isPending}
          onClick={close}
          className={`${BUTTON} border border-line bg-paper font-medium whitespace-nowrap text-ink hover:border-ink-soft focus-visible:outline-spruce disabled:text-ink-soft/60`}
        >
          Не скасовувати
        </button>
      </div>
    </form>
  );
}
