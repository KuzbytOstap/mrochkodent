import { isoWeekday, kyivDateOf, kyivToUtc } from '../common/kyiv-time.js';
import type { ScheduleExceptionType } from '../generated/prisma/enums.js';

const MINUTE_MS = 60_000;

export interface WorkingWindow {
  startMinute: number;
  endMinute: number;
}

export interface DoctorSchedule {
  workingHours: (WorkingWindow & { weekday: number })[];
  /**
   * Винятки з датою YYYY-MM-DD. WORKING_HOURS задає інші робочі години дня,
   * CLOSED закриває проміжок, а без часу весь день.
   */
  exceptions: {
    date: string;
    type: ScheduleExceptionType;
    startMinute: number | null;
    endMinute: number | null;
  }[];
  /** Проміжки, які вже займають слот (PENDING і CONFIRMED). */
  busy: { startsAt: Date; endsAt: Date }[];
}

export interface SlotOptions {
  durationMinutes: number;
  stepMinutes: number;
  /** Слот має починатися не раніше цього моменту. */
  notBefore: Date;
  /** Слот має починатися не пізніше цього моменту. */
  notAfter: Date;
}

/**
 * Робочі проміжки лікаря на дату: винятки WORKING_HOURS повністю заміняють
 * тижневий розклад, а закриття всього дня лишає день без роботи. Закриті
 * проміжки тут не віднімаються, їх відкидає computeSlots, щоб сітка слотів
 * лишалася тією самою.
 */
export function workingWindows(
  schedule: Pick<DoctorSchedule, 'workingHours' | 'exceptions'>,
  date: string,
): WorkingWindow[] {
  const exceptions = schedule.exceptions.filter((e) => e.date === date);
  if (exceptions.some((e) => e.type === 'CLOSED' && e.startMinute === null)) {
    return [];
  }
  const hours = exceptions.flatMap((e) =>
    e.type === 'WORKING_HOURS' && e.startMinute !== null && e.endMinute !== null
      ? [{ startMinute: e.startMinute, endMinute: e.endMinute }]
      : [],
  );
  if (hours.length > 0) return hours;
  const weekday = isoWeekday(date);
  return schedule.workingHours.filter((w) => w.weekday === weekday);
}

/** Закриті проміжки дня у хвилинах від київської півночі. */
export function closedWindows(
  schedule: Pick<DoctorSchedule, 'exceptions'>,
  date: string,
): WorkingWindow[] {
  return schedule.exceptions.flatMap((e) =>
    e.date === date &&
    e.type === 'CLOSED' &&
    e.startMinute !== null &&
    e.endMinute !== null
      ? [{ startMinute: e.startMinute, endMinute: e.endMinute }]
      : [],
  );
}

/** Початки вільних слотів лікаря на задані київські дати, за зростанням. */
export function computeSlots(
  schedule: DoctorSchedule,
  dates: string[],
  options: SlotOptions,
): Date[] {
  const { durationMinutes, stepMinutes, notBefore, notAfter } = options;
  const busy = schedule.busy.map((b) => ({
    start: b.startsAt.getTime(),
    end: b.endsAt.getTime(),
  }));
  const slots = new Set<number>();

  for (const date of dates) {
    const closed = closedWindows(schedule, date);
    for (const window of workingWindows(schedule, date)) {
      for (
        let minute = window.startMinute;
        minute + durationMinutes <= window.endMinute;
        minute += stepMinutes
      ) {
        const endMinute = minute + durationMinutes;
        if (closed.some((c) => minute < c.endMinute && c.startMinute < endMinute)) {
          continue;
        }
        const start = kyivToUtc(date, minute).getTime();
        const end = start + durationMinutes * MINUTE_MS;
        if (start < notBefore.getTime() || start > notAfter.getTime()) continue;
        if (busy.some((b) => start < b.end && b.start < end)) continue;
        slots.add(start);
      }
    }
  }

  return [...slots].sort((a, b) => a - b).map((ms) => new Date(ms));
}

/**
 * true, якщо прийом [startsAt, endsAt) цілком лежить у робочих годинах свого
 * київського дня (з урахуванням винятків) і не зачіпає закритих проміжків.
 * Сітку слотів не перевіряє: персонал може записати і на нестандартний час.
 * Межі рахуються в UTC через kyivToUtc, тож переходи на літній і зимовий час
 * не зсувають їх.
 */
export function fitsSchedule(
  schedule: Pick<DoctorSchedule, 'workingHours' | 'exceptions'>,
  startsAt: Date,
  endsAt: Date,
): boolean {
  const date = kyivDateOf(startsAt);
  const start = startsAt.getTime();
  const end = endsAt.getTime();
  const at = (minute: number) => kyivToUtc(date, minute).getTime();

  // Суміжні проміжки (09:00-12:00 і 12:00-15:00) для прийому це один проміжок.
  const windows = [...workingWindows(schedule, date)].sort(
    (a, b) => a.startMinute - b.startMinute,
  );
  const merged: WorkingWindow[] = [];
  for (const window of windows) {
    const last = merged.at(-1);
    if (last && window.startMinute <= last.endMinute) {
      last.endMinute = Math.max(last.endMinute, window.endMinute);
    } else {
      merged.push({ ...window });
    }
  }

  const inside = merged.some(
    (w) => at(w.startMinute) <= start && end <= at(w.endMinute),
  );
  return (
    inside &&
    !closedWindows(schedule, date).some(
      (c) => at(c.startMinute) < end && start < at(c.endMinute),
    )
  );
}
