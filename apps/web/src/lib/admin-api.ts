import "server-only";
import { unstable_rethrow } from "next/navigation";
import { requireAdminSession } from "./admin-session";
import type {
  AdminAppointment,
  AdminAppointmentList,
  AdminFilter,
  CalendarAppointments,
  StaffBookingRequest,
} from "./admin-types";
import { api, ApiError } from "./api";

// Адміністративні endpoint API. Єдине місце, де ADMIN_API_KEY додається до
// запиту: ключ не повертається з функцій і не потрапляє в props.

/** Найбільший limit, який приймає GET /admin/appointments. */
const LIST_LIMIT = 200;

// Друковані символи ASCII. На інших fetch кидає помилку, текст якої містить
// сам заголовок, тобто ключ опинився б у журналі сервера.
const HEADER_SAFE = /^[\x20-\x7e]+$/;

/**
 * Запит до адміністративного endpoint. Сесію перевіряє сама функція, тому
 * жоден виклик із цього модуля не дійде до API без неї, навіть якщо про
 * перевірку забуде викликач. Кидає ApiError або TypeError, як обіцяє api().
 */
async function adminApi<T>(
  path: string,
  init: { method?: "GET" | "POST"; body?: unknown } = {},
): Promise<T> {
  await requireAdminSession();

  const key = process.env.ADMIN_API_KEY;
  if (!key || !HEADER_SAFE.test(key)) {
    throw new TypeError("ADMIN_API_KEY is missing or cannot be sent in a header");
  }

  try {
    return await api<T>(path, {
      ...init,
      headers: { Authorization: `Bearer ${key}` },
    });
  } catch (error) {
    unstable_rethrow(error);
    if (error instanceof ApiError || error instanceof TypeError) throw error;
    // Тайм-аут приходить як DOMException, зіпсована відповідь як SyntaxError.
    // Для викликача це та сама недоступність API, що й обрив з'єднання.
    throw new TypeError("Admin API request failed", { cause: error });
  }
}

/**
 * Заявки для фільтра списку. Без чинної сесії веде на сторінку входу. Кидає
 * ApiError або TypeError, якщо API не відповів.
 */
export async function listAdminAppointments(
  filter: AdminFilter,
): Promise<AdminAppointmentList> {
  const query = new URLSearchParams({ limit: String(LIST_LIMIT) });
  if (filter === "pending") query.set("status", "PENDING");
  else if (filter === "confirmed") query.set("status", "CONFIRMED");
  return adminApi<AdminAppointmentList>(`/admin/appointments?${query}`);
}

/**
 * Підтверджені записи й заявки, що очікують рішення, з початком у [from, to).
 * Два запити замість одного без статусу: відхилені, скасовані й
 * протерміновані календарю не потрібні і не мають з'їдати ліміт відповіді.
 */
export async function listCalendarAppointments(
  from: Date,
  to: Date,
): Promise<CalendarAppointments> {
  const lists = await Promise.all(
    (["PENDING", "CONFIRMED"] as const).map((status) => {
      const query = new URLSearchParams({
        status,
        from: from.toISOString(),
        to: to.toISOString(),
        limit: String(LIST_LIMIT),
      });
      return adminApi<AdminAppointmentList>(`/admin/appointments?${query}`);
    }),
  );
  return {
    items: lists
      .flatMap((list) => list.items)
      .sort(
        (a, b) =>
          Date.parse(a.startsAt) - Date.parse(b.startsAt) ||
          a.id.localeCompare(b.id),
      ),
    truncated: lists.some((list) => list.total > list.items.length),
  };
}

export async function getAdminAppointment(
  id: string,
): Promise<AdminAppointment> {
  return adminApi<AdminAppointment>(appointmentPath(id));
}

/** PENDING -> CONFIRMED. Повторне рішення API відхиляє з 409. */
export async function confirmAdminAppointment(
  id: string,
): Promise<AdminAppointment> {
  return adminApi<AdminAppointment>(`${appointmentPath(id)}/confirm`, {
    method: "POST",
  });
}

/** PENDING -> REJECTED. Повторне рішення API відхиляє з 409. */
export async function rejectAdminAppointment(
  id: string,
  reason?: string,
): Promise<AdminAppointment> {
  return adminApi<AdminAppointment>(`${appointmentPath(id)}/reject`, {
    method: "POST",
    body: { reason },
  });
}

/**
 * Запис від персоналу. API створює його одразу CONFIRMED і відповідає 409,
 * якщо в лікаря вже є прийом у цей час. Працівник вводить лише телефон, тому
 * спосіб зв'язку завжди дзвінок.
 */
export async function createStaffAppointment(
  request: StaffBookingRequest,
): Promise<AdminAppointment> {
  return adminApi<AdminAppointment>("/admin/appointments", {
    method: "POST",
    body: {
      serviceId: request.serviceId,
      doctorId: request.doctorId,
      startsAt: request.startsAt,
      firstName: request.firstName,
      lastName: request.lastName,
      phone: request.phone,
      contactChannel: "PHONE_CALL",
    },
  });
}

function appointmentPath(id: string): string {
  // id приходить від клієнта: кодуємо, щоб він лишився одним сегментом шляху.
  return `/admin/appointments/${encodeURIComponent(id)}`;
}
