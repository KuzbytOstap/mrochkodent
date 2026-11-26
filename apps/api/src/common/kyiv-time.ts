// Розклад лікарів задається місцевим часом клініки, а в БД і в API живе UTC.
// Тут зібрані перетворення між ними.

export const CLINIC_TIME_ZONE = 'Europe/Kyiv';

const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

const partsFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: CLINIC_TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: 'numeric',
  day: 'numeric',
  hour: 'numeric',
  minute: 'numeric',
  second: 'numeric',
});

/** Зсув Києва від UTC у мілісекундах для заданого моменту. */
function offsetAt(timestamp: number): number {
  const parts: Record<string, number> = {};
  for (const part of partsFormat.formatToParts(timestamp)) {
    if (part.type !== 'literal') parts[part.type] = Number(part.value);
  }
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
  );
  return asUtc - Math.floor(timestamp / 1000) * 1000;
}

function parseDate(date: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
  if (!match) throw new Error(`Invalid date "${date}", expected YYYY-MM-DD`);
  const [year, month, day] = [
    Number(match[1]),
    Number(match[2]),
    Number(match[3]),
  ];
  const timestamp = Date.UTC(year, month - 1, day);
  // Date.UTC мовчки нормалізує 2026-02-31 у березень, тому перевіряємо назад.
  if (new Date(timestamp).toISOString().slice(0, 10) !== date) {
    throw new Error(`Invalid date "${date}"`);
  }
  return timestamp;
}

/** Чи є рядок справжньою календарною датою у форматі YYYY-MM-DD. */
export function isValidDate(date: string): boolean {
  try {
    parseDate(date);
    return true;
  } catch {
    return false;
  }
}

/** Момент UTC для місцевого київського часу: дата плюс хвилини від півночі. */
export function kyivToUtc(date: string, minutes: number): Date {
  const local = parseDate(date) + minutes * MINUTE_MS;
  // Зсув залежить від самого моменту, тому уточнюємо його другим проходом.
  const guess = local - offsetAt(local);
  return new Date(local - offsetAt(guess));
}

/** Київська календарна дата (YYYY-MM-DD) для моменту часу. */
export function kyivDateOf(instant: Date): string {
  const shifted = new Date(instant.getTime() + offsetAt(instant.getTime()));
  return shifted.toISOString().slice(0, 10);
}

/** День тижня за ISO 8601: 1 = понеділок, 7 = неділя. */
export function isoWeekday(date: string): number {
  const day = new Date(parseDate(date)).getUTCDay();
  return day === 0 ? 7 : day;
}

export function addDays(date: string, days: number): string {
  return new Date(parseDate(date) + days * DAY_MS).toISOString().slice(0, 10);
}

/** Кількість днів від `from` до `to` (0, якщо дати збігаються). */
export function daysBetween(from: string, to: string): number {
  return Math.round((parseDate(to) - parseDate(from)) / DAY_MS);
}

/** Значення колонки DATE (Prisma віддає північ UTC) як YYYY-MM-DD. */
export function dateColumnToString(value: Date): string {
  return value.toISOString().slice(0, 10);
}

export function dateStringToColumn(date: string): Date {
  return new Date(parseDate(date));
}

/** "09:30" -> 570. Приймає також "24:00" як кінець доби. */
export function timeToMinutes(time: string): number {
  const match = /^(\d{2}):(\d{2})$/.exec(time);
  if (!match) throw new Error(`Invalid time "${time}", expected HH:MM`);
  const minutes = Number(match[1]) * 60 + Number(match[2]);
  if (Number(match[2]) > 59 || minutes > 1440) {
    throw new Error(`Invalid time "${time}"`);
  }
  return minutes;
}

export function minutesToTime(minutes: number): string {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}
