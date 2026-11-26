import type { ReactNode } from "react";

/**
 * Талон запису: показує, що вже обрано, а після відправлення стає
 * підтвердженням. Зубчик між шапкою і рядками нагадує відривний талон.
 */
export function BookingSlip({
  title,
  stamp,
  rows,
  footer,
}: {
  title: string;
  /** Позначка стану заявки, наприклад «Очікує підтвердження». */
  stamp?: string;
  rows: { label: string; value: ReactNode | null }[];
  footer?: ReactNode;
}) {
  return (
    <div className="rounded-2xl bg-paper shadow-[0_1px_0_var(--color-line),0_12px_32px_-16px_rgb(11_93_87/0.35)]">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 px-5 pt-5 pb-4">
        <p className="font-display text-base font-medium">{title}</p>
        {stamp && (
          <p className="-rotate-2 rounded-md border-2 border-amber bg-amber-soft px-2.5 py-1 font-display text-xs font-medium text-amber">
            {stamp}
          </p>
        )}
      </div>

      <div aria-hidden className="relative h-4">
        <span className="absolute top-0 -left-2 size-4 rounded-full bg-porcelain" />
        <span className="absolute top-0 -right-2 size-4 rounded-full bg-porcelain" />
        <span className="absolute inset-x-5 top-1/2 border-t border-dashed border-line" />
      </div>

      <dl className="space-y-3.5 px-5 pt-3 pb-5">
        {rows.map(({ label, value }) => (
          <div key={label}>
            <dt className="text-sm text-ink-soft">{label}</dt>
            <dd className={value ? "font-medium" : "text-ink-soft/70"}>
              {value ?? "ще не обрано"}
            </dd>
          </div>
        ))}
      </dl>

      {footer && (
        <div className="border-t border-line px-5 py-4 text-sm text-ink-soft">
          {footer}
        </div>
      )}
    </div>
  );
}
