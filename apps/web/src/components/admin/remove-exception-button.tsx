"use client";

import { useTransition } from "react";
import { removeScheduleException } from "@/app/admin/actions";
import type { ScheduleRemovalResult } from "@/lib/admin-types";
import { formatTimeRange } from "@/lib/kyiv-time";
import { useNotice } from "./notices";

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

/**
 * Видаляє виняток. Закритий час знову стає доступним для запису, якщо він
 * вільний за тижневим розкладом і не зайнятий записом.
 */
export function RemoveExceptionButton({
  doctorId,
  exceptionId,
  summary,
  describedBy,
}: {
  doctorId: string;
  exceptionId: string;
  /** Лікар, дата і час винятку для повідомлення про результат. */
  summary: string;
  /** id опису винятку: з ним екранний читач каже, що саме видаляється. */
  describedBy: string;
}) {
  const showNotice = useNotice();
  const [isPending, startTransition] = useTransition();

  function remove() {
    if (isPending) return;
    startTransition(async () => {
      const result = await removeScheduleException(doctorId, exceptionId).catch(
        (): ScheduleRemovalResult => ({ ok: false, kind: "unavailable" }),
      );
      if (result.ok) {
        showNotice("success", `Виняток видалено: ${summary}.`);
        return;
      }
      switch (result.kind) {
        case "conflict": {
          // Не збій: записи цього дня тримаються лише на цих годинах.
          const visits = result.conflicts
            .map(
              (c) =>
                `${formatTimeRange(c.startsAt, c.endsAt)} ${c.patientLastName} ${c.patientFirstName}`,
            )
            .join("; ");
          showNotice(
            "warning",
            `Не видалено: без цих годин записи опиняться поза робочим часом${
              visits ? ` (${visits})` : ""
            }. Записи не змінено.`,
          );
          return;
        }
        case "notFound":
          showNotice("warning", "Цей виняток уже видалили. Список оновлено.");
          return;
        case "unauthorized":
          showNotice("error", "Сесія закінчилась. Увійдіть знову.");
          window.setTimeout(
            () => window.location.replace("/admin/login"),
            SESSION_NOTICE_MS,
          );
          return;
        case "unavailable":
          showNotice("error", "Не вдалося видалити виняток. Спробуйте ще раз.");
          return;
      }
    });
  }

  return (
    <button
      type="button"
      onClick={remove}
      disabled={isPending}
      aria-describedby={describedBy}
      className="min-h-11 shrink-0 touch-manipulation rounded-xl border border-danger/50 px-4 font-medium text-danger hover:bg-danger-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger disabled:border-line disabled:text-ink-soft/60"
    >
      {isPending ? "Видаляємо…" : "Видалити"}
    </button>
  );
}
