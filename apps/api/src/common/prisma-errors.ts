const EXCLUSION_VIOLATION = '23P01';
const FOREIGN_KEY_VIOLATION = 'P2003';
const RECORD_NOT_FOUND = 'P2025';

/**
 * Чи це порушення обмеження appointments_no_overlap. Prisma не має окремого
 * коду для exclusion constraint, тому шукаємо код PostgreSQL у помилці
 * драйвера та в її причинах.
 */
export function isOverlapViolation(error: unknown): boolean {
  for (let current = error, depth = 0; current && depth < 5; depth++) {
    if (typeof current !== 'object') return false;
    const { code, originalCode, message, meta, cause } = current as Record<
      string,
      unknown
    >;
    if (code === EXCLUSION_VIOLATION || originalCode === EXCLUSION_VIOLATION) {
      return true;
    }
    if (
      typeof message === 'string' &&
      (message.includes(EXCLUSION_VIOLATION) ||
        message.includes('appointments_no_overlap'))
    ) {
      return true;
    }
    current =
      cause ??
      (meta as Record<string, unknown> | undefined)?.driverAdapterError;
  }
  return false;
}

function hasPrismaCode(error: unknown, code: string): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === code
  );
}

export const isForeignKeyViolation = (error: unknown): boolean =>
  hasPrismaCode(error, FOREIGN_KEY_VIOLATION);

export const isRecordNotFound = (error: unknown): boolean =>
  hasPrismaCode(error, RECORD_NOT_FOUND);
