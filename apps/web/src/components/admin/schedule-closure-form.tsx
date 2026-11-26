"use client";

import Link from "next/link";
import {
  useId,
  useLayoutEffect,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { closeSchedule } from "@/app/admin/actions";
import { INPUT } from "@/components/booking/contact-fields";
import {
  APPOINTMENT_STATUS_LABELS,
  SCHEDULE_NOTE_MAX_LENGTH,
  type ScheduleClosureResult,
  type ScheduleConflict,
} from "@/lib/admin-types";
import {
  formatDayTitle,
  formatShortDate,
  formatTimeRange,
  kyivDateKey,
} from "@/lib/kyiv-time";
import { calendarHref } from "./calendar-params";
import { useNotice } from "./notices";

type Mode = "day" | "interval";

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

const LABEL = "mb-1.5 block font-medium";

type FormError =
  | "noDoctor"
  | "pastDate"
  | "badRange"
  | Exclude<Exclude<ScheduleClosureResult, { ok: true }>["kind"], "conflict">;

const ERRORS: Record<FormError, string> = {
  noDoctor: "Оберіть лікаря.",
  pastDate: "Минулу дату закрити не можна.",
  badRange: "Початок має бути раніше за кінець.",
  invalid: "Перевірте дату й час: початок має бути раніше за кінець.",
  notFound: "Лікаря не знайдено. Оновіть сторінку.",
  unauthorized: "Сесія закінчилась. Увійдіть знову.",
  unavailable: "Не вдалося зберегти. Спробуйте ще раз.",
};

/**
 * Закриття часу лікаря: увесь день або проміжок. Якщо в цей час уже є
 * підтверджений запис чи заявка, що чекає рішення, API нічого не зберігає, а
 * форма показує ці записи. Дата й час київські.
 */
export function ScheduleClosureForm({
  doctors,
  today,
}: {
  doctors: { id: string; name: string }[];
  /** Сьогоднішня київська дата з сервера. */
  today: string;
}) {
  const showNotice = useNotice();
  const id = useId();
  const [doctorId, setDoctorId] = useState("");
  const [date, setDate] = useState(today);
  const [mode, setMode] = useState<Mode>("day");
  const [startTime, setStartTime] = useState("12:00");
  const [endTime, setEndTime] = useState("13:00");
  const [note, setNote] = useState("");
  const [error, setError] = useState<FormError | null>(null);
  const [conflicts, setConflicts] = useState<ScheduleConflict[] | null>(null);
  const [isPending, startTransition] = useTransition();

  // Після переходу на інший екран Next.js ховає сторінку зі збереженим
  // станом. Старий список конфліктів після повернення вже нічого не значить.
  useLayoutEffect(
    () => () => {
      setError(null);
      setConflicts(null);
    },
    [],
  );

  /** Будь-яка зміна полів робить показаний результат застарілим. */
  function edit<T>(set: (value: T) => void) {
    return (value: T) => {
      set(value);
      setError(null);
      setConflicts(null);
    };
  }

  const doctorName = doctors.find((d) => d.id === doctorId)?.name ?? "";
  const what =
    mode === "day" ? "весь день" : `${startTime} до ${endTime}`;

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isPending) return;
    if (!doctorId) return setError("noDoctor");
    if (date < today) return setError("pastDate");
    if (mode === "interval" && startTime >= endTime) {
      return setError("badRange");
    }

    setError(null);
    setConflicts(null);
    startTransition(async () => {
      const result = await closeSchedule({
        doctorId,
        date,
        ...(mode === "interval" && { startTime, endTime }),
        note: note.trim() || undefined,
      }).catch(
        (): ScheduleClosureResult => ({ ok: false, kind: "unavailable" }),
      );

      if (result.ok) {
        showNotice(
          "success",
          `Закрито: ${doctorName}, ${formatDayTitle(date).toLowerCase()}, ${what}.`,
        );
        setNote("");
        return;
      }
      if (result.kind === "conflict") {
        setConflicts(result.conflicts);
        return;
      }
      setError(result.kind);
      if (result.kind === "unauthorized") {
        // Перехід засобами браузера: сторінка з графіком не має лишитися
        // прихованою в DOM.
        window.setTimeout(
          () => window.location.replace("/admin/login"),
          SESSION_NOTICE_MS,
        );
      }
    });
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      aria-labelledby={`${id}-title`}
      className="rounded-2xl border border-line bg-paper p-4 sm:p-5"
    >
      <h2 id={`${id}-title`} className="text-lg font-semibold">
        Закрити час лікаря
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        Закритий час зникає із запису на сайті й ручного запису. Дата й час
        київські.
      </p>

      <div className="mt-4 grid gap-4">
        <div>
          <label htmlFor={`${id}-doctor`} className={LABEL}>
            Лікар
          </label>
          <select
            id={`${id}-doctor`}
            name="doctor"
            value={doctorId}
            onChange={(event) => edit(setDoctorId)(event.target.value)}
            aria-invalid={error === "noDoctor" ? true : undefined}
            className={`${INPUT} min-h-12`}
          >
            <option value="" disabled>
              Оберіть лікаря
            </option>
            {doctors.map((doctor) => (
              <option key={doctor.id} value={doctor.id}>
                {doctor.name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label htmlFor={`${id}-date`} className={LABEL}>
            Дата
          </label>
          <input
            id={`${id}-date`}
            name="date"
            type="date"
            min={today}
            required
            value={date}
            onChange={(event) => edit(setDate)(event.target.value)}
            aria-invalid={error === "pastDate" ? true : undefined}
            className={`${INPUT} min-h-12`}
          />
        </div>

        <fieldset>
          <legend className={LABEL}>Що закрити</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["day", "Весь день"],
                ["interval", "Проміжок"],
              ] as const
            ).map(([value, label]) => (
              <label
                key={value}
                className={`flex min-h-12 cursor-pointer touch-manipulation items-center justify-center rounded-xl border px-3 font-medium select-none has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-spruce ${
                  mode === value
                    ? "border-spruce bg-mint ring-1 ring-spruce"
                    : "border-line bg-paper hover:border-spruce"
                }`}
              >
                <input
                  type="radio"
                  name="mode"
                  value={value}
                  checked={mode === value}
                  onChange={() => edit(setMode)(value)}
                  className="sr-only"
                />
                {label}
              </label>
            ))}
          </div>
        </fieldset>

        {mode === "interval" && (
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label htmlFor={`${id}-start`} className={LABEL}>
                З
              </label>
              <input
                id={`${id}-start`}
                name="startTime"
                type="time"
                step={300}
                required
                value={startTime}
                onChange={(event) => edit(setStartTime)(event.target.value)}
                aria-invalid={error === "badRange" ? true : undefined}
                className={`${INPUT} min-h-12 tabular-nums`}
              />
            </div>
            <div>
              <label htmlFor={`${id}-end`} className={LABEL}>
                До
              </label>
              <input
                id={`${id}-end`}
                name="endTime"
                type="time"
                step={300}
                required
                value={endTime}
                onChange={(event) => edit(setEndTime)(event.target.value)}
                aria-invalid={error === "badRange" ? true : undefined}
                className={`${INPUT} min-h-12 tabular-nums`}
              />
            </div>
          </div>
        )}

        <div>
          <label htmlFor={`${id}-note`} className={LABEL}>
            Примітка
            <span className="font-normal text-ink-soft">
              {" "}
              (необов&apos;язково)
            </span>
          </label>
          <input
            id={`${id}-note`}
            name="note"
            maxLength={SCHEDULE_NOTE_MAX_LENGTH}
            placeholder="Наприклад, відпустка або навчання"
            value={note}
            onChange={(event) => setNote(event.target.value)}
            className={`${INPUT} min-h-12`}
          />
        </div>
      </div>

      {error && (
        <p
          role="alert"
          className="mt-4 rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger"
        >
          {ERRORS[error]}
        </p>
      )}

      {conflicts && <ConflictList conflicts={conflicts} date={date} />}

      <button
        type="submit"
        disabled={isPending}
        className="mt-5 min-h-12 w-full touch-manipulation rounded-xl bg-spruce px-5 font-semibold text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce active:bg-spruce-deep disabled:bg-spruce/60"
      >
        {isPending ? "Зберігаємо…" : "Закрити"}
      </button>
    </form>
  );
}

/** Записи, через які закриття не збереглося. */
function ConflictList({
  conflicts,
  date,
}: {
  conflicts: ScheduleConflict[];
  date: string;
}) {
  return (
    <div
      role="alert"
      className="mt-4 rounded-xl border border-amber/50 bg-amber-soft px-4 py-3 text-amber"
    >
      <p className="font-semibold">
        Не збережено: на цей час уже є записи
      </p>
      <p className="mt-1 text-sm">
        Наявні записи не змінено. Спершу перенесіть чи скасуйте їх або оберіть
        інший час.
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
            </li>
          ))}
        </ul>
      )}
      <Link
        href={calendarHref(
          "day",
          conflicts[0] ? kyivDateKey(conflicts[0].startsAt) : date,
        )}
        className="mt-3 inline-flex min-h-11 touch-manipulation items-center font-medium text-spruce underline underline-offset-4 focus-visible:outline-2 focus-visible:outline-spruce"
      >
        Відкрити цей день у календарі
      </Link>
    </div>
  );
}
