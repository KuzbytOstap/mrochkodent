import "server-only";
import { unstable_rethrow } from "next/navigation";
import { requireAdminSession } from "./admin-session";
import type {
  AdminAppointment,
  AdminAppointmentList,
  AdminFilter,
  CalendarAppointments,
  DoctorScheduleException,
  ScheduleClosureRequest,
  ScheduleException,
  StaffBookingRequest,
  WorkingHours,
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
  init: { method?: "GET" | "POST" | "PUT" | "DELETE"; body?: unknown } = {},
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
 * CONFIRMED -> CANCELLED: слот звільняється, запис лишається в історії.
 * Повторне скасування API відхиляє з 409.
 */
export async function cancelAdminAppointment(
  id: string,
  reason?: string,
): Promise<AdminAppointment> {
  return adminApi<AdminAppointment>(`${appointmentPath(id)}/cancel`, {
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

/**
 * Винятки в розкладі лікарів, починаючи з дати from (YYYY-MM-DD за Києвом),
 * одним списком за датою і часом. API віддає їх окремо для кожного лікаря,
 * тому запити йдуть паралельно.
 */
export async function listScheduleExceptions(
  doctors: { id: string; firstName: string; lastName: string }[],
  from: string,
): Promise<DoctorScheduleException[]> {
  const query = new URLSearchParams({ from });
  const lists = await Promise.all(
    doctors.map(async ({ id, firstName, lastName }) =>
      (
        await adminApi<ScheduleException[]>(
          `${doctorPath(id)}/schedule-exceptions?${query}`,
        )
      ).map((item) => ({ ...item, doctor: { id, firstName, lastName } })),
    ),
  );
  return lists
    .flat()
    .sort(
      (a, b) =>
        a.date.localeCompare(b.date) ||
        (a.startTime ?? "").localeCompare(b.startTime ?? "") ||
        a.doctor.lastName.localeCompare(b.doctor.lastName, "uk"),
    );
}

/**
 * Закриває весь день або проміжок у розкладі лікаря. Якщо закриття
 * перетинається з підтвердженим записом чи чинною заявкою, API нічого не
 * зберігає і відповідає 409 зі списком цих записів у тілі помилки.
 */
export async function closeDoctorSchedule(
  request: ScheduleClosureRequest,
): Promise<ScheduleException> {
  return adminApi<ScheduleException>(
    `${doctorPath(request.doctorId)}/schedule-exceptions`,
    {
      method: "POST",
      body: {
        date: request.date,
        type: "CLOSED",
        startTime: request.startTime,
        endTime: request.endTime,
        note: request.note,
      },
    },
  );
}

/** Видаляє виняток. Вже видалений API позначає 404. */
export async function removeDoctorScheduleException(
  doctorId: string,
  exceptionId: string,
): Promise<void> {
  await adminApi<void>(
    `${doctorPath(doctorId)}/schedule-exceptions/${encodeURIComponent(exceptionId)}`,
    { method: "DELETE" },
  );
}

/** Тижневий розклад лікаря, від понеділка, проміжки за часом. */
export async function getWorkingHours(doctorId: string): Promise<WorkingHours[]> {
  return adminApi<WorkingHours[]>(`${doctorPath(doctorId)}/working-hours`);
}

/**
 * Заміняє весь тижневий розклад лікаря. Якщо записи після зміни опиняться
 * поза робочими годинами, API нічого не зберігає і відповідає 409 зі списком.
 */
export async function setWorkingHours(
  doctorId: string,
  items: WorkingHours[],
): Promise<WorkingHours[]> {
  return adminApi<WorkingHours[]>(`${doctorPath(doctorId)}/working-hours`, {
    method: "PUT",
    body: { items },
  });
}

function doctorPath(id: string): string {
  return `/admin/doctors/${encodeURIComponent(id)}`;
}

function appointmentPath(id: string): string {
  // id приходить від клієнта: кодуємо, щоб він лишився одним сегментом шляху.
  return `/admin/appointments/${encodeURIComponent(id)}`;
}
