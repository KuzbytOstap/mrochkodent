import type { Prisma } from '../generated/prisma/client.js';
import type { PrismaService } from '../prisma/prisma.service.js';

/**
 * Виконує зміну в транзакції, взявши блокування на лікаря. Через нього
 * проходить усе, що займає чи закриває час лікаря: створення запису, зміна
 * його статусу, закриття в розкладі. Так перевірка «час вільний» і запис
 * результату не розходяться між двома одночасними запитами.
 *
 * Обмеження appointments_no_overlap саме по собі гарантує відсутність
 * перетинів записів, але одночасні вставки одного лікаря без черги чекають
 * одна на одну і PostgreSQL розриває їх як deadlock. Блокування ставить їх у
 * чергу, і зайвий запит одразу отримує порушення обмеження.
 */
export function withDoctorLock<T>(
  prisma: PrismaService,
  doctorId: string,
  work: (tx: Prisma.TransactionClient) => Promise<T>,
): Promise<T> {
  return prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${doctorId}, 0))`;
    return work(tx);
  });
}
