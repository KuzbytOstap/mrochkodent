import type { ContactChannel, ContactField } from "./booking-types";

// Перевірки у формі лише підказують відвідувачу. Остаточну валідацію робить
// API; правила нижче повторюють CreateAppointmentDto.

export interface ContactValues {
  firstName: string;
  lastName: string;
  middleName: string;
  phone: string;
  email: string;
  contactChannel: ContactChannel;
  comment: string;
  consent: boolean;
}

export type FieldErrors = Partial<Record<ContactField, string>>;

const NAME_MAX = 100;
const EMAIL_MAX = 254;
const COMMENT_MAX = 1000;

/** Той самий запис E.164, до якого номер зводить API. */
export function normalizePhone(raw: string): string | null {
  let value = raw.replace(/[\s().-]/g, "");
  if (/^0\d{9}$/.test(value)) value = `+38${value}`;
  else if (/^380\d{9}$/.test(value)) value = `+${value}`;
  if (!/^\+[1-9]\d{7,14}$/.test(value)) return null;
  if (value.startsWith("+380") && value.length !== 13) return null;
  return value;
}

/** Український номер групами, як його диктують: +380 50 123 45 67. */
export function formatPhone(phone: string): string {
  const match = /^\+380(\d{2})(\d{3})(\d{2})(\d{2})$/.exec(phone);
  return match ? `+380 ${match.slice(1).join(" ")}` : phone;
}

export function validateContacts(values: ContactValues): FieldErrors {
  const errors: FieldErrors = {};
  const name = (field: "firstName" | "lastName", empty: string) => {
    const value = values[field].trim();
    if (!value) errors[field] = empty;
    else if (value.length > NAME_MAX) {
      errors[field] = `Не довше ніж ${NAME_MAX} символів`;
    }
  };
  name("lastName", "Вкажіть прізвище");
  name("firstName", "Вкажіть ім'я");
  if (values.middleName.trim().length > NAME_MAX) {
    errors.middleName = `Не довше ніж ${NAME_MAX} символів`;
  }

  if (!values.phone.trim()) {
    errors.phone = "Вкажіть номер телефону";
  } else if (!normalizePhone(values.phone)) {
    errors.phone = "Перевірте номер, наприклад +380 50 123 45 67";
  }

  const email = values.email.trim();
  if (!email && values.contactChannel === "EMAIL") {
    errors.email = "Вкажіть email, якщо хочете отримати відповідь поштою";
  } else if (
    email &&
    (email.length > EMAIL_MAX || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
  ) {
    errors.email = "Перевірте адресу, наприклад name@example.com";
  }

  if (values.comment.trim().length > COMMENT_MAX) {
    errors.comment = `Не довше ніж ${COMMENT_MAX} символів`;
  }
  if (!values.consent) {
    errors.consent = "Без згоди ми не можемо прийняти заявку";
  }
  return errors;
}

const API_FIELD_MESSAGES: Record<ContactField, string> = {
  firstName: "Перевірте ім'я",
  lastName: "Перевірте прізвище",
  middleName: "Перевірте по батькові",
  phone: "Перевірте номер телефону",
  email: "Перевірте адресу email",
  comment: "Скоротіть коментар",
  consent: "Без згоди ми не можемо прийняти заявку",
};

/**
 * Перетворює повідомлення валідації API ("phone must be ...") на помилки
 * полів. Повідомлення API починається з назви властивості.
 */
export function fieldErrorsFromApi(
  detail: string | string[] | undefined,
): FieldErrors {
  const errors: FieldErrors = {};
  for (const message of [detail ?? []].flat()) {
    const field = message.split(" ")[0] as ContactField;
    if (field in API_FIELD_MESSAGES) errors[field] = API_FIELD_MESSAGES[field];
  }
  return errors;
}
