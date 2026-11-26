"use server";

import { refresh, revalidatePath } from "next/cache";
import { unstable_rethrow } from "next/navigation";
import {
  confirmAdminAppointment,
  createStaffAppointment,
  getAdminAppointment,
  rejectAdminAppointment,
} from "@/lib/admin-api";
import { CALENDAR_PATH } from "@/components/admin/calendar-params";
import { ADMIN_PATH, hasAdminSession } from "@/lib/admin-session";
import {
  REASON_MAX_LENGTH,
  type AdminAppointment,
  type AppointmentStatus,
  type DecisionResult,
  type StaffBookingRequest,
  type StaffBookingResult,
} from "@/lib/admin-types";
import { ApiError } from "@/lib/api";
import { fieldErrorsFromApi, normalizePhone } from "@/lib/booking-validation";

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

  const given: unknown = reason;
  if (given !== undefined && typeof given !== "string") {
    return { ok: false, kind: "invalid" };
  }
  const trimmed = given?.trim() || undefined;
  if (trimmed !== undefined && trimmed.length > REASON_MAX_LENGTH) {
    return { ok: false, kind: "invalid" };
  }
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
