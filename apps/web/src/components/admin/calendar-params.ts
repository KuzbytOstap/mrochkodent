import { CALENDAR_VIEWS, type CalendarView } from "@/lib/admin-types";
import { addDays, isDateKey, weekStartOf } from "@/lib/kyiv-time";

export const CALENDAR_PATH = "/admin/calendar";

type Param = string | string[] | null | undefined;

/** Перше значення параметра, як URLSearchParams.get у браузері. */
function first(value: Param): string | undefined {
  return (Array.isArray(value) ? value[0] : value) ?? undefined;
}

/**
 * Режим і дата з адреси. Адресу можна набрати руками, тому невідомий режим
 * стає «День», а відсутня чи неіснуюча дата стає сьогоднішньою.
 */
export function parseCalendarParams(
  params: { view?: Param; date?: Param },
  today: string,
): { view: CalendarView; date: string } {
  const view =
    CALENDAR_VIEWS.find((candidate) => candidate === first(params.view)) ??
    "day";
  const date = first(params.date);
  return { view, date: date && isDateKey(date) ? date : today };
}

/** Перші дні проміжку, що показує режим: один день або тиждень з понеділка. */
export function calendarDays(view: CalendarView, date: string): string[] {
  if (view === "day") return [date];
  const start = weekStartOf(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Дата сусіднього дня чи тижня. */
export function shiftDate(
  view: CalendarView,
  date: string,
  direction: 1 | -1,
): string {
  return view === "day"
    ? addDays(date, direction)
    : addDays(weekStartOf(date), 7 * direction);
}

/** Адреса календаря. Без дати це сьогодні: таке посилання не застаріває. */
export function calendarHref(view: CalendarView, date?: string): string {
  const query = new URLSearchParams({ view });
  if (date) query.set("date", date);
  return `${CALENDAR_PATH}?${query}`;
}
