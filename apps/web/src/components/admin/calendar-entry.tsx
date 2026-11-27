import {
  APPOINTMENT_STATUS_LABELS,
  type AdminAppointment,
} from "@/lib/admin-types";
import { formatShortDateTimeRange, formatTimeRange } from "@/lib/kyiv-time";
import { CancelControls } from "./cancel-controls";
import { DecisionControls } from "./decision-controls";

// Статус розрізняє не лише колір: підтверджений запис має суцільну рамку зі
// смугою зліва, заявка, що чекає рішення, пунктирну рамку. Назва статусу
// завжди написана словами.
const ENTRY_STYLES = {
  CONFIRMED: "border border-line border-l-4 border-l-spruce bg-paper",
  PENDING: "border border-dashed border-amber/70 bg-amber-soft/60",
} as const;

const BADGE_STYLES = {
  CONFIRMED: "bg-mint text-spruce-deep",
  PENDING: "bg-paper text-amber ring-1 ring-amber/40",
} as const;

type CalendarStatus = keyof typeof ENTRY_STYLES;

/**
 * Запис у календарі: час, пацієнт, послуга й лікар. Заявку, що очікує
 * рішення, можна підтвердити чи відхилити тут само, тим самим сценарієм, що
 * й у списку заявок.
 */
export function CalendarEntry({
  appointment,
  inWeek,
}: {
  appointment: AdminAppointment;
  /** У тижні на широкому екрані запис стоїть у вузькій колонці дня. */
  inWeek: boolean;
}) {
  const status = appointment.status as CalendarStatus;
  const titleId = `calendar-${appointment.id}-title`;
  const name = [appointment.patientLastName, appointment.patientFirstName]
    .filter(Boolean)
    .join(" ");
  const doctor = `${appointment.doctor.lastName} ${appointment.doctor.firstName}`;
  // Скасувати можна лише підтверджений прийом, який ще не почався.
  const cancellable =
    status === "CONFIRMED" && new Date(appointment.startsAt) > new Date();
  const when = formatShortDateTimeRange(
    appointment.startsAt,
    appointment.endsAt,
  );

  return (
    <article
      aria-labelledby={titleId}
      data-status={status}
      className={`rounded-xl p-3 sm:p-4 ${ENTRY_STYLES[status]} ${
        inWeek
          ? "lg:p-3"
          : "sm:grid sm:grid-cols-[minmax(0,1fr)_17rem] sm:items-start sm:gap-x-5"
      }`}
    >
      <div className="min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
          <time
            dateTime={appointment.startsAt}
            className="text-lg leading-tight font-semibold whitespace-nowrap tabular-nums lg:text-base"
          >
            {formatTimeRange(appointment.startsAt, appointment.endsAt)}
          </time>
          <span
            className={`rounded-md px-2 py-0.5 text-sm leading-tight font-medium whitespace-nowrap ${BADGE_STYLES[status]}`}
          >
            {APPOINTMENT_STATUS_LABELS[status]}
          </span>
        </div>
        <h3
          id={titleId}
          className="mt-1.5 leading-snug font-semibold wrap-anywhere"
        >
          {name}
        </h3>
        <dl className="mt-0.5 wrap-anywhere">
          <div>
            <dt className="sr-only">Послуга</dt>
            <dd>{appointment.service.name}</dd>
          </div>
          {/* У вузькій колонці тижня ім'я лікаря переноситься з початку
              рядка, а не під слово «Лікар». */}
          <div className="flex flex-wrap gap-x-1.5 text-ink-soft">
            <dt>Лікар</dt>
            <dd className="min-w-0">{doctor}</dd>
          </div>
        </dl>
      </div>

      {cancellable && (
        <div className={inWeek ? "mt-3" : "mt-3 sm:mt-0"}>
          <CancelControls
            appointmentId={appointment.id}
            summary={`${name}, ${when}`}
            describedBy={titleId}
          />
        </div>
      )}

      {status === "PENDING" && (
        <div className={inWeek ? "mt-3" : "mt-3 sm:mt-0"}>
          <DecisionControls
            appointmentId={appointment.id}
            summary={`${name}, ${when}`}
            describedBy={titleId}
            stackOnLarge={inWeek}
          />
        </div>
      )}
    </article>
  );
}
