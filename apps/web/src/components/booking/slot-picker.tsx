import { useEffect, useRef } from "react";
import type { Slot } from "@/lib/booking-types";
import { addDays, dayParts, formatTime } from "@/lib/kyiv-time";
import { Choice } from "./choice";

export const WINDOW_DAYS = 14;
// Скільки двотижневих вікон можна гортати. Горизонт запису обмежує сам API,
// далі за нього слотів просто не буде.
const MAX_WINDOWS = 5;

export type Availability =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; slotsByDate: Map<string, Slot[]> };

export function SlotPicker({
  today,
  windowStart,
  availability,
  date,
  slot,
  onWindowChange,
  onDateChange,
  onSlotChange,
  onRetry,
}: {
  today: string;
  windowStart: string;
  availability: Availability;
  /** Обраний день, YYYY-MM-DD за Києвом. */
  date: string | null;
  /** Початок обраного слота, ISO. */
  slot: string | null;
  onWindowChange: (start: string) => void;
  onDateChange: (date: string) => void;
  onSlotChange: (startsAt: string) => void;
  onRetry: () => void;
}) {
  const days = Array.from({ length: WINDOW_DAYS }, (_, i) =>
    addDays(windowStart, i),
  );
  const ready = availability.status === "ready";
  const slotsByDate = ready ? availability.slotsByDate : null;
  const times = (date && slotsByDate?.get(date)) || [];
  const lastWindowStart = addDays(today, WINDOW_DAYS * (MAX_WINDOWS - 1));

  // На телефоні дні йдуть стрічкою. Обраний день (зокрема перший вільний,
  // підставлений автоматично) має бути видно без гортання.
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const strip = stripRef.current;
    const chip = strip
      ?.querySelector("input:checked")
      ?.closest<HTMLElement>("label");
    if (!strip || !chip) return;
    const edge = 16;
    const left = chip.offsetLeft - edge;
    const right = chip.offsetLeft + chip.offsetWidth + edge;
    if (left < strip.scrollLeft) {
      strip.scrollTo({ left });
    } else if (right > strip.scrollLeft + strip.clientWidth) {
      strip.scrollTo({ left: right - strip.clientWidth });
    }
  }, [date]);

  return (
    <div>
      {/* Ширина дня 20.5%: наступний день завжди видно наполовину, і це
          підказує, що стрічку можна гортати. */}
      <div
        ref={stripRef}
        role="radiogroup"
        aria-label="День"
        className="relative -mx-4 grid snap-x scroll-px-4 auto-cols-[20.5%] grid-flow-col gap-2 overflow-x-auto overscroll-x-contain px-4 pt-1 pb-3 [scrollbar-width:none] sm:mx-0 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-7 sm:overflow-visible sm:px-0 [&::-webkit-scrollbar]:hidden"
      >
        {days.map((day) => {
          const { weekday, day: dayNumber, month } = dayParts(day);
          return (
            <Choice
              key={day}
              name="date"
              value={day}
              checked={date === day}
              disabled={!slotsByDate?.has(day)}
              onSelect={onDateChange}
              className="flex h-[4.75rem] snap-start flex-col items-center justify-center rounded-xl"
            >
              <span className="text-sm text-ink-soft">{weekday}</span>
              <span className="text-xl leading-tight font-semibold tabular-nums">
                {dayNumber}
              </span>
              <span className="text-xs text-ink-soft">{month}</span>
            </Choice>
          );
        })}
      </div>

      <div className="flex justify-between gap-3">
        <WindowButton
          disabled={windowStart <= today}
          onClick={() => onWindowChange(addDays(windowStart, -WINDOW_DAYS))}
        >
          Попередні 2 тижні
        </WindowButton>
        <WindowButton
          disabled={windowStart >= lastWindowStart}
          onClick={() => onWindowChange(addDays(windowStart, WINDOW_DAYS))}
        >
          Наступні 2 тижні
        </WindowButton>
      </div>

      <div className="mt-3 min-h-28" aria-live="polite">
        {availability.status === "loading" && (
          <div
            role="status"
            aria-label="Завантажуємо вільний час"
            className="grid grid-cols-3 gap-2 motion-safe:animate-pulse sm:grid-cols-5"
          >
            {Array.from({ length: 6 }, (_, i) => (
              <div key={i} className="h-12 rounded-lg bg-line/50" />
            ))}
          </div>
        )}

        {availability.status === "error" && (
          <p className="text-ink-soft">
            Не вдалося завантажити вільний час.{" "}
            <button
              type="button"
              onClick={onRetry}
              className="-my-3 touch-manipulation py-3 font-medium text-spruce underline underline-offset-4"
            >
              Спробувати ще раз
            </button>
          </p>
        )}

        {ready && slotsByDate?.size === 0 && (
          <p className="text-ink-soft">
            На ці два тижні вільного часу немає. Перегляньте наступні або
            оберіть іншого лікаря.
          </p>
        )}

        {ready && times.length > 0 && (
          <>
            <div
              role="radiogroup"
              aria-label="Час"
              className="grid grid-cols-3 gap-2 sm:grid-cols-5"
            >
              {times.map(({ startsAt }) => (
                <Choice
                  key={startsAt}
                  name="slot"
                  value={startsAt}
                  checked={slot === startsAt}
                  onSelect={onSlotChange}
                  className="flex h-12 items-center justify-center rounded-lg text-base font-medium tabular-nums"
                >
                  {formatTime(startsAt)}
                </Choice>
              ))}
            </div>
            <p className="mt-3 text-sm text-ink-soft">Час київський.</p>
          </>
        )}
      </div>
    </div>
  );
}

function WindowButton({
  disabled,
  onClick,
  children,
}: {
  disabled: boolean;
  onClick: () => void;
  children: string;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="-mx-2 min-h-12 touch-manipulation rounded-lg px-2 text-[0.9375rem] font-medium text-spruce underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-spruce disabled:text-ink-soft/50 disabled:no-underline"
    >
      {children}
    </button>
  );
}
