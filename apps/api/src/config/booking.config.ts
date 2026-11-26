import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

/** Налаштування бронювання. Значення беруться з оточення, див. .env.example. */
@Injectable()
export class BookingConfig {
  /** Скільки годин заявка PENDING тримає слот до автоматичного протермінування. */
  readonly pendingTtlHours: number;
  /** Крок сітки слотів у хвилинах. */
  readonly slotStepMinutes: number;
  /** Найближчий слот, доступний пацієнту, починається не раніше ніж через стільки хвилин. */
  readonly minLeadMinutes: number;
  /** На скільки днів наперед пацієнт може записатися. */
  readonly maxDaysAhead: number;
  /** Скільки активних заявок PENDING може мати один номер телефону. */
  readonly maxPendingPerPhone: number;

  constructor(config: ConfigService) {
    const read = (name: string, fallback: number, min: number): number => {
      const raw = config.get<string>(name);
      if (raw === undefined || raw === '') return fallback;
      const value = Number(raw);
      if (!Number.isFinite(value) || value < min) {
        throw new Error(`${name} must be a number >= ${min}, got "${raw}"`);
      }
      return value;
    };

    this.pendingTtlHours = read('BOOKING_PENDING_TTL_HOURS', 72, 0.01);
    this.slotStepMinutes = Math.trunc(read('BOOKING_SLOT_STEP_MINUTES', 30, 5));
    this.minLeadMinutes = read('BOOKING_MIN_LEAD_MINUTES', 60, 0);
    this.maxDaysAhead = Math.trunc(read('BOOKING_MAX_DAYS_AHEAD', 60, 1));
    this.maxPendingPerPhone = Math.trunc(
      read('BOOKING_MAX_PENDING_PER_PHONE', 3, 1),
    );
  }
}
