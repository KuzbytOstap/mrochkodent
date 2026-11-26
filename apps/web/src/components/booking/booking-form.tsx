"use client";

import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
} from "react";
import { submitBooking } from "@/app/booking/actions";
import {
  CONTACT_CHANNEL_LABELS,
  type Appointment,
  type BookingResult,
  type ContactField,
  type Doctor,
  type Service,
} from "@/lib/booking-types";
import {
  normalizePhone,
  validateContacts,
  type ContactValues,
  type FieldErrors,
} from "@/lib/booking-validation";
import {
  formatDateTime,
  formatDuration,
  formatLongDate,
  formatShortDate,
  formatTime,
} from "@/lib/kyiv-time";
import { BookingSlip } from "./booking-slip";
import { CheckMark, Choice, Step } from "./choice";
import { ContactFields } from "./contact-fields";
import { SlotPicker } from "./slot-picker";
import { resolveSelection, useAvailability } from "./use-availability";

const ANY_DOCTOR = "any";

const EMPTY_CONTACTS: ContactValues = {
  firstName: "",
  lastName: "",
  middleName: "",
  phone: "",
  email: "",
  contactChannel: "PHONE_CALL",
  comment: "",
  consent: false,
};

// Порядок полів на екрані: фокус іде на перше з помилкою.
const FIELD_ORDER: ContactField[] = [
  "lastName",
  "firstName",
  "middleName",
  "phone",
  "email",
  "comment",
  "consent",
];

type Notice =
  | Exclude<BookingResult, { ok: true }>["kind"]
  | "noSlot"
  | "checkFields";

/** Повідомлення, що стосуються вибору часу, а не контактів. */
type SlotNotice = "conflict" | "noSlot" | "stale";

function isSlotNotice(notice: Notice | null): notice is SlotNotice {
  return notice === "conflict" || notice === "noSlot" || notice === "stale";
}

const NOTICES: Record<Notice, string> = {
  conflict:
    "Цей час щойно зайняли. Оберіть інший, ваші контакти збережено.",
  noSlot: "Оберіть послугу, день і час прийому.",
  checkFields: "Перевірте позначені поля.",
  invalid: "Перевірте позначені поля.",
  stale:
    "Послуга або лікар більше не доступні для запису. Оберіть інший варіант.",
  phoneLimit:
    "Із цього номера вже є кілька заявок, які очікують підтвердження. Дочекайтеся відповіді адміністратора.",
  rateLimit: "Забагато спроб поспіль. Зачекайте хвилину і надішліть ще раз.",
  unavailable:
    "Не вдалося надіслати заявку. Перевірте з'єднання і спробуйте ще раз.",
};

function doctorName(doctor: {
  firstName: string;
  lastName: string;
  middleName?: string | null;
}): string {
  return [doctor.lastName, doctor.firstName, doctor.middleName]
    .filter(Boolean)
    .join(" ");
}

export function BookingForm({
  services,
  doctors,
  today,
}: {
  services: Service[];
  doctors: Doctor[];
  /** Сьогоднішня київська дата з сервера, щоб розмітка збігалася при гідрації. */
  today: string;
}) {
  const router = useRouter();
  const [serviceId, setServiceId] = useState<string | null>(null);
  const [doctorChoice, setDoctorChoice] = useState(ANY_DOCTOR);
  const [windowStart, setWindowStart] = useState(today);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [pickedSlot, setPickedSlot] = useState<string | null>(null);
  const [contacts, setContacts] = useState(EMPTY_CONTACTS);
  const [validating, setValidating] = useState(false);
  const [apiErrors, setApiErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [appointment, setAppointment] = useState<Appointment | null>(null);
  const [isSubmitting, startSubmit] = useTransition();

  const timeStepRef = useRef<HTMLLegendElement>(null);
  const doneRef = useRef<HTMLHeadingElement>(null);

  // Після router.refresh() послугу чи лікаря могли прибрати: тоді вибір скидається сам.
  const service = services.find((s) => s.id === serviceId) ?? null;
  const serviceDoctors = useMemo(
    () =>
      service ? doctors.filter((d) => d.serviceIds.includes(service.id)) : [],
    [doctors, service],
  );
  const doctor = serviceDoctors.find((d) => d.id === doctorChoice) ?? null;

  const { availability, reload: reloadAvailability } = useAvailability(
    service?.id ?? null,
    doctor?.id ?? null,
    windowStart,
  );
  const { date, slot } = resolveSelection(availability, pickedDate, pickedSlot);

  const errors: FieldErrors = {
    ...apiErrors,
    ...(validating ? validateContacts(contacts) : {}),
  };

  useEffect(() => {
    if (!appointment) return;
    // Форма була довга, а підтвердження коротке: показуємо його з початку.
    doneRef.current?.focus({ preventScroll: true });
    doneRef.current?.closest("section")?.scrollIntoView({ block: "start" });
  }, [appointment]);

  // Прохання перевірити поля зникає, щойно помилок не лишилося.
  const fieldsFixed =
    (notice === "checkFields" || notice === "invalid") &&
    Object.keys(errors).length === 0;
  const bottomNotice =
    notice && !isSlotNotice(notice) && !fieldsFixed ? notice : null;

  function changeContact<K extends keyof ContactValues>(
    field: K,
    value: ContactValues[K],
  ) {
    setContacts((current) => ({ ...current, [field]: value }));
    setApiErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field as ContactField];
      return next;
    });
  }

  /** Повідомлення про час показуємо біля вибору часу і переводимо туди фокус. */
  function showSlotNotice(kind: SlotNotice) {
    setNotice(kind);
    timeStepRef.current?.focus({ preventScroll: true });
    timeStepRef.current?.scrollIntoView({ block: "start" });
  }

  function focusField(fieldErrors: FieldErrors) {
    const first = FIELD_ORDER.find((field) => fieldErrors[field]);
    const element = first && document.getElementById(first);
    if (!element) return;
    // По центру екрана, щоб над клавіатурою було видно і поле, і текст помилки.
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "center" });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    setValidating(true);

    if (!service || !slot) {
      showSlotNotice("noSlot");
      return;
    }
    const fieldErrors = validateContacts(contacts);
    if (Object.keys(fieldErrors).length > 0) {
      setNotice("checkFields");
      focusField(fieldErrors);
      return;
    }

    setNotice(null);
    startSubmit(async () => {
      const result = await submitBooking({
        serviceId: service.id,
        doctorId: doctor?.id,
        startsAt: slot,
        firstName: contacts.firstName.trim(),
        lastName: contacts.lastName.trim(),
        middleName: contacts.middleName.trim() || undefined,
        phone: normalizePhone(contacts.phone) ?? contacts.phone,
        email: contacts.email.trim() || undefined,
        contactChannel: contacts.contactChannel,
        comment: contacts.comment.trim() || undefined,
        consent: true,
      }).catch((): BookingResult => ({ ok: false, kind: "unavailable" }));

      if (result.ok) {
        setAppointment(result.appointment);
        return;
      }
      if (result.kind === "conflict") {
        // Контакти лишаються, а час треба обрати заново з оновленого списку.
        setPickedSlot(null);
        reloadAvailability();
        showSlotNotice("conflict");
      } else if (result.kind === "stale") {
        setPickedSlot(null);
        router.refresh();
        showSlotNotice("stale");
      } else {
        setNotice(result.kind);
        if (result.kind === "invalid" && result.fieldErrors) {
          setApiErrors(result.fieldErrors);
          focusField(result.fieldErrors);
        }
      }
    });
  }

  if (appointment) {
    return (
      <section aria-labelledby="booking-done" className="max-w-xl scroll-mt-4">
        <div className="rounded-2xl border-2 border-amber bg-amber-soft px-4 py-4 sm:px-5">
          <p className="flex items-center gap-2 font-display text-sm font-medium text-amber">
            <svg aria-hidden viewBox="0 0 20 20" className="size-5 shrink-0">
              <circle
                cx="10"
                cy="10"
                r="7.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              />
              <path
                d="M10 5.8V10l2.8 1.8"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
            Очікує підтвердження
          </p>
          <h2
            id="booking-done"
            ref={doneRef}
            tabIndex={-1}
            className="mt-2 text-2xl leading-tight font-semibold outline-none"
          >
            Заявку надіслано
          </h2>
          <p className="mt-2">
            Це ще не підтверджений запис. Адміністратор перевірить заявку і
            повідомить вас обраним способом:{" "}
            <span className="font-semibold">
              {CONTACT_CHANNEL_LABELS[contacts.contactChannel]}
            </span>
            .
          </p>
        </div>

        <div className="mt-6">
          <BookingSlip
            title="Ваша заявка"
            stamp="Очікує підтвердження"
            rows={[
              { label: "Послуга", value: appointment.service.name },
              { label: "Лікар", value: doctorName(appointment.doctor) },
              {
                label: "Коли",
                value: (
                  <>
                    {formatLongDate(appointment.startsAt)},{" "}
                    <span className="whitespace-nowrap">
                      {formatTime(appointment.startsAt)}–
                      {formatTime(appointment.endsAt)}
                    </span>
                  </>
                ),
              },
              {
                label: "Контакт",
                value: normalizePhone(contacts.phone) ?? contacts.phone,
              },
            ]}
            footer={
              appointment.expiresAt && (
                <>
                  Час заброньовано за вами до{" "}
                  {formatDateTime(appointment.expiresAt)}. Якщо до того ми не
                  підтвердимо заявку, бронювання скасується автоматично.
                </>
              )
            }
          />
        </div>

        <button
          type="button"
          onClick={() => {
            // Контакти лишаємо: зручно записати ще когось із родини.
            setAppointment(null);
            setPickedSlot(null);
            setNotice(null);
            reloadAvailability();
          }}
          className="mt-6 min-h-12 w-full touch-manipulation rounded-xl border border-spruce px-5 py-3 font-medium text-spruce hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce sm:w-auto"
        >
          Створити ще одну заявку
        </button>
      </section>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="lg:grid lg:grid-cols-[minmax(0,1fr)_20rem] lg:gap-x-14"
    >
      <div className="space-y-8 sm:space-y-10 lg:col-start-1">
        <Step number={1} title="Послуга">
          <div className="grid gap-2">
            {services.map((item) => (
              <Choice
                key={item.id}
                name="service"
                value={item.id}
                checked={service?.id === item.id}
                onSelect={(id) => {
                  setServiceId(id);
                  setDoctorChoice(ANY_DOCTOR);
                  setWindowStart(today);
                  setPickedDate(null);
                  setPickedSlot(null);
                }}
                className="flex items-center gap-3 rounded-xl px-4 py-3.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{item.name}</span>
                  {item.description && (
                    <span className="mt-0.5 block text-sm text-ink-soft">
                      {item.description}
                    </span>
                  )}
                </span>
                <span className="shrink-0 text-sm text-ink-soft tabular-nums">
                  {formatDuration(item.durationMinutes)}
                </span>
                <CheckMark visible={service?.id === item.id} />
              </Choice>
            ))}
          </div>
        </Step>

        <Step
          number={2}
          title="Лікар"
          hint={service ? undefined : "Спершу оберіть послугу."}
        >
          {service && (
            <div className="grid gap-2">
              <DoctorChoice
                value={ANY_DOCTOR}
                checked={!doctor}
                onSelect={setDoctorChoice}
                title="Будь-який вільний лікар"
                subtitle="Підберемо лікаря, вільного в обраний час"
              />
              {serviceDoctors.map((item) => (
                <DoctorChoice
                  key={item.id}
                  value={item.id}
                  checked={doctor?.id === item.id}
                  onSelect={(id) => {
                    setDoctorChoice(id);
                    setPickedSlot(null);
                  }}
                  title={doctorName(item)}
                  subtitle={item.specialty}
                />
              ))}
            </div>
          )}
        </Step>

        <Step
          number={3}
          title="День і час"
          legendRef={timeStepRef}
          hint={service ? undefined : "Вільний час з'явиться після вибору послуги."}
        >
          {isSlotNotice(notice) && (
            <p
              role="alert"
              className={`mb-4 rounded-xl px-4 py-3 font-medium ${
                notice === "conflict"
                  ? "bg-amber-soft text-amber"
                  : "bg-danger-soft text-danger"
              }`}
            >
              {NOTICES[notice]}
            </p>
          )}
          {service && (
            <>
              <SlotPicker
                today={today}
                windowStart={windowStart}
                availability={availability}
                date={date}
                slot={slot}
                onWindowChange={(start) => {
                  setWindowStart(start);
                  setPickedDate(null);
                  setPickedSlot(null);
                }}
                onDateChange={(day) => {
                  setPickedDate(day);
                  setPickedSlot(null);
                }}
                onSlotChange={(startsAt) => {
                  setPickedSlot(startsAt);
                  setNotice((current) =>
                    isSlotNotice(current) ? null : current,
                  );
                }}
                onRetry={reloadAvailability}
              />
            </>
          )}
        </Step>

        <Step number={4} title="Ваші контакти">
          <ContactFields
            values={contacts}
            errors={errors}
            onChange={changeContact}
          />
        </Step>
      </div>

      {/* Повний талон лише на широкому екрані. На телефоні він відсував би
          кнопку на цілий екран, тому там його заміняє короткий підсумок. */}
      <aside className="hidden self-start lg:sticky lg:top-8 lg:col-start-2 lg:row-span-2 lg:row-start-1 lg:block">
        <BookingSlip
          title="Ваш запис"
          rows={[
            { label: "Послуга", value: service?.name ?? null },
            {
              label: "Лікар",
              value: !service
                ? null
                : doctor
                  ? doctorName(doctor)
                  : "Будь-який вільний",
            },
            {
              label: "Коли",
              value: slot
                ? `${formatLongDate(slot)}, ${formatTime(slot)}`
                : null,
            },
          ]}
          footer="Запис стане дійсним після підтвердження адміністратором."
        />
      </aside>

      <div className="mt-8 lg:col-start-1 lg:mt-10">
        <CompactSummary
          service={service}
          doctorLabel={doctor ? doctorName(doctor) : "Будь-який вільний лікар"}
          slot={slot}
        />
        {bottomNotice && (
          <p
            role="alert"
            className="mb-4 rounded-xl bg-danger-soft px-4 py-3 font-medium text-danger"
          >
            {NOTICES[bottomNotice]}
          </p>
        )}
        <button
          type="submit"
          disabled={isSubmitting}
          className="h-14 w-full touch-manipulation rounded-xl bg-spruce px-6 text-lg font-semibold text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce active:bg-spruce-deep disabled:bg-spruce/60 sm:w-auto sm:min-w-64"
        >
          {isSubmitting ? "Надсилаємо…" : "Надіслати заявку"}
        </button>
        <p className="mt-3 text-sm text-ink-soft lg:hidden">
          Запис стане дійсним після підтвердження адміністратором.
        </p>
      </div>
    </form>
  );
}

/** Підсумок вибору у два рядки для вузького екрана, одразу над кнопкою. */
function CompactSummary({
  service,
  doctorLabel,
  slot,
}: {
  service: Service | null;
  doctorLabel: string;
  slot: string | null;
}) {
  return (
    <div
      role="group"
      aria-label="Ваш запис"
      className="mb-3 flex min-h-16 items-center justify-between gap-4 rounded-xl border border-dashed border-line bg-paper px-4 py-2.5 lg:hidden"
    >
      {service ? (
        <>
          <p className="min-w-0">
            <span className="line-clamp-2 font-medium">{service.name}</span>
            <span className="block truncate text-sm text-ink-soft">
              {doctorLabel}
            </span>
          </p>
          {slot ? (
            <p className="shrink-0 text-right">
              <span className="block text-sm text-ink-soft">
                {formatShortDate(slot)}
              </span>
              <span className="block font-semibold tabular-nums">
                {formatTime(slot)}
              </span>
            </p>
          ) : (
            <p className="shrink-0 text-sm text-ink-soft">час не обрано</p>
          )}
        </>
      ) : (
        <p className="text-ink-soft">Послугу, день і час ще не обрано</p>
      )}
    </div>
  );
}

function DoctorChoice({
  value,
  checked,
  onSelect,
  title,
  subtitle,
}: {
  value: string;
  checked: boolean;
  onSelect: (value: string) => void;
  title: string;
  subtitle: string | null;
}) {
  return (
    <Choice
      name="doctor"
      value={value}
      checked={checked}
      onSelect={onSelect}
      className="flex items-center gap-3 rounded-xl px-4 py-3.5"
    >
      <span className="min-w-0 flex-1">
        <span className="block font-medium">{title}</span>
        {subtitle && (
          <span className="mt-0.5 block text-sm text-ink-soft">{subtitle}</span>
        )}
      </span>
      <CheckMark visible={checked} />
    </Choice>
  );
}
