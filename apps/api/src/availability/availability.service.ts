import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  addDays,
  dateColumnToString,
  dateStringToColumn,
  daysBetween,
  kyivDateOf,
  kyivToUtc,
} from '../common/kyiv-time.js';
import { BookingConfig } from '../config/booking.config.js';
import { AppointmentStatus } from '../generated/prisma/enums.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { computeSlots, DoctorSchedule } from './slots.js';

const MINUTE_MS = 60_000;
const MAX_RANGE_DAYS = 31;

export interface AvailableSlot {
  startsAt: Date;
  endsAt: Date;
  /** Лікарі, вільні в цей час, від найменш завантаженого. */
  doctorIds: string[];
}

interface BookableService {
  id: string;
  durationMinutes: number;
}

@Injectable()
export class AvailabilityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly config: BookingConfig,
  ) {}

  /**
   * Вільні слоти для послуги за київськими датами від `from` до `to` включно.
   * Без `doctorId` об'єднує всіх активних лікарів, які надають послугу.
   */
  async findSlots(
    params: { serviceId: string; doctorId?: string; from: string; to: string },
    now = new Date(),
  ): Promise<AvailableSlot[]> {
    const span = daysBetween(params.from, params.to);
    if (span < 0) throw new BadRequestException('to must not be before from');
    if (span >= MAX_RANGE_DAYS) {
      throw new BadRequestException(
        `Date range must not exceed ${MAX_RANGE_DAYS} days`,
      );
    }

    const service = await this.getBookableService(params.serviceId);
    const doctorIds = await this.getCandidateDoctors(
      service.id,
      params.doctorId,
    );
    const dates = Array.from({ length: span + 1 }, (_, i) =>
      addDays(params.from, i),
    );
    return this.slotsFor(service, doctorIds, dates, now);
  }

  /**
   * Лікарі, для яких `startsAt` є вільним слотом, від найменш завантаженого
   * того дня. Порожній список означає, що час недоступний.
   */
  async findFreeDoctors(
    params: { serviceId: string; doctorId?: string; startsAt: Date },
    now = new Date(),
  ): Promise<{ service: BookableService; doctorIds: string[] }> {
    const service = await this.getBookableService(params.serviceId);
    const candidates = await this.getCandidateDoctors(
      service.id,
      params.doctorId,
    );
    const slots = await this.slotsFor(
      service,
      candidates,
      [kyivDateOf(params.startsAt)],
      now,
    );
    const slot = slots.find(
      (s) => s.startsAt.getTime() === params.startsAt.getTime(),
    );
    return { service, doctorIds: slot?.doctorIds ?? [] };
  }

  private async getBookableService(id: string): Promise<BookableService> {
    const service = await this.prisma.service.findFirst({
      where: { id, isActive: true },
      select: { id: true, durationMinutes: true },
    });
    if (!service) throw new NotFoundException('Service not found');
    return service;
  }

  private async getCandidateDoctors(
    serviceId: string,
    doctorId?: string,
  ): Promise<string[]> {
    const doctors = await this.prisma.doctor.findMany({
      where: {
        isActive: true,
        services: { some: { serviceId } },
        ...(doctorId && { id: doctorId }),
      },
      select: { id: true },
    });
    if (doctorId && doctors.length === 0) {
      throw new NotFoundException(
        'Doctor not found or does not provide this service',
      );
    }
    return doctors.map((d) => d.id);
  }

  private async slotsFor(
    service: BookableService,
    doctorIds: string[],
    dates: string[],
    now: Date,
  ): Promise<AvailableSlot[]> {
    if (doctorIds.length === 0 || dates.length === 0) return [];

    const firstDate = dates[0];
    const lastDate = dates[dates.length - 1];
    const rangeStart = kyivToUtc(firstDate, 0);
    const rangeEnd = kyivToUtc(addDays(lastDate, 1), 0);

    const [workingHours, exceptions, appointments] = await Promise.all([
      this.prisma.workingHours.findMany({
        where: { doctorId: { in: doctorIds } },
      }),
      this.prisma.scheduleException.findMany({
        where: {
          doctorId: { in: doctorIds },
          date: {
            gte: dateStringToColumn(firstDate),
            lte: dateStringToColumn(lastDate),
          },
        },
      }),
      // Слот займають CONFIRMED і ще не протерміновані PENDING. Умова на
      // expiresAt потрібна, бо фонова задача могла ще не встигнути спрацювати.
      this.prisma.appointment.findMany({
        where: {
          doctorId: { in: doctorIds },
          startsAt: { lt: rangeEnd },
          endsAt: { gt: rangeStart },
          OR: [
            { status: AppointmentStatus.CONFIRMED },
            { status: AppointmentStatus.PENDING, expiresAt: { gt: now } },
          ],
        },
        select: { doctorId: true, startsAt: true, endsAt: true },
      }),
    ]);

    const options = {
      durationMinutes: service.durationMinutes,
      stepMinutes: this.config.slotStepMinutes,
      notBefore: new Date(
        now.getTime() + this.config.minLeadMinutes * MINUTE_MS,
      ),
      notAfter: new Date(
        now.getTime() + this.config.maxDaysAhead * 24 * 60 * MINUTE_MS,
      ),
    };

    const byStart = new Map<number, { doctorId: string; load: number }[]>();
    for (const doctorId of doctorIds) {
      const schedule: DoctorSchedule = {
        workingHours: workingHours.filter((w) => w.doctorId === doctorId),
        exceptions: exceptions
          .filter((e) => e.doctorId === doctorId)
          .map((e) => ({ ...e, date: dateColumnToString(e.date) })),
        busy: appointments.filter((a) => a.doctorId === doctorId),
      };
      for (const start of computeSlots(schedule, dates, options)) {
        const free = byStart.get(start.getTime()) ?? [];
        free.push({ doctorId, load: schedule.busy.length });
        byStart.set(start.getTime(), free);
      }
    }

    return [...byStart.entries()]
      .sort(([a], [b]) => a - b)
      .map(([start, free]) => ({
        startsAt: new Date(start),
        endsAt: new Date(start + service.durationMinutes * MINUTE_MS),
        doctorIds: free
          .sort(
            (a, b) => a.load - b.load || a.doctorId.localeCompare(b.doctorId),
          )
          .map((f) => f.doctorId),
      }));
  }
}
