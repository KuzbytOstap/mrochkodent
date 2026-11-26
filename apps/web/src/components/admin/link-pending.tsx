"use client";

import { useLinkStatus } from "next/link";

/**
 * Позначка «перехід триває» для посилання, у якому вона стоїть. Список
 * заявок щоразу приходить із сервера, тож без неї натискання вкладки якусь
 * мить нічим не підтверджувалося б. Місце під позначку зайняте завжди, а
 * з'являється вона із затримкою: розмітка не стрибає, швидкий перехід не
 * блимає.
 */
export function LinkPending({ className = "" }: { className?: string }) {
  const { pending } = useLinkStatus();
  return (
    <span
      aria-hidden
      className={`size-1.5 shrink-0 rounded-full bg-current transition-opacity ${
        pending
          ? "opacity-100 delay-150 motion-safe:animate-pulse motion-safe:[animation-delay:300ms]"
          : "opacity-0"
      } ${className}`}
    />
  );
}
