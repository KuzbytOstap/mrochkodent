import type { ReactNode } from "react";
import {
  APPOINTMENT_STATUS_LABELS,
  type AdminAppointment,
  type AppointmentStatus,
} from "@/lib/admin-types";
import { CONTACT_CHANNEL_LABELS } from "@/lib/booking-types";
import { formatPhone } from "@/lib/booking-validation";
import {
  formatDateTime,
  formatShortDate,
  formatShortDateTimeRange,
  formatTimeRange,
} from "@/lib/kyiv-time";
import { CancelControls } from "./cancel-controls";
import { DecisionControls } from "./decision-controls";

const BADGE =
  "rounded-md border px-2 py-1 text-sm leading-tight font-medium whitespace-nowrap";

// Статус завжди названий словами, колір лише допомагає знайти його очима.
const STATUS_STYLES: Record<AppointmentStatus, string> = {
  PENDING: "border-transparent bg-amber-soft text-amber",
  CONFIRMED: "border-transparent bg-mint text-spruce-deep",
  REJECTED: "border-transparent bg-danger-soft text-danger",
  CANCELLED: "border-transparent bg-line/60 text-ink",
  EXPIRED: "border-dashed border-ink-soft/50 text-ink-soft",
};

const REASON_LABELS: Partial<Record<AppointmentStatus, string>> = {
  REJECTED: "Причина відхилення",
  CANCELLED: "Причина скасування",
};

// Висота 44px: за цими посиланнями телефонують і пишуть просто з телефона.
const CONTACT_LINK =
  "inline-flex min-h-11 max-w-full touch-manipulation items-center gap-2 font-medium text-spruce underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce";

function patientName(appointment: AdminAppointment): string {
  return [
    appointment.patientLastName,
    appointment.patientFirstName,
    appointment.patientMiddleName,
  ]
    .filter(Boolean)
    .join(" ");
}

/**
 * Заявка в списку адміністратора. Порядок блоків однаковий на всіх екранах:
 * коли, хто і на що, як зв'язатися, рішення. На телефоні вони йдуть стовпцем,
 * на широкому екрані стають рядком із колонками, вирівняними між заявками.
 *
 * Імена, коментар і причину вводять люди: показуємо їх лише як текст, а довгі
 * слова переносимо, щоб вони не розпирали картку.
 */
export function AppointmentCard({
  appointment,
}: {
  appointment: AdminAppointment;
}) {
  const titleId = `appointment-${appointment.id}-title`;
  const whenId = `appointment-${appointment.id}-when`;
  const name = patientName(appointment);
  const pending = appointment.status === "PENDING";
  // Скасувати можна лише підтверджений прийом, який ще не почався. Сторінка
  // рендериться на кожен запит, тож «зараз» тут це момент запиту.
  const cancellable =
    appointment.status === "CONFIRMED" &&
    new Date(appointment.startsAt) > new Date();
  const when = formatShortDateTimeRange(
    appointment.startsAt,
    appointment.endsAt,
  );
  const reasonLabel = REASON_LABELS[appointment.status];

  return (
    <article
      aria-labelledby={`${titleId} ${whenId}`}
      className="rounded-2xl border border-line bg-paper p-4 sm:p-5 lg:grid lg:grid-cols-[10.5rem_minmax(0,1fr)_18rem] lg:gap-x-6 xl:grid-cols-[10.5rem_minmax(0,1fr)_minmax(0,1fr)_18rem]"
    >
      {/* Час прийому веде картку, бо за ним відсортований список. Пунктир
          відділяє його, як корінець талона на сторінці запису. Дата і позначки
          мають обмежену довжину, тож верхній рядок не залежить від імені. */}
      <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-2 border-b border-dashed border-line pb-3 lg:col-start-1 lg:row-span-2 lg:row-start-1 lg:block lg:border-r lg:border-b-0 lg:pr-4 lg:pb-0 xl:row-span-1">
        <p id={whenId}>
          <time dateTime={appointment.startsAt}>
            <span className="block text-sm text-ink-soft">
              {formatShortDate(appointment.startsAt)}
              {/* Кома лише для читання вголос і копіювання: на екрані дату й
                  час розділяє рядок. */}
              <span className="sr-only">, </span>
            </span>
            <span className="block text-lg leading-tight font-semibold whitespace-nowrap min-[400px]:text-xl lg:text-lg">
              {formatTimeRange(appointment.startsAt, appointment.endsAt)}
            </span>
          </time>
        </p>
        <div className="flex flex-col items-end gap-1 lg:mt-2 lg:items-start">
          <p className={`${BADGE} ${STATUS_STYLES[appointment.status]}`}>
            {APPOINTMENT_STATUS_LABELS[appointment.status]}
          </p>
          {appointment.source === "STAFF" && (
            <p className={`${BADGE} border-line text-ink-soft`}>
              Від персоналу
            </p>
          )}
        </div>
      </div>

      <div className="min-w-0 pt-3 lg:col-start-2 lg:row-start-1 lg:pt-0">
        <h2
          id={titleId}
          className="text-lg leading-snug font-semibold wrap-anywhere"
        >
          {name}
        </h2>
        <dl className="mt-1 wrap-anywhere">
          <div>
            <dt className="sr-only">Послуга</dt>
            <dd>{appointment.service.name}</dd>
          </div>
          <div className="flex gap-1.5 text-ink-soft">
            <dt className="shrink-0">Лікар</dt>
            <dd className="min-w-0">
              {appointment.doctor.lastName} {appointment.doctor.firstName}
            </dd>
          </div>
        </dl>
      </div>

      <dl className="mt-1.5 min-w-0 lg:col-start-2 lg:row-start-2 xl:col-start-3 xl:row-start-1 xl:mt-0">
        {/* Текст посилання відцентрований у 44px, тому в окремій колонці
            блок піднято, щоб номер стояв на рівні імені. */}
        <div className="xl:-mt-2.5">
          <dt className="sr-only">Телефон</dt>
          <dd>
            <a
              href={`tel:${appointment.phone.replace(/[^\d+]/g, "")}`}
              className={`${CONTACT_LINK} whitespace-nowrap`}
            >
              <ContactIcon>
                <path d="M6.3 3.2h2.2l1.1 3.3-1.6 1.1a8.2 8.2 0 0 0 4.4 4.4l1.1-1.6 3.3 1.1v2.2a1.6 1.6 0 0 1-1.7 1.6A12.6 12.6 0 0 1 4.7 4.9a1.6 1.6 0 0 1 1.6-1.7z" />
              </ContactIcon>
              {formatPhone(appointment.phone)}
            </a>
          </dd>
        </div>
        {appointment.email && (
          <div>
            <dt className="sr-only">Email</dt>
            <dd>
              {/* У адресі кодуємо все, крім @: інакше знаки на кшталт ? чи &
                  з введеного тексту стали б параметрами листа. */}
              <a
                href={`mailto:${encodeURIComponent(appointment.email).replace(/%40/g, "@")}`}
                className={CONTACT_LINK}
              >
                <ContactIcon>
                  <rect x="2.8" y="4.6" width="14.4" height="10.8" rx="1.8" />
                  <path d="M3.4 6l6.6 5 6.6-5" />
                </ContactIcon>
                <span className="min-w-0 wrap-anywhere">
                  {appointment.email}
                </span>
              </a>
            </dd>
          </div>
        )}
        <div className="flex flex-wrap gap-x-1.5 py-1">
          <dt className="text-ink-soft">Зручний спосіб зв&apos;язку:</dt>
          <dd className="font-medium">
            {CONTACT_CHANNEL_LABELS[appointment.contactChannel]}
          </dd>
        </div>
        {appointment.comment && (
          <div className="mt-1.5">
            <dt className="text-sm text-ink-soft">Коментар</dt>
            <dd className="whitespace-pre-line wrap-anywhere">
              {appointment.comment}
            </dd>
          </div>
        )}
        {reasonLabel && appointment.statusReason && (
          <div className="mt-1.5">
            <dt className="text-sm text-ink-soft">{reasonLabel}</dt>
            <dd className="whitespace-pre-line wrap-anywhere">
              {appointment.statusReason}
            </dd>
          </div>
        )}
      </dl>

      <div className="mt-3 border-t border-line pt-3 lg:col-start-3 lg:row-span-2 lg:row-start-1 lg:mt-0 lg:border-t-0 lg:pt-0 xl:col-start-4 xl:row-span-1">
        <div className="space-y-0.5 text-sm text-ink-soft">
          {pending && appointment.expiresAt && (
            // Після цього моменту заявка протермінується сама, тож це ще й
            // крайній строк для рішення.
            <p className="font-medium text-amber">
              Час заброньовано до{" "}
              <time
                dateTime={appointment.expiresAt}
                className="whitespace-nowrap"
              >
                {formatDateTime(appointment.expiresAt)}
              </time>
            </p>
          )}
          <p>
            Створено{" "}
            <time dateTime={appointment.createdAt} className="whitespace-nowrap">
              {formatDateTime(appointment.createdAt)}
            </time>
          </p>
        </div>
        {pending && (
          <div className="mt-3">
            <DecisionControls
              appointmentId={appointment.id}
              summary={`${name}, ${when}`}
              describedBy={titleId}
            />
          </div>
        )}
        {cancellable && (
          <div className="mt-3">
            <CancelControls
              appointmentId={appointment.id}
              summary={`${name}, ${when}`}
              describedBy={titleId}
            />
          </div>
        )}
      </div>
    </article>
  );
}

function ContactIcon({ children }: { children: ReactNode }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className="size-5 shrink-0"
    >
      {children}
    </svg>
  );
}
