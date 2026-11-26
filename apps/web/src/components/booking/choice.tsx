import type { ReactNode } from "react";

/** Крок форми: fieldset із номером, бо кроки справді йдуть один за одним. */
export function Step({
  number,
  title,
  hint,
  children,
  legendRef,
}: {
  number: number;
  title: string;
  hint?: string;
  children: ReactNode;
  legendRef?: React.Ref<HTMLLegendElement>;
}) {
  return (
    <fieldset className="min-w-0 border-t border-line pt-5 sm:pt-6">
      <legend
        ref={legendRef}
        tabIndex={-1}
        className="float-left mb-4 flex w-full scroll-mt-6 items-baseline gap-3 outline-none"
      >
        <span
          aria-hidden
          className="font-display text-sm font-medium text-spruce tabular-nums"
        >
          {number}
        </span>
        <span className="text-xl font-semibold">{title}</span>
      </legend>
      <div className="clear-both">
        {hint && <p className="-mt-2 mb-4 text-ink-soft">{hint}</p>}
        {children}
      </div>
    </fieldset>
  );
}

/**
 * Варіант вибору на основі рідного radio: клавіатура й екранні читачі
 * працюють без додаткового коду, а вигляд задає label.
 */
export function Choice({
  name,
  value,
  checked,
  disabled,
  onSelect,
  className = "",
  children,
}: {
  name: string;
  value: string;
  checked: boolean;
  disabled?: boolean;
  onSelect: (value: string) => void;
  className?: string;
  children: ReactNode;
}) {
  // Стан задаємо класами з пропсів, а не через :has(): старіші вбудовані
  // браузери месенджерів його не знають і не показали б, що обрано.
  const state = disabled
    ? "cursor-not-allowed border-line bg-transparent text-ink-soft/60"
    : checked
      ? "cursor-pointer border-spruce bg-mint ring-1 ring-spruce"
      : "cursor-pointer border-line bg-paper hover:border-spruce active:bg-mint";
  return (
    <label
      className={`relative touch-manipulation border transition-colors select-none [-webkit-tap-highlight-color:transparent] has-focus-visible:outline-2 has-focus-visible:outline-offset-2 has-focus-visible:outline-spruce ${state} ${className}`}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        disabled={disabled}
        onChange={() => onSelect(value)}
        className="sr-only"
      />
      {children}
    </label>
  );
}

export function CheckMark({ visible }: { visible: boolean }) {
  return (
    <svg
      aria-hidden
      viewBox="0 0 20 20"
      className={`size-5 shrink-0 text-spruce ${visible ? "" : "invisible"}`}
    >
      <path
        d="M4.5 10.5l3.5 3.5 7.5-8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
