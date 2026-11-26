// Клініка працює за київським часом, тому дати й час показуємо в Europe/Kyiv
// незалежно від часового поясу пристрою відвідувача.

const TIME_ZONE = "Europe/Kyiv";
const DAY_MS = 24 * 60 * 60 * 1000;

const dateKeyFormat = new Intl.DateTimeFormat("en-CA", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});
const timeFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: TIME_ZONE,
  hour: "2-digit",
  minute: "2-digit",
});
const longDateFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: TIME_ZONE,
  weekday: "long",
  day: "numeric",
  month: "long",
});
const shortDateFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: TIME_ZONE,
  weekday: "short",
  day: "numeric",
  month: "short",
});
const dateTimeFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: TIME_ZONE,
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
});
// Календарні дати (YYYY-MM-DD) форматуємо як північ UTC, щоб не зсувалися.
const weekdayFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  weekday: "short",
});
const monthFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  month: "short",
});

/** Київська календарна дата моменту часу, YYYY-MM-DD. */
export function kyivDateKey(instant: Date | string): string {
  return dateKeyFormat.format(new Date(instant));
}

/** "09:30" за київським часом. */
export function formatTime(instant: string): string {
  return timeFormat.format(new Date(instant));
}

/** "вівторок, 1 грудня" за київським часом. */
export function formatLongDate(instant: string): string {
  return longDateFormat.format(new Date(instant));
}

/** "вт, 1 груд." за київським часом. */
export function formatShortDate(instant: string): string {
  return shortDateFormat.format(new Date(instant));
}

/** "1 грудня о 09:30" за київським часом. */
export function formatDateTime(instant: string): string {
  return dateTimeFormat.format(new Date(instant)).replace(",", "");
}

export function addDays(dateKey: string, days: number): string {
  return new Date(Date.parse(`${dateKey}T00:00:00Z`) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Частини календарної дати для стрічки днів: "пн", 16, "лист." */
export function dayParts(dateKey: string): {
  weekday: string;
  day: number;
  month: string;
} {
  const date = new Date(`${dateKey}T00:00:00Z`);
  return {
    weekday: weekdayFormat.format(date),
    day: date.getUTCDate(),
    month: monthFormat.format(date),
  };
}

/** "30 хв", "1 год", "1 год 30 хв". */
export function formatDuration(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (hours === 0) return `${rest} хв`;
  return rest === 0 ? `${hours} год` : `${hours} год ${rest} хв`;
}

/** "09:30 до 10:00" за київським часом. */
export function formatTimeRange(startsAt: string, endsAt: string): string {
  return `${formatTime(startsAt)} до ${formatTime(endsAt)}`;
}

/** "вт, 1 груд., 09:30 до 10:00" за київським часом. */
export function formatShortDateTimeRange(
  startsAt: string,
  endsAt: string,
): string {
  return `${formatShortDate(startsAt)}, ${formatTimeRange(startsAt, endsAt)}`;
}

const offsetPartsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  hourCycle: "h23",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  second: "2-digit",
});

/** Зсув київського часу від UTC у мілісекундах у цей момент. */
function kyivOffsetMs(instant: number): number {
  const parts = Object.fromEntries(
    offsetPartsFormat.formatToParts(instant).map((p) => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
    Number(parts.second),
  );
  return asUtc - (instant - (instant % 1000));
}

/**
 * Момент, коли за Києвом починається ця дата. Зсув беремо саме на той
 * момент: узимку це +02:00, улітку +03:00. Перехід на літній час буває о
 * третій ночі, тож друга перевірка уточнює лише перше наближення.
 */
export function kyivDayStart(dateKey: string): Date {
  const midnightUtc = Date.parse(`${dateKey}T00:00:00Z`);
  const guess = midnightUtc - kyivOffsetMs(midnightUtc);
  return new Date(midnightUtc - kyivOffsetMs(guess));
}

/** Понеділок тижня, до якого належить дата. */
export function weekStartOf(dateKey: string): string {
  const weekday = new Date(`${dateKey}T00:00:00Z`).getUTCDay();
  return addDays(dateKey, -((weekday + 6) % 7));
}

/** true, якщо рядок це справжня календарна дата YYYY-MM-DD. */
export function isDateKey(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && addDays(value, 0) === value;
}

const dayTitleFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const dayMonthFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
});
const dayMonthYearFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  day: "numeric",
  month: "long",
  year: "numeric",
});
const weekdayLongFormat = new Intl.DateTimeFormat("uk-UA", {
  timeZone: "UTC",
  weekday: "long",
  day: "numeric",
  month: "long",
});

// Заголовок починається з великої літери. Через CSS (::first-letter) не
// вийде: псевдоелемент не діє на flex-контейнери, а заголовки дня саме такі.
function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Календарна дата повністю: "Четвер, 26 листопада 2026 р." */
export function formatDayTitle(dateKey: string): string {
  return capitalize(dayTitleFormat.format(new Date(`${dateKey}T00:00:00Z`)));
}

/** Календарна дата з днем тижня, без року: "Четвер, 26 листопада". */
export function formatDayHeading(dateKey: string): string {
  return capitalize(
    weekdayLongFormat.format(new Date(`${dateKey}T00:00:00Z`)),
  );
}

/** Тиждень: "23 до 29 листопада 2026 р." або "30 листопада до 6 грудня 2026 р." */
export function formatWeekTitle(startKey: string): string {
  const start = new Date(`${startKey}T00:00:00Z`);
  const end = new Date(`${addDays(startKey, 6)}T00:00:00Z`);
  const sameYear = start.getUTCFullYear() === end.getUTCFullYear();
  const from =
    sameYear && start.getUTCMonth() === end.getUTCMonth()
      ? String(start.getUTCDate())
      : (sameYear ? dayMonthFormat : dayMonthYearFormat).format(start);
  return `${from} до ${dayMonthYearFormat.format(end)}`;
}
