"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createStaffBooking } from "@/app/admin/actions";
import { CheckMark, Choice, Step } from "@/components/booking/choice";
import { Field, INPUT } from "@/components/booking/contact-fields";
import { SlotPicker } from "@/components/booking/slot-picker";
import {
  resolveSelection,
  useAvailability,
} from "@/components/booking/use-availability";
import type {
  AdminAppointment,
  StaffBookingField,
  StaffBookingResult,
} from "@/lib/admin-types";
import type { Doctor, Service } from "@/lib/booking-types";
import {
  formatPhone,
  normalizePhone,
  validateContacts,
  type FieldErrors,
} from "@/lib/booking-validation";
import {
  formatDuration,
  formatLongDate,
  formatTimeRange,
  kyivDateKey,
} from "@/lib/kyiv-time";
import { calendarHref } from "./calendar-params";

type Patient = Record<StaffBookingField, string>;
type PatientErrors = Partial<Record<StaffBookingField, string>>;

const EMPTY_PATIENT: Patient = { lastName: "", firstName: "", phone: "" };

// Порядок полів на екрані: фокус і клавіша Enter ідуть за ним.
const FIELD_ORDER: StaffBookingField[] = ["lastName", "firstName", "phone"];

type Notice =
  | Exclude<StaffBookingResult, { ok: true }>["kind"]
  | "noSlot"
  | "checkFields";

/** Повідомлення, що стосуються вибору часу, а не пацієнта. */
type SlotNotice = "conflict" | "noSlot" | "stale";

function isSlotNotice(notice: Notice | null): notice is SlotNotice {
  return notice === "conflict" || notice === "noSlot" || notice === "stale";
}

const NOTICES: Record<Notice, string> = {
  conflict:
    "Цей час уже недоступний: його зайняли або закрили в графіку. Оберіть інший, дані пацієнта збережено.",
  noSlot: "Оберіть послугу, лікаря, день і час прийому.",
  stale:
    "Послуга або лікар більше не доступні для запису. Оберіть інший варіант.",
  checkFields: "Перевірте позначені поля.",
  invalid: "Не вдалося створити запис: перевірте дані й час прийому.",
  unauthorized: "Сесія закінчилась. Увійдіть знову.",
  unavailable: "Не вдалося створити запис. Спробуйте ще раз.",
};

/** Скільки повідомлення про закінчену сесію видно до переходу на вхід. */
const SESSION_NOTICE_MS = 1500;

/** Ті самі правила, що й у публічній формі, лише для полів ручного запису. */
function validatePatient(patient: Patient): PatientErrors {
  const errors: FieldErrors = validateContacts({
    ...patient,
    middleName: "",
    email: "",
    contactChannel: "PHONE_CALL",
    comment: "",
    consent: true,
  });
  const { lastName, firstName, phone } = errors;
  return Object.fromEntries(
    Object.entries({ lastName, firstName, phone }).filter(([, v]) => v),
  );
}

function doctorName(doctor: {
  firstName: string;
  lastName: string;
  middleName?: string | null;
}): string {
  return [doctor.lastName, doctor.firstName, doctor.middleName]
    .filter(Boolean)
    .join(" ");
}

/**
 * Ручний запис пацієнта персоналом, наприклад під час дзвінка. Час
 * обирається з тих самих вільних слотів, що й на сайті, а запис одразу
 * підтверджений.
 */
export function StaffBookingForm({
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
  const [doctorId, setDoctorId] = useState<string | null>(null);
  const [windowStart, setWindowStart] = useState(today);
  const [pickedDate, setPickedDate] = useState<string | null>(null);
  const [pickedSlot, setPickedSlot] = useState<string | null>(null);
  const [patient, setPatient] = useState(EMPTY_PATIENT);
  const [validating, setValidating] = useState(false);
  const [apiErrors, setApiErrors] = useState<PatientErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [created, setCreated] = useState<AdminAppointment | null>(null);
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
  // Якщо послугу надає один лікар, обирати нема з чого.
  const doctor =
    serviceDoctors.find((d) => d.id === doctorId) ??
    (serviceDoctors.length === 1 ? serviceDoctors[0] : null);

  const { availability, reload: reloadAvailability } = useAvailability(
    // Слоти потрібні лише для конкретного лікаря: ручний запис завжди на нього.
    service && doctor ? service.id : null,
    doctor?.id ?? null,
    windowStart,
  );
  const { date, slot } = resolveSelection(availability, pickedDate, pickedSlot);

  const errors: PatientErrors = {
    ...apiErrors,
    ...(validating ? validatePatient(patient) : {}),
  };
  const fieldsFixed =
    (notice === "checkFields" || notice === "invalid") &&
    Object.keys(errors).length === 0;
  const bottomNotice =
    notice && !isSlotNotice(notice) && !fieldsFixed ? notice : null;

  // Після переходу на інший екран Next.js не знімає сторінку, а ховає її зі
  // збереженим станом. «Створити запис» має щоразу відкривати порожню форму:
  // інакше працівник побачив би минулий результат або дані попереднього
  // пацієнта і міг би записати не ту людину.
  useLayoutEffect(
    () => () => {
      setServiceId(null);
      setDoctorId(null);
      setWindowStart(today);
      setPickedDate(null);
      setPickedSlot(null);
      setPatient(EMPTY_PATIENT);
      setValidating(false);
      setApiErrors({});
      setNotice(null);
      setCreated(null);
      // Без цього той самий вибір лікаря показав би збережений список часу,
      // поки йде новий запит, разом із щойно зайнятими слотами.
      reloadAvailability();
    },
    [today, reloadAvailability],
  );

  useEffect(() => {
    if (!created) return;
    doneRef.current?.focus({ preventScroll: true });
    doneRef.current?.closest("section")?.scrollIntoView({ block: "start" });
  }, [created]);

  function changePatient(field: StaffBookingField, value: string) {
    setPatient((current) => ({ ...current, [field]: value }));
    setApiErrors((current) => {
      if (!(field in current)) return current;
      const next = { ...current };
      delete next[field];
      return next;
    });
  }

  function resetTime() {
    setWindowStart(today);
    setPickedDate(null);
    setPickedSlot(null);
  }

  /** Повідомлення про час показуємо біля вибору часу і переводимо туди фокус. */
  function showSlotNotice(kind: SlotNotice) {
    setNotice(kind);
    timeStepRef.current?.focus({ preventScroll: true });
    timeStepRef.current?.scrollIntoView({ block: "start" });
  }

  function focusField(fieldErrors: PatientErrors) {
    const first = FIELD_ORDER.find((field) => fieldErrors[field]);
    const element = first && document.getElementById(first);
    if (!element) return;
    element.focus({ preventScroll: true });
    element.scrollIntoView({ block: "center" });
  }

  function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isSubmitting) return;
    setValidating(true);

    if (!service || !doctor || !slot) {
      showSlotNotice("noSlot");
      return;
    }
    const fieldErrors = validatePatient(patient);
    if (Object.keys(fieldErrors).length > 0) {
      setNotice("checkFields");
      focusField(fieldErrors);
      return;
    }

    setNotice(null);
    startSubmit(async () => {
      const result = await createStaffBooking({
        serviceId: service.id,
        doctorId: doctor.id,
        startsAt: slot,
        firstName: patient.firstName.trim(),
        lastName: patient.lastName.trim(),
        phone: normalizePhone(patient.phone) ?? patient.phone,
      }).catch(
        (): StaffBookingResult => ({ ok: false, kind: "unavailable" }),
      );

      if (result.ok) {
        setCreated(result.appointment);
        return;
      }
      switch (result.kind) {
        case "conflict":
          // Дані пацієнта лишаються, а час треба обрати заново з оновленого списку.
          setPickedSlot(null);
          reloadAvailability();
          showSlotNotice("conflict");
          return;
        case "stale":
          setPickedSlot(null);
          router.refresh();
          showSlotNotice("stale");
          return;
        case "unauthorized":
          setNotice("unauthorized");
          // Перехід засобами браузера, а не роутера: сторінка з даними
          // пацієнта не має лишитися прихованою в DOM.
          window.setTimeout(
            () => window.location.replace("/admin/login"),
            SESSION_NOTICE_MS,
          );
          return;
        default:
          setNotice(result.kind);
          if (Object.values(result.fieldErrors ?? {}).some(Boolean)) {
            setApiErrors(result.fieldErrors ?? {});
            focusField(result.fieldErrors ?? {});
          }
      }
    });
  }

  if (created) {
    return (
      <section
        aria-labelledby="staff-booking-done"
        className="max-w-xl scroll-mt-4"
      >
        <div className="rounded-2xl border-2 border-spruce bg-mint px-4 py-4 sm:px-5">          <p className="flex items-center gap-2 font-display text-sm font-medium text-spruce">
            <CheckMark visible />
            Підтверджена
          </p>
          <h2
            id="staff-booking-done"
            ref={doneRef}
            tabIndex={-1}
            className="mt-2 text-2xl leading-tight font-semibold outline-none"
          >
            Запис створено
          </h2>
          <dl className="mt-4 grid gap-x-4 gap-y-2 sm:grid-cols-[auto_1fr]">
            <dt className="text-ink-soft">Пацієнт</dt>
            <dd className="font-medium">
              {created.patientLastName} {created.patientFirstName}
            </dd>
            <dt className="text-ink-soft">Телефон</dt>
            <dd className="font-medium tabular-nums">
              {formatPhone(created.phone)}
            </dd>
            <dt className="text-ink-soft">Послуга</dt>
            <dd className="font-medium">{created.service.name}</dd>
            <dt className="text-ink-soft">Лікар</dt>
            <dd className="font-medium">{doctorName(created.doctor)}</dd>
            <dt className="text-ink-soft">Коли</dt>
            <dd className="font-medium">
              {formatLongDate(created.startsAt)},{" "}
              <span className="whitespace-nowrap">
                {formatTimeRange(created.startsAt, created.endsAt)}
              </span>
            </dd>
          </dl>
        </div>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <Link
            href="/admin?status=confirmed"
            className="inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl bg-spruce px-5 font-semibold text-white hover:bg-spruce-deep focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
          >
            До підтверджених записів
          </Link>
          <Link
            href={calendarHref("day", kyivDateKey(created.startsAt))}
            className="inline-flex min-h-12 touch-manipulation items-center justify-center rounded-xl border border-spruce px-5 font-medium text-spruce hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
          >
            Показати в календарі
          </Link>
          <button
            type="button"
            onClick={() => {
              // Наступний дзвінок це вже інший пацієнт.
              setCreated(null);
              setPatient(EMPTY_PATIENT);
              setValidating(false);
              setNotice(null);
              setPickedSlot(null);
              reloadAvailability();
            }}
            className="min-h-12 touch-manipulation rounded-xl border border-spruce px-5 font-medium text-spruce hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
          >
            Створити ще один запис
          </button>
        </div>
      </section>
    );
  }

  return (
    <form
      noValidate
      onSubmit={handleSubmit}
      className="max-w-2xl space-y-8 sm:space-y-10"
    >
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
                setDoctorId(null);
                resetTime();
              }}
              className="flex items-center gap-3 rounded-xl px-4 py-3.5"
            >
              <span className="min-w-0 flex-1 font-medium">{item.name}</span>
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
            {serviceDoctors.map((item) => (
              <Choice
                key={item.id}
                name="doctor"
                value={item.id}
                checked={doctor?.id === item.id}
                onSelect={(id) => {
                  setDoctorId(id);
                  resetTime();
                }}
                className="flex items-center gap-3 rounded-xl px-4 py-3.5"
              >
                <span className="min-w-0 flex-1">
                  <span className="block font-medium">{doctorName(item)}</span>
                  {item.specialty && (
                    <span className="mt-0.5 block text-sm text-ink-soft">
                      {item.specialty}
                    </span>
                  )}
                </span>
                <CheckMark visible={doctor?.id === item.id} />
              </Choice>
            ))}
          </div>
        )}
      </Step>

      <Step
        number={3}
        title="День і час"
        legendRef={timeStepRef}
        hint={doctor ? undefined : "Вільний час з'явиться після вибору лікаря."}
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
        {doctor && (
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
              setNotice((current) => (isSlotNotice(current) ? null : current));
            }}
            onRetry={reloadAvailability}
          />
        )}
      </Step>

      <Step number={4} title="Пацієнт">
        <PatientFields
          values={patient}
          errors={errors}
          onChange={changePatient}
        />
      </Step>

      <div>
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
          {isSubmitting ? "Створюємо…" : "Створити запис"}
        </button>
        <p className="mt-3 text-sm text-ink-soft">
          Запис одразу отримає статус «Підтверджена».
        </p>
      </div>
    </form>
  );
}

/**
 * Прізвище, ім'я і телефон. Enter на екранній клавіатурі веде до наступного
 * поля, а не відправляє форму: створює запис лише кнопка.
 */
function PatientFields({
  values,
  errors,
  onChange,
}: {
  values: Patient;
  errors: PatientErrors;
  onChange: (field: StaffBookingField, value: string) => void;
}) {
  function handleEnter(
    event: KeyboardEvent<HTMLInputElement>,
    field: StaffBookingField,
  ) {
    if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
    event.preventDefault();
    const next = FIELD_ORDER[FIELD_ORDER.indexOf(field) + 1];
    if (next) document.getElementById(next)?.focus();
    else event.currentTarget.blur();
  }

  const input = (
    field: StaffBookingField,
    props: React.InputHTMLAttributes<HTMLInputElement>,
  ) => (
    <input
      id={field}
      name={field}
      value={values[field]}
      onChange={(event) => onChange(field, event.target.value)}
      onKeyDown={(event) => handleEnter(event, field)}
      enterKeyHint={field === "phone" ? "done" : "next"}
      aria-invalid={errors[field] ? true : undefined}
      aria-describedby={errors[field] ? `${field}-error` : undefined}
      className={INPUT}
      // Дані пацієнта, а не працівника: автозаповнення браузера тут лише заважає.
      autoComplete="off"
      {...props}
    />
  );
  const nameProps = {
    autoCapitalize: "words",
    autoCorrect: "off",
    spellCheck: false,
    maxLength: 100,
    required: true,
  } as const;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="lastName" label="Прізвище" error={errors.lastName}>
        {input("lastName", nameProps)}
      </Field>
      <Field id="firstName" label="Ім'я" error={errors.firstName}>
        {input("firstName", nameProps)}
      </Field>
      <Field id="phone" label="Телефон" error={errors.phone}>
        {input("phone", {
          type: "tel",
          inputMode: "tel",
          required: true,
          maxLength: 32,
          placeholder: "+380 50 123 45 67",
        })}
      </Field>
    </div>
  );
}
