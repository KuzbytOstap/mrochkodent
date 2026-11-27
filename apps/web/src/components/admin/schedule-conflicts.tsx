import Link from "next/link";
import {
  APPOINTMENT_STATUS_LABELS,
  type ScheduleConflict,
} from "@/lib/admin-types";
import {
  formatShortDate,
  formatTimeRange,
  kyivDateKey,
} from "@/lib/kyiv-time";
import { calendarHref } from "./calendar-params";

/**
 * Записи, через які зміну графіка не збережено. Біля кожного посилання на
 * його день у календарі: там запис можна відкрити й вирішити, що з ним
 * робити. Дата й час київські.
 */
export function ScheduleConflicts({
  title,
  conflicts,
}: {
  title: string;
  conflicts: ScheduleConflict[];
}) {
  return (
    <div
      role="alert"
      className="rounded-xl border border-amber/50 bg-amber-soft px-4 py-3 text-amber"
    >
      <p className="font-semibold">{title}</p>
      <p className="mt-1 text-sm">
        Наявні записи не змінено. Спершу перенесіть чи скасуйте їх або змініть
        графік інакше.
      </p>
      {conflicts.length > 0 && (
        <ul className="mt-3 space-y-2 text-ink">
          {conflicts.map((item) => (
            <li
              key={item.id}
              className="rounded-lg bg-paper/80 px-3 py-2 wrap-anywhere"
            >
              <span className="font-semibold tabular-nums">
                {formatShortDate(item.startsAt)},{" "}
                {formatTimeRange(item.startsAt, item.endsAt)}
              </span>
              <span className="block">
                {item.patientLastName} {item.patientFirstName},{" "}
                {item.serviceName}
              </span>
              <span className="block text-sm text-ink-soft">
                {APPOINTMENT_STATUS_LABELS[item.status]}
              </span>
              <Link
                href={calendarHref("day", kyivDateKey(item.startsAt))}
                className="-my-1 inline-flex min-h-11 touch-manipulation items-center text-sm font-medium text-spruce underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-spruce"
              >
                Відкрити {formatShortDate(item.startsAt)} у календарі
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
