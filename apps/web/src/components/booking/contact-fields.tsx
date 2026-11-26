import type { KeyboardEvent, ReactNode } from "react";
import {
  CONTACT_CHANNEL_LABELS,
  CONTACT_CHANNELS,
  type ContactChannel,
} from "@/lib/booking-types";
import type { ContactValues, FieldErrors } from "@/lib/booking-validation";
import { Choice } from "./choice";

// 16px у полях: менший шрифт змушує iOS масштабувати сторінку при фокусі.
// scroll-margin лишає місце для підпису над полем і помилки під ним, коли
// браузер прокручує поле у видиму над клавіатурою частину екрана.
export const INPUT =
  "block w-full scroll-mt-20 scroll-mb-28 rounded-lg border border-line bg-paper px-3.5 py-3 text-base placeholder:text-ink-soft/60 focus:border-spruce focus:outline-2 focus:outline-offset-0 focus:outline-spruce aria-invalid:border-danger";

type TextField = "firstName" | "lastName" | "middleName" | "phone" | "email";

// Порядок, у якому клавіша Enter на екранній клавіатурі веде далі по формі.
const ENTER_ORDER: TextField[] = [
  "lastName",
  "firstName",
  "middleName",
  "phone",
  "email",
];

/**
 * Enter у текстовому полі звичайно відправляє форму. На телефоні це клавіша
 * «Далі», тож вона переводить до наступного поля, а з останнього ховає
 * клавіатуру. Заявку надсилає лише кнопка.
 */
function handleEnter(event: KeyboardEvent<HTMLInputElement>, field: TextField) {
  if (event.key !== "Enter" || event.nativeEvent.isComposing) return;
  event.preventDefault();
  const next = ENTER_ORDER[ENTER_ORDER.indexOf(field) + 1];
  if (next) document.getElementById(next)?.focus();
  else event.currentTarget.blur();
}

export function ContactFields({
  values,
  errors,
  onChange,
}: {
  values: ContactValues;
  errors: FieldErrors;
  onChange: <K extends keyof ContactValues>(
    field: K,
    value: ContactValues[K],
  ) => void;
}) {
  const text = (
    field: TextField,
    props: React.InputHTMLAttributes<HTMLInputElement>,
  ) => (
    <input
      id={field}
      name={field}
      value={values[field]}
      onChange={(event) => onChange(field, event.target.value)}
      onKeyDown={(event) => handleEnter(event, field)}
      enterKeyHint={field === "email" ? "done" : "next"}
      aria-invalid={errors[field] ? true : undefined}
      aria-describedby={errors[field] ? `${field}-error` : undefined}
      className={INPUT}
      {...props}
    />
  );

  // Імена: велика літера на початку слова, без автовиправлення прізвищ.
  const nameProps = {
    autoCapitalize: "words",
    autoCorrect: "off",
    spellCheck: false,
    maxLength: 100,
  } as const;

  return (
    <div className="grid gap-5 sm:grid-cols-2">
      <Field id="lastName" label="Прізвище" error={errors.lastName}>
        {text("lastName", {
          ...nameProps,
          autoComplete: "family-name",
          required: true,
        })}
      </Field>
      <Field id="firstName" label="Ім'я" error={errors.firstName}>
        {text("firstName", {
          ...nameProps,
          autoComplete: "given-name",
          required: true,
        })}
      </Field>
      <Field
        id="middleName"
        label="По батькові"
        optional
        error={errors.middleName}
      >
        {text("middleName", {
          ...nameProps,
          autoComplete: "additional-name",
        })}
      </Field>
      <Field id="phone" label="Телефон" error={errors.phone}>
        {text("phone", {
          type: "tel",
          inputMode: "tel",
          autoComplete: "tel",
          required: true,
          maxLength: 32,
          placeholder: "+380 50 123 45 67",
        })}
      </Field>

      <fieldset className="min-w-0 sm:col-span-2">
        <legend className="mb-2 font-medium">Як з вами зв&apos;язатися</legend>
        {/* На вузькому екрані рівна сітка: довільне перенесення лишало б
            один варіант розтягнутим на весь рядок. */}
        <div className="grid grid-cols-2 gap-2 min-[360px]:grid-cols-3 sm:flex sm:flex-wrap">
          {CONTACT_CHANNELS.map((channel) => (
            <Choice
              key={channel}
              name="contactChannel"
              value={channel}
              checked={values.contactChannel === channel}
              onSelect={(value) =>
                onChange("contactChannel", value as ContactChannel)
              }
              className="flex h-12 items-center justify-center rounded-full px-3 font-medium sm:px-4"
            >
              {CONTACT_CHANNEL_LABELS[channel]}
            </Choice>
          ))}
        </div>
      </fieldset>

      <Field
        id="email"
        label="Email"
        optional={values.contactChannel !== "EMAIL"}
        error={errors.email}
        className="sm:col-span-2"
      >
        {text("email", {
          type: "email",
          inputMode: "email",
          autoComplete: "email",
          autoCapitalize: "none",
          autoCorrect: "off",
          spellCheck: false,
          maxLength: 254,
          required: values.contactChannel === "EMAIL",
          placeholder: "name@example.com",
        })}
      </Field>

      <Field
        id="comment"
        label="Коментар"
        optional
        error={errors.comment}
        className="sm:col-span-2"
      >
        <textarea
          id="comment"
          name="comment"
          rows={3}
          maxLength={1000}
          autoCapitalize="sentences"
          value={values.comment}
          onChange={(event) => onChange("comment", event.target.value)}
          aria-invalid={errors.comment ? true : undefined}
          aria-describedby={errors.comment ? "comment-error" : undefined}
          placeholder="Наприклад, що саме турбує"
          className={INPUT}
        />
      </Field>

      <div className="sm:col-span-2">
        {/* Натискається весь рядок, а не лише квадратик. */}
        <label className="-my-1 flex min-h-12 cursor-pointer touch-manipulation items-center gap-3 py-1 [-webkit-tap-highlight-color:transparent]">
          <input
            id="consent"
            type="checkbox"
            name="consent"
            checked={values.consent}
            onChange={(event) => onChange("consent", event.target.checked)}
            aria-invalid={errors.consent ? true : undefined}
            aria-describedby={errors.consent ? "consent-error" : undefined}
            className="size-6 shrink-0 scroll-mt-20 scroll-mb-28 accent-spruce"
          />
          <span>Даю згоду на обробку персональних даних для запису на прийом</span>
        </label>
        <ErrorText id="consent-error" error={errors.consent} />
      </div>
    </div>
  );
}

export function Field({
  id,
  label,
  optional,
  error,
  className,
  children,
}: {
  id: string;
  label: string;
  optional?: boolean;
  error?: string;
  className?: string;
  children: ReactNode;
}) {
  return (
    <div className={className}>
      <label htmlFor={id} className="mb-1.5 block font-medium">
        {label}
        {optional && (
          <span className="font-normal text-ink-soft"> (необов&apos;язково)</span>
        )}
      </label>
      {children}
      <ErrorText id={`${id}-error`} error={error} />
    </div>
  );
}

function ErrorText({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={id} className="mt-1.5 text-sm text-danger">
      {error}
    </p>
  );
}
