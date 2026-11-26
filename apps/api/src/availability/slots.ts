import { isoWeekday, kyivToUtc } from '../common/kyiv-time.js';

const MINUTE_MS = 60_000;

export interface WorkingWindow {
  startMinute: number;
  endMinute: number;
}

export interface DoctorSchedule {
  workingHours: (WorkingWindow & { weekday: number })[];
  /** Винятки з датою YYYY-MM-DD. Порожній час означає вихідний. */
  exceptions: {
    date: string;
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

/** Робочі проміжки лікаря на дату: винятки повністю заміняють тижневий розклад. */
export function workingWindows(
  schedule: Pick<DoctorSchedule, 'workingHours' | 'exceptions'>,
  date: string,
): WorkingWindow[] {
  const exceptions = schedule.exceptions.filter((e) => e.date === date);
  if (exceptions.length > 0) {
    return exceptions.flatMap((e) =>
      e.startMinute === null || e.endMinute === null
        ? []
        : [{ startMinute: e.startMinute, endMinute: e.endMinute }],
    );
  }
  const weekday = isoWeekday(date);
  return schedule.workingHours.filter((w) => w.weekday === weekday);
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
    for (const window of workingWindows(schedule, date)) {
      for (
        let minute = window.startMinute;
        minute + durationMinutes <= window.endMinute;
        minute += stepMinutes
      ) {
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
