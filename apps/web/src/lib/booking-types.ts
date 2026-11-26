// Типи контракту публічного API бронювання. Джерело правди: OpenAPI в apps/api
// (/docs-json). Спільного коду між застосунками немає, тому типи описані тут.

export interface Service {
  id: string;
  name: string;
  description: string | null;
  durationMinutes: number;
}

export interface Doctor {
  id: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
  specialty: string | null;
  serviceIds: string[];
}

export interface Slot {
  /** ISO 8601, UTC. */
  startsAt: string;
  endsAt: string;
  doctorIds: string[];
}

export const CONTACT_CHANNELS = [
  "PHONE_CALL",
  "SMS",
  "VIBER",
  "TELEGRAM",
  "WHATSAPP",
  "EMAIL",
] as const;

export type ContactChannel = (typeof CONTACT_CHANNELS)[number];

export const CONTACT_CHANNEL_LABELS: Record<ContactChannel, string> = {
  PHONE_CALL: "Дзвінок",
  SMS: "SMS",
  VIBER: "Viber",
  TELEGRAM: "Telegram",
  WHATSAPP: "WhatsApp",
  EMAIL: "Email",
};

/** Тіло POST /appointments. */
export interface BookingRequest {
  serviceId: string;
  /** Без лікаря система сама призначає вільного. */
  doctorId?: string;
  startsAt: string;
  firstName: string;
  lastName: string;
  middleName?: string;
  phone: string;
  email?: string;
  contactChannel: ContactChannel;
  comment?: string;
  consent: true;
}

/** Відповідь POST /appointments. */
export interface Appointment {
  id: string;
  status: "PENDING" | "CONFIRMED" | "REJECTED" | "CANCELLED" | "EXPIRED";
  startsAt: string;
  endsAt: string;
  expiresAt: string | null;
  doctor: { id: string; firstName: string; lastName: string };
  service: { id: string; name: string };
}

export type ContactField =
  | "firstName"
  | "lastName"
  | "middleName"
  | "phone"
  | "email"
  | "comment"
  | "consent";

export type BookingResult =
  | { ok: true; appointment: Appointment }
  | {
      ok: false;
      /**
       * conflict: слот щойно зайняли; invalid: API відхилив поля;
       * stale: послуга чи лікар більше не доступні; phoneLimit: забагато
       * активних заявок із номера; rateLimit: забагато запитів;
       * unavailable: API не відповів.
       */
      kind:
        | "conflict"
        | "invalid"
        | "stale"
        | "phoneLimit"
        | "rateLimit"
        | "unavailable";
      fieldErrors?: Partial<Record<ContactField, string>>;
    };
