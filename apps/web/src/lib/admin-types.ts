// Типи адмінки заявок. Контракт API: OpenAPI в apps/api (/docs-json), розділ
// "admin: appointments". Спільного коду між застосунками немає, тому типи
// описані тут вручну, як і в booking-types.ts.

import type { Appointment, ContactChannel } from "./booking-types";

export type AppointmentStatus = Appointment["status"];

/** AppointmentDto з API: заявка разом із контактами пацієнта. */
export interface AdminAppointment extends Appointment {
  source: "PUBLIC" | "STAFF";
  patientFirstName: string;
  patientLastName: string;
  patientMiddleName: string | null;
  /** E.164, наприклад +380501234567. */
  phone: string;
  email: string | null;
  contactChannel: ContactChannel;
  comment: string | null;
  consentAt: string | null;
  /** Коли заявку підтвердили, відхилили, скасували або вона протермінувалась. */
  decidedAt: string | null;
  statusReason: string | null;
  createdAt: string;
}

/** Відповідь GET /admin/appointments. */
export interface AdminAppointmentList {
  items: AdminAppointment[];
  /** Скільки записів відповідає фільтру загалом, items може бути менше. */
  total: number;
}

/** Фільтр списку. Значення збігається з параметром адреси /admin?status=... */
export const ADMIN_FILTERS = ["pending", "confirmed", "all"] as const;

export type AdminFilter = (typeof ADMIN_FILTERS)[number];

export const DEFAULT_ADMIN_FILTER: AdminFilter = "pending";

export const ADMIN_FILTER_LABELS: Record<AdminFilter, string> = {
  pending: "Очікують рішення",
  confirmed: "Підтверджені",
  all: "Усі",
};

export const APPOINTMENT_STATUS_LABELS: Record<AppointmentStatus, string> = {
  PENDING: "Очікує рішення",
  CONFIRMED: "Підтверджена",
  REJECTED: "Відхилена",
  CANCELLED: "Скасована",
  EXPIRED: "Протермінована",
};

/** Найбільша довжина причини відхилення, яку приймає API. */
export const REASON_MAX_LENGTH = 500;

/**
 * Результат підтвердження чи відхилення. Очікувані відмови повертаються
 * значенням, щоб інтерфейс показав зрозуміле повідомлення.
 */
export type DecisionResult =
  | { ok: true; appointment: AdminAppointment }
  | {
      ok: false;
      /** Заявку вже обробили раніше (API 409). status: її поточний стан, якщо його вдалося дізнатися. */
      kind: "alreadyDecided";
      status: AppointmentStatus | null;
    }
  | {
      ok: false;
      /**
       * unauthorized: сесії немає або вона закінчилась, треба увійти знову;
       * notFound: заявки з таким id немає; invalid: API відхилив дані
       * (наприклад, задовга причина); unavailable: API не відповів або
       * адмінка не налаштована.
       */
      kind: "unauthorized" | "notFound" | "invalid" | "unavailable";
    };

/** Режим календаря. Значення збігається з параметром адреси /admin/calendar?view=... */
export const CALENDAR_VIEWS = ["day", "week"] as const;

export type CalendarView = (typeof CALENDAR_VIEWS)[number];

export const CALENDAR_VIEW_LABELS: Record<CalendarView, string> = {
  day: "День",
  week: "Тиждень",
};

/** Записи календаря за проміжок: підтверджені й ті, що очікують рішення. */
export interface CalendarAppointments {
  items: AdminAppointment[];
  /** true, якщо в проміжку більше записів, ніж вмістилося у відповідь. */
  truncated: boolean;
}

/**
 * Виняток у розкладі лікаря (ScheduleExceptionDto). Дата й час київські:
 * так їх зберігає і віддає API, перетворювати не треба.
 */
export interface ScheduleException {
  id: string;
  /** YYYY-MM-DD за Києвом. */
  date: string;
  /** CLOSED: лікар не працює; WORKING_HOURS: інші робочі години дня. */
  type: "CLOSED" | "WORKING_HOURS";
  /** "HH:MM" або null, якщо виняток на весь день. */
  startTime: string | null;
  endTime: string | null;
  note: string | null;
}

/** Виняток разом із лікарем, для спільного списку графіка. */
export interface DoctorScheduleException extends ScheduleException {
  doctor: { id: string; firstName: string; lastName: string };
}

/** Запис, через який закриття не збереглося (ScheduleConflictDto). */
export interface ScheduleConflict {
  id: string;
  status: AppointmentStatus;
  startsAt: string;
  endsAt: string;
  patientFirstName: string;
  patientLastName: string;
  serviceName: string;
}

/** Закриття часу лікаря: весь день, якщо без startTime і endTime. */
export interface ScheduleClosureRequest {
  doctorId: string;
  date: string;
  startTime?: string;
  endTime?: string;
  note?: string;
}

/** Найбільша довжина примітки до винятку, яку приймає API. */
export const SCHEDULE_NOTE_MAX_LENGTH = 300;

/**
 * Результат закриття. conflict: перетин із записами, нічого не збережено;
 * invalid: API відхилив дані (наприклад, кінець раніше початку); notFound:
 * лікаря вже немає; unauthorized і unavailable як у рішеннях щодо заявок.
 */
export type ScheduleClosureResult =
  | { ok: true; exception: ScheduleException }
  | { ok: false; kind: "conflict"; conflicts: ScheduleConflict[] }
  | {
      ok: false;
      kind: "invalid" | "notFound" | "unauthorized" | "unavailable";
    };

/**
 * Результат видалення винятку. notFound: його вже видалили; conflict: без
 * цих робочих годин записи опиняться поза робочим часом, нічого не видалено.
 */
export type ScheduleRemovalResult =
  | { ok: true }
  | { ok: false; kind: "conflict"; conflicts: ScheduleConflict[] }
  | { ok: false; kind: "notFound" | "unauthorized" | "unavailable" };

/** Проміжок тижневого розкладу лікаря (WorkingHoursDto), київський час. */
export interface WorkingHours {
  /** 1 = понеділок, 7 = неділя. */
  weekday: number;
  /** "HH:MM"; кінець може бути "24:00". */
  startTime: string;
  endTime: string;
}

/** Найбільше проміжків на тиждень, яке приймає API. */
export const WEEKLY_HOURS_MAX_ITEMS = 50;

/**
 * Результат збереження тижневого графіка. conflict: записи опиняться поза
 * робочими годинами, нічого не збережено; invalid: API відхилив дані
 * (наприклад, перетин проміжків).
 */
export type WeeklyHoursResult =
  | { ok: true; hours: WorkingHours[] }
  | { ok: false; kind: "conflict"; conflicts: ScheduleConflict[] }
  | {
      ok: false;
      kind: "invalid" | "notFound" | "unauthorized" | "unavailable";
    };

/** Поля пацієнта, які працівник вводить у ручному записі. */
export type StaffBookingField = "lastName" | "firstName" | "phone";

/** Ручний запис від персоналу: тіло POST /admin/appointments без каналу зв'язку. */
export interface StaffBookingRequest {
  serviceId: string;
  doctorId: string;
  /** Початок слота з /booking/availability, ISO. */
  startsAt: string;
  firstName: string;
  lastName: string;
  phone: string;
}

/**
 * Результат ручного запису. conflict: час щойно зайняли; stale: послуга чи
 * лікар більше не доступні; invalid: API відхилив дані; unauthorized: сесія
 * закінчилась; unavailable: API не відповів.
 */
export type StaffBookingResult =
  | { ok: true; appointment: AdminAppointment }
  | {
      ok: false;
      kind: "conflict" | "stale" | "invalid" | "unauthorized" | "unavailable";
      fieldErrors?: Partial<Record<StaffBookingField, string>>;
    };

/** Стан форми входу для useActionState. */
export interface LoginState {
  /**
   * invalid: неправильний пароль; rateLimited: забагато спроб, треба
   * зачекати; notConfigured: на сервері не задано ADMIN_PANEL_PASSWORD або
   * ADMIN_API_KEY.
   */
  error?: "invalid" | "rateLimited" | "notConfigured";
}
