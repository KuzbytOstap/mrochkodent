import type { Metadata } from "next";
import Link from "next/link";
import { unstable_rethrow } from "next/navigation";
import { connection } from "next/server";
import { Suspense, type ReactNode } from "react";
import { AdminHeader } from "@/components/admin/admin-header";
import { CalendarEntry } from "@/components/admin/calendar-entry";
import {
  calendarDays,
  calendarHref,
  parseCalendarParams,
  shiftDate,
} from "@/components/admin/calendar-params";
import { LinkPending } from "@/components/admin/link-pending";
import { NoticeBoard } from "@/components/admin/notices";
import { listCalendarAppointments } from "@/lib/admin-api";
import { requireAdminSession } from "@/lib/admin-session";
import {
  CALENDAR_VIEW_LABELS,
  CALENDAR_VIEWS,
  type AdminAppointment,
  type CalendarAppointments,
} from "@/lib/admin-types";
import {
  addDays,
  dayParts,
  formatDayHeading,
  formatDayTitle,
  formatWeekTitle,
  kyivDateKey,
  kyivDayStart,
  weekStartOf,
} from "@/lib/kyiv-time";

export const metadata: Metadata = {
  title: "Календар | MrochkoDent",
  robots: { index: false, follow: false },
};

type SearchParams = PageProps<"/admin/calendar">["searchParams"];

/**
 * Календар записів: підтверджені й ті, що очікують рішення. Режим і дата
 * живуть в адресі, тож посилання на день чи тиждень можна переслати, а
 * кнопка «Назад» у браузері працює як очікується.
 */
export default function CalendarPage({
  searchParams,
}: PageProps<"/admin/calendar">) {
  return (
    <main className="mx-auto w-full max-w-7xl flex-1 px-4 pt-[calc(1.25rem+env(safe-area-inset-top))] pb-[calc(3rem+env(safe-area-inset-bottom))] sm:px-6 sm:pt-10 sm:pb-[calc(4rem+env(safe-area-inset-bottom))]">
      <AdminHeader title="Календар" section="calendar" />

      <div className="mt-5 sm:mt-6">
        <Suspense fallback={<ToolbarSkeleton />}>
          <Toolbar searchParams={searchParams} />
        </Suspense>
      </div>

      <NoticeBoard>
        <div className="mt-4">
          <Suspense fallback={<GridSkeleton />}>
            <CalendarBody searchParams={searchParams} />
          </Suspense>
        </div>
      </NoticeBoard>
    </main>
  );
}

/** Сьогоднішня київська дата і розібрані параметри адреси. */
async function resolve(searchParams: SearchParams) {
  // Сьогодні залежить від моменту запиту, тож тут пререндер зупиняється.
  await connection();
  const today = kyivDateKey(new Date());
  return { today, ...parseCalendarParams(await searchParams, today) };
}

const SEGMENT =
  "relative flex min-h-11 min-w-11 flex-1 touch-manipulation items-center justify-center rounded-lg px-4 font-medium text-ink-soft select-none hover:bg-porcelain hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce aria-[current=page]:bg-mint aria-[current=page]:text-spruce-deep aria-[current=page]:ring-1 aria-[current=page]:ring-spruce";

const NAV_BUTTON =
  "inline-flex min-h-11 min-w-11 touch-manipulation items-center justify-center gap-1.5 rounded-xl border border-line bg-paper px-3 font-medium hover:border-ink-soft focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce";

async function Toolbar({ searchParams }: { searchParams: SearchParams }) {
  const { today, view, date } = await resolve(searchParams);
  const isDay = view === "day";
  const showsToday = isDay
    ? date === today
    : weekStartOf(date) === weekStartOf(today);

  return (
    <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
        <nav aria-label="Режим календаря">
          <ul className="flex gap-1 rounded-xl border border-line bg-paper p-1">
            {CALENDAR_VIEWS.map((item) => (
              <li key={item} className="flex flex-auto">
                <Link
                  href={calendarHref(item, date === today ? undefined : date)}
                  aria-current={item === view ? "page" : undefined}
                  className={SEGMENT}
                >
                  {CALENDAR_VIEW_LABELS[item]}
                  <LinkPending className="absolute top-1.5 right-1.5" />
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <h2 className="text-lg leading-snug font-semibold sm:text-xl">
          {isDay ? formatDayTitle(date) : formatWeekTitle(weekStartOf(date))}
        </h2>
      </div>

      <nav aria-label="Перехід між датами" className="flex items-center gap-2">
        <Link
          href={calendarHref(view, shiftDate(view, date, -1))}
          aria-label={isDay ? "Попередній день" : "Попередній тиждень"}
          className={NAV_BUTTON}
        >
          <Chevron direction="left" />
        </Link>
        <Link
          href={calendarHref(view)}
          aria-current={showsToday ? "date" : undefined}
          className={`${NAV_BUTTON} flex-1 aria-[current=date]:border-spruce aria-[current=date]:text-spruce-deep sm:flex-none`}
        >
          Сьогодні
        </Link>
        <Link
          href={calendarHref(view, shiftDate(view, date, 1))}
          aria-label={isDay ? "Наступний день" : "Наступний тиждень"}
          className={NAV_BUTTON}
        >
          <Chevron direction="right" />
        </Link>
      </nav>
    </div>
  );
}

async function CalendarBody({ searchParams }: { searchParams: SearchParams }) {
  const { today, view, date } = await resolve(searchParams);
  // Без сесії redirect() працює через виняток, тому перевірка поза try.
  await requireAdminSession();

  const days = calendarDays(view, date);
  let data: CalendarAppointments;
  try {
    data = await listCalendarAppointments(
      kyivDayStart(days[0]),
      kyivDayStart(addDays(days[days.length - 1], 1)),
    );
  } catch (error) {
    unstable_rethrow(error);
    console.error("Calendar appointments are unavailable", error);
    return (
      <StatePanel title="Календар тимчасово недоступний">
        <p>Не вдалося завантажити записи. Спробуйте ще раз за хвилину.</p>
        <Link
          href={calendarHref(view, date === today ? undefined : date)}
          className="mt-4 inline-flex min-h-11 touch-manipulation items-center gap-2 rounded-xl border border-spruce px-4 font-medium text-spruce hover:bg-mint focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-spruce"
        >
          Спробувати ще раз
          <LinkPending />
        </Link>
      </StatePanel>
    );
  }

  const byDay = new Map<string, AdminAppointment[]>();
  for (const item of data.items) {
    const key = kyivDateKey(item.startsAt);
    byDay.set(key, [...(byDay.get(key) ?? []), item]);
  }

  return (
    <>
      {data.truncated && (
        <p className="mb-4 max-w-2xl rounded-xl bg-amber-soft px-4 py-3 font-medium text-amber">
          Показано не всі записи: їх більше, ніж вміщує сторінка. Перегляньте
          окремі дні.
        </p>
      )}
      {view === "day" ? (
        <DayList items={byDay.get(date) ?? []} />
      ) : (
        <Week days={days} byDay={byDay} today={today} />
      )}
    </>
  );
}

function DayList({ items }: { items: AdminAppointment[] }) {
  if (items.length === 0) {
    return (
      <StatePanel title="На цей день записів немає">
        Тут з&apos;являться підтверджені записи й заявки, що очікують рішення.
      </StatePanel>
    );
  }
  return (
    <ul className="max-w-4xl space-y-3">
      {items.map((item) => (
        <li key={item.id}>
          <CalendarEntry appointment={item} inWeek={false} />
        </li>
      ))}
    </ul>
  );
}

/**
 * Тиждень. На широкому екрані це сім колонок, на телефоні список по днях:
 * сім вузьких колонок на 360px прочитати неможливо.
 */
function Week({
  days,
  byDay,
  today,
}: {
  days: string[];
  byDay: Map<string, AdminAppointment[]>;
  today: string;
}) {
  return (
    <div className="space-y-4 lg:grid lg:grid-cols-7 lg:gap-2 lg:space-y-0">
      {days.map((day) => {
        const items = byDay.get(day) ?? [];
        const isToday = day === today;
        const { weekday, day: dayNumber } = dayParts(day);
        const headingId = `calendar-day-${day}`;
        return (
          <section
            key={day}
            aria-labelledby={headingId}
            className={`min-w-0 lg:rounded-xl lg:p-1.5 ${isToday ? "lg:bg-mint/50" : ""}`}
          >
            <h2
              id={headingId}
              // На телефоні заголовок дня прилипає до верху, поки гортаються
              // його записи: так видно, до якого дня вони належать.
              className="sticky top-0 z-[1] -mx-4 flex items-center gap-2 border-b border-line bg-porcelain/95 px-4 py-2 backdrop-blur-sm sm:-mx-6 sm:px-6 lg:static lg:mx-0 lg:border-0 lg:bg-transparent lg:px-1.5 lg:py-1 lg:backdrop-blur-none"
            >
              {/* День відкриває окремий режим «День»: зручно, коли тиждень
                  щільний. */}
              <Link
                href={calendarHref("day", day)}
                className="-mx-1 inline-flex min-h-11 touch-manipulation items-center rounded-lg px-1 font-semibold hover:text-spruce hover:underline focus-visible:outline-2 focus-visible:outline-spruce lg:min-h-9"
              >
                <span className="lg:hidden">{formatDayHeading(day)}</span>
                <span className="hidden lg:inline">
                  {weekday}{" "}
                  <span className="text-xl tabular-nums">{dayNumber}</span>
                </span>
              </Link>
              {isToday && (
                <span className="rounded-md bg-spruce px-1.5 py-0.5 text-xs font-semibold text-white">
                  Сьогодні
                </span>
              )}
            </h2>
            {items.length === 0 ? (
              <p className="pt-1.5 text-sm text-ink-soft lg:px-1.5 lg:py-2">
                Записів немає
              </p>
            ) : (
              <ul className="mt-3 space-y-2 lg:mt-1">
                {items.map((item) => (
                  <li key={item.id}>
                    <CalendarEntry appointment={item} inWeek />
                  </li>
                ))}
              </ul>
            )}
          </section>
        );
      })}
    </div>
  );
}

function Chevron({ direction }: { direction: "left" | "right" }) {
  return (
    <svg aria-hidden viewBox="0 0 20 20" className="size-5">
      <path
        d={
          direction === "left"
            ? "M12.5 4.5 7 10l5.5 5.5"
            : "M7.5 4.5 13 10l-5.5 5.5"
        }
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function StatePanel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      role="status"
      className="max-w-xl rounded-2xl border border-line bg-paper p-6"
    >
      <h2 className="text-xl font-semibold">{title}</h2>
      <div className="mt-2 text-ink-soft">{children}</div>
    </div>
  );
}

function ToolbarSkeleton() {
  return (
    <div aria-hidden className="flex flex-wrap items-center gap-4">
      <div className="h-[3.25rem] w-48 rounded-xl border border-line bg-paper" />
      <div className="h-6 w-56 rounded bg-line/60 motion-safe:animate-pulse" />
    </div>
  );
}

function GridSkeleton() {
  return (
    <div
      role="status"
      aria-label="Завантажуємо записи"
      className="max-w-4xl space-y-3 motion-safe:animate-pulse"
    >
      <div className="h-24 rounded-xl bg-line/40" />
      <div className="h-24 rounded-xl bg-line/40" />
      <div className="h-24 rounded-xl bg-line/40" />
    </div>
  );
}

