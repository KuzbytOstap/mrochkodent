"use client";

import {
  useId,
  useLayoutEffect,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { saveWeeklyHours } from "@/app/admin/actions";
import { INPUT } from "@/components/booking/contact-fields";
import {
  WEEKLY_HOURS_MAX_ITEMS,
  type ScheduleConflict,
  type WeeklyHoursResult,
  type WorkingHours,
} from "@/lib/admin-types";
import { useNotice } from "./notices";
import { ScheduleConflicts } from "./schedule-conflicts";

const WEEKDAYS = [
  "Понеділок",
  "Вівторок",
  "Середа",
  "Четвер",
  "П'ятниця",
  "Субота",
  "Неділя",
] as const;

/** Проміжок, який з'являється, коли вихідний роблять робочим. */
const DEFAULT_INTERVAL = { start: "09:00", end: "18:00" };

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

interface Interval {
  /** Стабільний ключ рядка, поки проміжок редагують. */
  key: number;
  start: string;
  end: string;
}

interface DayDraft {
  working: boolean;
  /** Проміжки зберігаються і для вихідного: їх повернуть, якщо день знову зробити робочим. */
  intervals: Interval[];
}

type FormError = Exclude<
  Exclude<WeeklyHoursResult, { ok: true }>["kind"],
  "conflict"
>;

const ERRORS: Record<FormError, string> = {
  invalid: "Перевірте години: проміжки одного дня не мають перетинатися.",
  notFound: "Лікаря не знайдено. Оновіть сторінку.",
  unauthorized: "Сесія закінчилась. Увійдіть знову.",
  unavailable: "Не вдалося зберегти графік. Спробуйте ще раз.",
};

let nextKey = 0;

function draftFrom(hours: WorkingHours[]): DayDraft[] {
  return WEEKDAYS.map((_, index) => {
    const intervals = hours
      .filter((h) => h.weekday === index + 1)
      .sort((a, b) => a.startTime.localeCompare(b.startTime))
      .map((h) => ({ key: nextKey++, start: h.startTime, end: h.endTime }));
    return intervals.length > 0
      ? { working: true, intervals }
      : {
          working: false,
          intervals: [{ key: nextKey++, ...DEFAULT_INTERVAL }],
        };
  });
}

function itemsFrom(days: DayDraft[]): WorkingHours[] {
  return days.flatMap((day, index) =>
    day.working
      ? day.intervals.map((i) => ({
          weekday: index + 1,
          startTime: i.start,
          endTime: i.end,
        }))
      : [],
  );
}

/** Однаковий вигляд для порівняння: дні по черзі, проміжки за часом. */
function canonical(items: WorkingHours[]): string {
  return items
    .map((i) => `${i.weekday} ${i.startTime}-${i.endTime}`)
    .sort()
    .join(",");
}

/** "HH:MM" плюс хвилини, не далі 23:55. */
function plusMinutes(time: string, minutes: number): string {
  const total = Math.min(
    Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) + minutes,
    23 * 60 + 55,
  );
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

/**
 * Новий проміжок: година одразу після найпізнішого, щоб не перетинатися з
 * наявними. Пізно ввечері місця може не лишитися, тоді підкаже помилка дня.
 */
function nextInterval(intervals: Interval[]): { start: string; end: string } {
  const latest = intervals.reduce(
    (max, i) => (i.end > max ? i.end : max),
    "00:00",
  );
  const start = latest <= "22:00" ? latest : "22:00";
  return { start, end: plusMinutes(start, 60) };
}

/** Помилка дня для підказки біля нього, або null. */
function dayError(day: DayDraft): string | null {
  if (!day.working) return null;
  if (day.intervals.some((i) => !i.start || !i.end)) {
    return "Вкажіть початок і кінець кожного проміжку.";
  }
  if (day.intervals.some((i) => i.start >= i.end)) {
    return "Початок має бути раніше за кінець.";
  }
  const sorted = [...day.intervals].sort((a, b) =>
    a.start.localeCompare(b.start),
  );
  if (sorted.some((i, n) => n > 0 && i.start < sorted[n - 1].end)) {
    return "Проміжки цього дня перетинаються.";
  }
  return null;
}

/**
 * Тижневий графік лікаря: робочі дні й проміжки з понеділка по неділю.
 * Зберігається весь тиждень разом. Винятки на конкретні дати діють поверх
 * нього, і ця форма їх не змінює.
 */
export function WeeklyHoursForm({
  doctors,
  hoursByDoctor,
}: {
  doctors: { id: string; name: string }[];
  /** Збережений графік кожного лікаря з сервера. */
  hoursByDoctor: Record<string, WorkingHours[]>;
}) {
  const showNotice = useNotice();
  const id = useId();
  const [doctorId, setDoctorId] = useState("");
  const [days, setDays] = useState<DayDraft[] | null>(null);
  const [error, setError] = useState<FormError | null>(null);
  const [conflicts, setConflicts] = useState<ScheduleConflict[] | null>(null);
  const [isPending, startTransition] = useTransition();
  const conflictsRef = useRef<HTMLDivElement>(null);

  // Після переходу на інший екран Next.js ховає сторінку зі збереженим
  // станом. Старий результат після повернення вже нічого не значить.
  useLayoutEffect(
    () => () => {
      setError(null);
      setConflicts(null);
    },
    [],
  );

  const saved = doctorId ? (hoursByDoctor[doctorId] ?? []) : [];
  const items = days ? itemsFrom(days) : [];
  const dirty = days !== null && canonical(items) !== canonical(saved);
  const errors = days?.map(dayError) ?? [];
  const tooMany = items.length > WEEKLY_HOURS_MAX_ITEMS;
  const doctorName = doctors.find((d) => d.id === doctorId)?.name ?? "";

  function chooseDoctor(next: string) {
    setDoctorId(next);
    setDays(next ? draftFrom(hoursByDoctor[next] ?? []) : null);
    setError(null);
    setConflicts(null);
  }

  /** Зміна одного дня; показаний результат після неї застаріває. */
  function updateDay(index: number, change: (day: DayDraft) => DayDraft) {
    setDays((current) =>
      current?.map((day, n) => (n === index ? change(day) : day)) ?? null,
    );
    setError(null);
    setConflicts(null);
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isPending || !days || !doctorId) return;
    if (errors.some(Boolean) || tooMany) return;

    setError(null);
    setConflicts(null);
    startTransition(async () => {
      const result = await saveWeeklyHours(doctorId, items).catch(
        (): WeeklyHoursResult => ({ ok: false, kind: "unavailable" }),
      );
      if (result.ok) {
        showNotice("success", `Тижневий графік збережено: ${doctorName}.`);
        return;
      }
      if (result.kind === "conflict") {
        // Введений графік лишається у формі: його можна виправити й зберегти знову.
        setConflicts(result.conflicts);
        requestAnimationFrame(() =>
          conflictsRef.current?.scrollIntoView({ block: "nearest" }),
        );
        return;
      }
      setError(result.kind);
      if (result.kind === "unauthorized") {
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
        Тижневий графік
      </h2>
      <p className="mt-1 text-sm text-ink-soft">
        Звичайні робочі години лікаря на кожен день тижня, київський час.
        Винятки на конкретні дати нижче діють поверх нього.
      </p>

      <div className="mt-4 max-w-sm">
        <label htmlFor={`${id}-doctor`} className="mb-1.5 block font-medium">
          Лікар
        </label>
        <select
          id={`${id}-doctor`}
          name="weeklyDoctor"
          value={doctorId}
          onChange={(event) => chooseDoctor(event.target.value)}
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

      {days && (
        <>
          <ul className="mt-5 divide-y divide-line border-y border-line">
            {days.map((day, index) => (
              <DayRow
                key={WEEKDAYS[index]}
                name={WEEKDAYS[index]}
                day={day}
                error={errors[index]}
                onChange={(change) => updateDay(index, change)}
              />
            ))}
          </ul>

          {tooMany && (
            <p role="alert" className="mt-4 font-medium text-danger">
              Забагато проміжків: API приймає до {WEEKLY_HOURS_MAX_ITEMS} на
              тиждень.
            </p>
          )}
          {error && (
            <p
              role="alert"
              className="mt-4 rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger"
            >
              {ERRORS[error]}
            </p>
          )}
          {conflicts && (
            <div ref={conflictsRef} className="mt-4 scroll-my-4">
              <ScheduleConflicts
                title="Не збережено: із новими годинами ці записи опиняться поза робочим часом"
                conflicts={conflicts}
              />
            </div>
          )}

          <div className="mt-5 flex flex-col gap-3 sm:flex-row sm:items-center">
            <button
              type="submit"
              disabled={isPending || !dirty || errors.some(Boolean) || tooMany}
              className="min-h-12 touch-manipulation rounded-xl bg-spruce px-5 font-semibold text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce active:bg-spruce-deep disabled:bg-spruce/50"
            >
              {isPending ? "Зберігаємо…" : "Зберегти тиждень"}
            </button>
            <button
              type="button"
              disabled={isPending || !dirty}
              onClick={() => chooseDoctor(doctorId)}
              className="min-h-12 touch-manipulation rounded-xl border border-line bg-paper px-5 font-medium hover:border-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce disabled:text-ink-soft/60"
            >
              Скасувати зміни
            </button>
            <p className="text-sm text-ink-soft" aria-live="polite">
              {dirty ? "Є незбережені зміни." : "Збережено."}
            </p>
          </div>
        </>
      )}
    </form>
  );
}

function DayRow({
  name,
  day,
  error,
  onChange,
}: {
  name: string;
  day: DayDraft;
  error: string | null;
  onChange: (change: (day: DayDraft) => DayDraft) => void;
}) {
  const id = useId();
  return (
    <li className="py-3" data-weekday={name}>
      <fieldset aria-describedby={error ? `${id}-error` : undefined}>
        <legend className="sr-only">{name}</legend>
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 sm:grid sm:grid-cols-[9rem_minmax(0,1fr)] sm:items-start">
          <div className="flex items-center gap-3 sm:min-h-12">
            <label className="flex min-h-11 cursor-pointer touch-manipulation items-center gap-2.5 font-medium select-none">
              <input
                type="checkbox"
                checked={day.working}
                onChange={(event) =>
                  onChange((d) => ({ ...d, working: event.target.checked }))
                }
                className="size-5 accent-spruce"
              />
              {name}
            </label>
          </div>

          {day.working ? (
            <div className="w-full space-y-2 sm:w-auto">
              {day.intervals.map((interval, n) => (
                <div key={interval.key} className="flex items-center gap-2">
                  <input
                    type="time"
                    step={300}
                    value={interval.start}
                    aria-label={`${name}, проміжок ${n + 1}, початок`}
                    aria-invalid={error ? true : undefined}
                    onChange={(event) =>
                      onChange((d) => ({
                        ...d,
                        intervals: d.intervals.map((i) =>
                          i.key === interval.key
                            ? { ...i, start: event.target.value }
                            : i,
                        ),
                      }))
                    }
                    className={`${INPUT} min-h-11 w-auto min-w-0 flex-1 tabular-nums sm:w-32 sm:flex-none`}
                  />
                  <span aria-hidden className="text-ink-soft">
                    до
                  </span>
                  <input
                    type="time"
                    step={300}
                    value={interval.end}
                    aria-label={`${name}, проміжок ${n + 1}, кінець`}
                    aria-invalid={error ? true : undefined}
                    onChange={(event) =>
                      onChange((d) => ({
                        ...d,
                        intervals: d.intervals.map((i) =>
                          i.key === interval.key
                            ? { ...i, end: event.target.value }
                            : i,
                        ),
                      }))
                    }
                    className={`${INPUT} min-h-11 w-auto min-w-0 flex-1 tabular-nums sm:w-32 sm:flex-none`}
                  />
                  {day.intervals.length > 1 && (
                    <button
                      type="button"
                      aria-label={`${name}: прибрати проміжок ${n + 1}`}
                      onClick={() =>
                        onChange((d) => ({
                          ...d,
                          intervals: d.intervals.filter(
                            (i) => i.key !== interval.key,
                          ),
                        }))
                      }
                      className="inline-flex size-11 shrink-0 touch-manipulation items-center justify-center rounded-xl text-ink-soft hover:bg-danger-soft hover:text-danger focus-visible:outline-2 focus-visible:outline-spruce"
                    >
                      <svg aria-hidden viewBox="0 0 20 20" className="size-5">
                        <path
                          d="M5 5l10 10M15 5L5 15"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                        />
                      </svg>
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() =>
                  onChange((d) => ({
                    ...d,
                    intervals: [
                      ...d.intervals,
                      { key: nextKey++, ...nextInterval(d.intervals) },
                    ],
                  }))
                }
                className="-mx-2 min-h-11 touch-manipulation rounded-lg px-2 text-sm font-medium text-spruce hover:underline focus-visible:outline-2 focus-visible:outline-spruce"
              >
                Додати проміжок
              </button>
              {error && (
                <p id={`${id}-error`} className="text-sm text-danger">
                  {error}
                </p>
              )}
            </div>
          ) : (
            <p className="text-ink-soft sm:flex sm:min-h-12 sm:items-center">
              Вихідний
            </p>
          )}
        </div>
      </fieldset>
    </li>
  );
}
