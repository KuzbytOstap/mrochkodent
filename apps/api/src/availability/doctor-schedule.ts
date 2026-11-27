import {
  dateColumnToString,
  dateStringToColumn,
} from '../common/kyiv-time.js';
import type { Prisma } from '../generated/prisma/client.js';
import type { DoctorSchedule } from './slots.js';

/** Розклад лікаря без записів: тижневі години й винятки (з id, щоб їх можна було прибрати). */
export interface ScheduleRules {
  workingHours: DoctorSchedule['workingHours'];
  exceptions: (DoctorSchedule['exceptions'][number] & { id?: string })[];
}

/**
 * Розклад лікаря на київські дати: тижневі години й винятки саме цих дат.
 * Викликається в транзакції під блокуванням лікаря, тож бачить той самий
 * стан, у якому буде збережено зміну.
 */
export async function loadSchedule(
  tx: Prisma.TransactionClient,
  doctorId: string,
  dates: string[],
): Promise<ScheduleRules> {
  const workingHours = await tx.workingHours.findMany({
    where: { doctorId },
    select: { weekday: true, startMinute: true, endMinute: true },
  });
  const exceptions =
    dates.length === 0
      ? []
      : await tx.scheduleException.findMany({
          where: { doctorId, date: { in: dates.map(dateStringToColumn) } },
          select: {
            id: true,
            date: true,
            type: true,
            startMinute: true,
            endMinute: true,
          },
        });
  return {
    workingHours,
    exceptions: exceptions.map((e) => ({
      ...e,
      date: dateColumnToString(e.date),
    })),
  };
}
