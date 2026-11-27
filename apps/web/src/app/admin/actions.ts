"use server";

import { refresh, revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import {
  cancelAdminAppointment,
  closeDoctorSchedule,
  confirmAdminAppointment,
  createStaffAppointment,
  getAdminAppointment,
  rejectAdminAppointment,
  removeDoctorScheduleException,
  setWorkingHours,
} from "@/lib/admin-api";
import { CALENDAR_PATH } from "@/components/admin/calendar-params";
import { ADMIN_PATH, hasAdminSession } from "@/lib/admin-session";
import {
  REASON_MAX_LENGTH,
  SCHEDULE_NOTE_MAX_LENGTH,
  type AdminAppointment,
  type AppointmentStatus,
  type DecisionResult,
  type ScheduleClosureRequest,
  type ScheduleClosureResult,
  type ScheduleConflict,
  type ScheduleRemovalResult,
  type StaffBookingRequest,
  type StaffBookingResult,
  type WeeklyHoursResult,
  type WorkingHours,
  WEEKLY_HOURS_MAX_ITEMS,
} from "@/lib/admin-types";
import { ApiError } from "@/lib/api";
import { fieldErrorsFromApi, normalizePhone } from "@/lib/booking-validation";
import { isDateKey } from "@/lib/kyiv-time";

// Server function можна викликати прямим POST з будь-якими аргументами, тому
// кожна дія сама перевіряє сесію і те, що їй передали. Типи параметрів тут
// описують лише чесного клієнта.

type DecisionFailure = Exclude<DecisionResult, { ok: true }>;

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function isUuid(value: unknown): value is string {
  return typeof value === "string" && UUID.test(value);
}

/** Підтверджує заявку (PENDING -> CONFIRMED). */
export async function confirmAppointment(id: string): Promise<DecisionResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  if (!isUuid(id)) return { ok: false, kind: "notFound" };
  return decide(id, () => confirmAdminAppointment(id));
}

/** Відхиляє заявку (PENDING -> REJECTED) з необов'язковою причиною. */
export async function rejectAppointment(
  id: string,
  reason?: string,
): Promise<DecisionResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  if (!isUuid(id)) return { ok: false, kind: "notFound" };
  const trimmed = parseReason(reason);
  if (trimmed === null) return { ok: false, kind: "invalid" };
  return decide(id, () => rejectAdminAppointment(id, trimmed));
}

/**
 * Ручний запис від персоналу: одразу CONFIRMED. Вільний час і перетини
 * перевіряє API, тут лише форма даних.
 */
export async function createStaffBooking(
  request: StaffBookingRequest,
): Promise<StaffBookingResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  const body = parseStaffBooking(request);
  if (!body) return { ok: false, kind: "invalid" };

  try {
    const appointment = await createStaffAppointment(body);
    // Список заявок і календар рендеряться на сервері. Після повернення до
    // них новий запис має бути там, а не в збереженій копії сторінки.
    revalidatePath(ADMIN_PATH);
    revalidatePath(CALENDAR_PATH);
    return { ok: true, appointment };
  } catch (error) {
    unstable_rethrow(error);
    if (!(error instanceof ApiError)) {
      console.error("Admin API is unavailable", error);
      return { ok: false, kind: "unavailable" };
    }
    switch (error.status) {
      case 409:
        return { ok: false, kind: "conflict" };
      case 404:
        return { ok: false, kind: "stale" };
      case 400: {
        const { lastName, firstName, phone } = fieldErrorsFromApi(error.detail);
        return {
          ok: false,
          kind: "invalid",
          fieldErrors: { lastName, firstName, phone },
        };
      }
      default:
        console.error("Admin API failed", error.status, error.detail);
        return { ok: false, kind: "unavailable" };
    }
  }
}

/** Лише відомі поля потрібних типів. Решту правил перевіряє API. */
function parseStaffBooking(input: unknown): StaffBookingRequest | null {
  if (typeof input !== "object" || input === null) return null;
  const { serviceId, doctorId, startsAt, firstName, lastName, phone } =
    input as Record<string, unknown>;
  if (!isUuid(serviceId) || !isUuid(doctorId)) return null;
  if (typeof startsAt !== "string" || Number.isNaN(Date.parse(startsAt))) {
    return null;
  }
  if (
    typeof firstName !== "string" ||
    typeof lastName !== "string" ||
    typeof phone !== "string"
  ) {
    return null;
  }
  return {
    serviceId,
    doctorId,
    startsAt,
    firstName: firstName.trim(),
    lastName: lastName.trim(),
    phone: normalizePhone(phone) ?? phone.trim(),
  };
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Закриває весь день або проміжок у розкладі лікаря. Перетин із записами
 * перевіряє API: тоді нічого не зберігається, а у відповідь приходить список
 * цих записів.
 */
export async function closeSchedule(
  request: ScheduleClosureRequest,
): Promise<ScheduleClosureResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  const body = parseClosure(request);
  if (!body) return { ok: false, kind: "invalid" };

  try {
    const exception = await closeDoctorSchedule(body);
    refresh();
    return { ok: true, exception };
  } catch (error) {
    unstable_rethrow(error);
    if (!(error instanceof ApiError)) {
      console.error("Admin API is unavailable", error);
      return { ok: false, kind: "unavailable" };
    }
    switch (error.status) {
      case 409:
        return { ok: false, kind: "conflict", conflicts: conflictsOf(error) };
      case 404:
        return { ok: false, kind: "notFound" };
      case 400:
        return { ok: false, kind: "invalid" };
      default:
        console.error("Admin API failed", error.status, error.detail);
        return { ok: false, kind: "unavailable" };
    }
  }
}

/** Видаляє виняток із розкладу лікаря. */
export async function removeScheduleException(
  doctorId: string,
  exceptionId: string,
): Promise<ScheduleRemovalResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  if (!isUuid(doctorId) || !isUuid(exceptionId)) {
    return { ok: false, kind: "notFound" };
  }
  try {
    await removeDoctorScheduleException(doctorId, exceptionId);
    refresh();
    return { ok: true };
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError && error.status === 404) {
      // Уже видалили, наприклад в іншій вкладці: список однаково застарів.
      refresh();
      return { ok: false, kind: "notFound" };
    }
    if (error instanceof ApiError && error.status === 409) {
      return { ok: false, kind: "conflict", conflicts: conflictsOf(error) };
    }
    console.error("Admin API failed to remove a schedule exception", error);
    return { ok: false, kind: "unavailable" };
  }
}

// Кінець робочого дня може бути північчю: API приймає "24:00".
const END_TIME = /^(([01]\d|2[0-3]):[0-5]\d|24:00)$/;

/**
 * Зберігає весь тижневий розклад лікаря. Якщо після зміни підтверджені
 * записи чи чинні заявки опиняться поза робочими годинами, API нічого не
 * зберігає, а у відповідь приходить список цих записів.
 */
export async function saveWeeklyHours(
  doctorId: string,
  items: WorkingHours[],
): Promise<WeeklyHoursResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  const parsed = parseWeeklyHours(items);
  if (!isUuid(doctorId) || !parsed) return { ok: false, kind: "invalid" };

  try {
    const hours = await setWorkingHours(doctorId, parsed);
    // Нові години змінюють вільний час у формах запису й календарі.
    revalidatePath(CALENDAR_PATH);
    refresh();
    return { ok: true, hours };
  } catch (error) {
    unstable_rethrow(error);
    if (!(error instanceof ApiError)) {
      console.error("Admin API is unavailable", error);
      return { ok: false, kind: "unavailable" };
    }
    switch (error.status) {
      case 409:
        return { ok: false, kind: "conflict", conflicts: conflictsOf(error) };
      case 404:
        return { ok: false, kind: "notFound" };
      case 400:
        return { ok: false, kind: "invalid" };
      default:
        console.error("Admin API failed", error.status, error.detail);
        return { ok: false, kind: "unavailable" };
    }
  }
}

/** Лише відомі поля потрібного вигляду. Перетини проміжків перевіряє API. */
function parseWeeklyHours(input: unknown): WorkingHours[] | null {
  if (!Array.isArray(input) || input.length > WEEKLY_HOURS_MAX_ITEMS) {
    return null;
  }
  const items: WorkingHours[] = [];
  for (const item of input as unknown[]) {
    if (typeof item !== "object" || item === null) return null;
    const { weekday, startTime, endTime } = item as Record<string, unknown>;
    if (
      !Number.isInteger(weekday) ||
      (weekday as number) < 1 ||
      (weekday as number) > 7 ||
      typeof startTime !== "string" ||
      typeof endTime !== "string" ||
      !TIME.test(startTime) ||
      !END_TIME.test(endTime) ||
      startTime >= endTime
    ) {
      return null;
    }
    items.push({ weekday: weekday as number, startTime, endTime });
  }
  return items;
}

/** Лише відомі поля потрібного вигляду. Решту правил перевіряє API. */
function parseClosure(input: unknown): ScheduleClosureRequest | null {
  if (typeof input !== "object" || input === null) return null;
  const { doctorId, date, startTime, endTime, note } = input as Record<
    string,
    unknown
  >;
  if (!isUuid(doctorId) || typeof date !== "string" || !isDateKey(date)) {
    return null;
  }
  const hasTime = startTime !== undefined || endTime !== undefined;
  if (
    hasTime &&
    !(
      typeof startTime === "string" &&
      typeof endTime === "string" &&
      TIME.test(startTime) &&
      TIME.test(endTime)
    )
  ) {
    return null;
  }
  if (note !== undefined && typeof note !== "string") return null;
  const trimmed = note?.trim() || undefined;
  if (trimmed && trimmed.length > SCHEDULE_NOTE_MAX_LENGTH) return null;
  return {
    doctorId,
    date,
    ...(hasTime && {
      startTime: startTime as string,
      endTime: endTime as string,
    }),
    note: trimmed,
  };
}

/** Записи з тіла 409. Без них інтерфейс однаково покаже, що є конфлікт. */
function conflictsOf(error: ApiError): ScheduleConflict[] {
  const conflicts = (error.body as { conflicts?: unknown } | null)?.conflicts;
  return Array.isArray(conflicts) ? (conflicts as ScheduleConflict[]) : [];
}

/**
 * Скасовує підтверджений прийом (CONFIRMED -> CANCELLED) з необов'язковою
 * причиною. Запис лишається в історії, слот звільняється. Повторне
 * скасування повертає alreadyDecided із поточним статусом.
 */
export async function cancelAppointment(
  id: string,
  reason?: string,
): Promise<DecisionResult> {
  if (!(await hasAdminSession())) return { ok: false, kind: "unauthorized" };
  if (!isUuid(id)) return { ok: false, kind: "notFound" };
  const trimmed = parseReason(reason);
  if (trimmed === null) return { ok: false, kind: "invalid" };
  return decide(id, () => cancelAdminAppointment(id, trimmed));
}

/** Причина: undefined, якщо порожня; null, якщо не рядок чи задовга. */
function parseReason(reason: unknown): string | undefined | null {
  if (reason !== undefined && typeof reason !== "string") return null;
  const trimmed = reason?.trim() || undefined;
  return trimmed !== undefined && trimmed.length > REASON_MAX_LENGTH
    ? null
    : trimmed;
}

async function decide(
  id: string,
  send: () => Promise<AdminAppointment>,
): Promise<DecisionResult> {
  let result: DecisionResult;
  try {
    result = { ok: true, appointment: await send() };
  } catch (error) {
    // Редирект на вхід із lib/admin-api.ts це не відмова API: віддаємо його Next.js.
    unstable_rethrow(error);
    result = await failure(id, error);
  }
  // Список відрендерений на сервері. Після рішення, свого чи чужого, заявка
  // змінила статус, тож сторінка оновлюється в цій самій відповіді.
  if (result.ok || result.kind === "alreadyDecided") refresh();
  return result;
}

/** Переводить помилку API у відмову для інтерфейсу. Текст помилки лишається в журналі сервера. */
async function failure(id: string, error: unknown): Promise<DecisionFailure> {
  if (!(error instanceof ApiError)) {
    console.error("Admin API is unavailable", error);
    return { ok: false, kind: "unavailable" };
  }
  switch (error.status) {
    case 409:
      return {
        ok: false,
        kind: "alreadyDecided",
        status: await currentStatus(id),
      };
    case 404:
      return { ok: false, kind: "notFound" };
    case 400:
      return { ok: false, kind: "invalid" };
    default:
      // 401 тут означає, що ADMIN_API_KEY сайту й API не збігаються.
      console.error("Admin API failed", error.status, error.detail);
      return { ok: false, kind: "unavailable" };
  }
}

/** Статус заявки після 409 або null, якщо дізнатися його не вдалося. */
async function currentStatus(id: string): Promise<AppointmentStatus | null> {
  try {
    return (await getAdminAppointment(id)).status;
  } catch (error) {
    unstable_rethrow(error);
    console.error("Admin API did not return the decided appointment", error);
    return null;
  }
}
