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
