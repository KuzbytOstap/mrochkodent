import { Transform } from 'class-transformer';
import { registerDecorator, ValidationOptions } from 'class-validator';
import { isValidDate, timeToMinutes } from './kyiv-time.js';

function stringRule(
  name: string,
  check: (value: string) => boolean,
  defaultMessage: string,
) {
  return (options?: ValidationOptions): PropertyDecorator =>
    (target, propertyName) => {
      registerDecorator({
        name,
        target: target.constructor,
        propertyName: String(propertyName),
        options,
        validator: {
          validate: (value: unknown) =>
            typeof value === 'string' && check(value),
          defaultMessage: (args) => `${args?.property} ${defaultMessage}`,
        },
      });
    };
}

/** Календарна дата YYYY-MM-DD (київська, без часу). */
export const IsCalendarDate = stringRule(
  'isCalendarDate',
  isValidDate,
  'must be a valid date in YYYY-MM-DD format',
);

/** Час доби HH:MM, де 24:00 позначає кінець дня. */
export const IsTimeOfDay = stringRule(
  'isTimeOfDay',
  (value) => {
    try {
      timeToMinutes(value);
      return true;
    } catch {
      return false;
    }
  },
  'must be a time in HH:MM format',
);

/** Момент часу ISO 8601 з обов'язковим часовим поясом (Z або зсув). */
export const IsInstant = stringRule(
  'isInstant',
  (value) =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?(Z|[+-]\d{2}:\d{2})$/.test(
      value,
    ) && !Number.isNaN(Date.parse(value)),
  'must be an ISO 8601 date-time with a time zone, e.g. 2026-12-01T09:00:00Z',
);

/** Обрізає пробіли по краях; порожній рядок лишається порожнім і не пройде IsNotEmpty. */
export const Trim = (): PropertyDecorator =>
  Transform(({ value }: { value: unknown }) =>
    typeof value === 'string' ? value.trim() : value,
  );
