import { Injectable, Logger } from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import { AppointmentsService } from './appointments.service.js';

const SWEEP_INTERVAL_MS = 60_000;

/**
 * Фонове протермінування заявок PENDING. Коректність бронювання від нього не
 * залежить (доступність і створення самі враховують expiresAt), задача лише
 * тримає статуси в БД актуальними. Кілька екземплярів API одне одному не
 * заважають: UPDATE ідемпотентний.
 */
@Injectable()
export class AppointmentExpiryTask {
  private readonly logger = new Logger(AppointmentExpiryTask.name);

  constructor(private readonly appointments: AppointmentsService) {}

  @Interval(SWEEP_INTERVAL_MS)
  async sweep(): Promise<void> {
    try {
      const expired = await this.appointments.expireOverdue();
      if (expired > 0)
        this.logger.log(`Expired ${expired} pending appointment(s)`);
    } catch (error) {
      // БД може бути тимчасово недоступна; наступний запуск спробує знову.
      const message = error instanceof Error ? error.message : String(error);
      this.logger.warn(`Expiry sweep failed: ${message.replace(/\s+/g, ' ')}`);
    }
  }
}
