import {
  BadRequestException,
  ConflictException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { AvailabilityService } from '../availability/availability.service.js';
import { withDoctorLock } from '../common/doctor-lock.js';
import { kyivDateOf } from '../common/kyiv-time.js';
import { loadSchedule } from '../availability/doctor-schedule.js';
import { fitsSchedule } from '../availability/slots.js';
import { normalizePhone } from '../common/phone.js';
import {
  isForeignKeyViolation,
  isOverlapViolation,
} from '../common/prisma-errors.js';
import { BookingConfig } from '../config/booking.config.js';
import {
  AppointmentSource,
  AppointmentStatus,
  ContactChannel,
} from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AppointmentDto,
  AppointmentListDto,
  CreateAppointmentDto,
  CreateStaffAppointmentDto,
  ListAppointmentsQuery,
  PublicAppointmentDto,
} from './appointment.dto.js';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

const INCLUDE = {
  doctor: { select: { id: true, firstName: true, lastName: true } },
  service: { select: { id: true, name: true } },
} as const;

interface PatientFields {
  patientFirstName: string;
  patientLastName: string;
  patientMiddleName: string | null;
  phone: string;
  email: string | null;
  contactChannel: ContactChannel;
  comment: string | null;
}

@Injectable()
export class AppointmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly availability: AvailabilityService,
    private readonly config: BookingConfig,
  ) {}

  /**
   * Публічна заявка. Створюється як PENDING і одразу займає слот. Якщо лікар
   * не вказаний, береться найменш завантажений із вільних.
   */
  async createPublic(dto: CreateAppointmentDto): Promise<PublicAppointmentDto> {
    const patient = toPatientFields(dto);
    const startsAt = new Date(dto.startsAt);
    const now = new Date();

    // Протерміновані заявки ще можуть мати статус PENDING і тримати слот через
    // обмеження в БД, тому звільняємо їх до вставки.
    await this.expireOverdue(now);
    await this.assertPendingLimit(patient.phone, now);

    const { service, doctorIds } = await this.availability.findFreeDoctors(
      { serviceId: dto.serviceId, doctorId: dto.doctorId, startsAt },
      now,
    );
    const endsAt = new Date(
      startsAt.getTime() + service.durationMinutes * MINUTE_MS,
    );
    const ttlEnd = new Date(
      now.getTime() + this.config.pendingTtlHours * HOUR_MS,
    );

    for (const doctorId of doctorIds) {
      try {
        const created = await this.withDoctorLock(doctorId, async (tx) => {
          // Графік могли змінити вже після перевірки доступності.
          if (!(await fitsCurrentSchedule(tx, doctorId, startsAt, endsAt))) {
            return null;
          }
          return tx.appointment.create({
            data: {
              ...patient,
              doctorId,
              serviceId: service.id,
              startsAt,
              endsAt,
              status: AppointmentStatus.PENDING,
              source: AppointmentSource.PUBLIC,
              // Заявка не може чекати рішення довше, ніж до початку прийому.
              expiresAt: ttlEnd < startsAt ? ttlEnd : startsAt,
              consentAt: now,
            },
            include: INCLUDE,
          });
        });
        if (created) return toPublicDto(created);
      } catch (error) {
        // Хтось зайняв слот цього лікаря між перевіркою і вставкою.
        if (!isOverlapViolation(error)) throw error;
      }
    }
    throw new ConflictException('This time slot is not available');
  }

  /**
   * Запис, створений персоналом: одразу CONFIRMED. Сітка слотів не
   * перевіряється, але весь прийом має вміщатися в робочі години дня з
   * урахуванням винятків і не зачіпати закриттів. Закритий, неробочий чи
   * зайнятий час дає 409.
   */
  async createByStaff(dto: CreateStaffAppointmentDto): Promise<AppointmentDto> {
    const patient = toPatientFields(dto);
    const startsAt = new Date(dto.startsAt);
    const now = new Date();

    const [service, link] = await Promise.all([
      this.prisma.service.findUnique({
        where: { id: dto.serviceId },
        select: { id: true, durationMinutes: true },
      }),
      this.prisma.doctorService.findUnique({
        where: {
          doctorId_serviceId: {
            doctorId: dto.doctorId,
            serviceId: dto.serviceId,
          },
        },
      }),
    ]);
    if (!service) throw new NotFoundException('Service not found');
    if (!link) {
      throw new NotFoundException(
        'Doctor not found or does not provide this service',
      );
    }

    const endsAt = new Date(
      startsAt.getTime() + service.durationMinutes * MINUTE_MS,
    );

    await this.expireOverdue(now);
    try {
      return await this.withDoctorLock(dto.doctorId, async (tx) => {
        // Під блокуванням: закриття чи зміна годин не проскочать між
        // перевіркою і вставкою.
        if (!(await fitsCurrentSchedule(tx, dto.doctorId, startsAt, endsAt))) {
          throw new ConflictException(
            'This time is outside the working hours of the doctor or closed in the schedule',
          );
        }
        return tx.appointment.create({
          data: {
            ...patient,
            doctorId: dto.doctorId,
            serviceId: service.id,
            startsAt,
            endsAt,
            status: AppointmentStatus.CONFIRMED,
            source: AppointmentSource.STAFF,
            decidedAt: now,
          },
          include: INCLUDE,
        });
      });
    } catch (error) {
      if (isOverlapViolation(error)) {
        throw new ConflictException(
          'The doctor already has an appointment at this time',
        );
      }
      if (isForeignKeyViolation(error)) {
        throw new NotFoundException('Doctor or service not found');
      }
      throw error;
    }
  }

  async list(query: ListAppointmentsQuery): Promise<AppointmentListDto> {
    await this.expireOverdue();
    const where = {
      status: query.status,
      doctorId: query.doctorId,
      startsAt: {
        ...(query.from && { gte: new Date(query.from) }),
        ...(query.to && { lt: new Date(query.to) }),
      },
    };
    const [items, total] = await Promise.all([
      this.prisma.appointment.findMany({
        where,
        orderBy: [{ startsAt: 'asc' }, { id: 'asc' }],
        take: query.limit ?? 50,
        skip: query.offset ?? 0,
        include: INCLUDE,
      }),
      this.prisma.appointment.count({ where }),
    ]);
    return { items, total };
  }

  async get(id: string): Promise<AppointmentDto> {
    await this.expireOverdue();
    const appointment = await this.prisma.appointment.findUnique({
      where: { id },
      include: INCLUDE,
    });
    if (!appointment) throw new NotFoundException('Appointment not found');
    return appointment;
  }

  /** PENDING -> CONFIRMED. Слот уже зайнятий заявкою, тож конфлікту бути не може. */
  confirm(id: string): Promise<AppointmentDto> {
    return this.transition(id, AppointmentStatus.PENDING, {
      status: AppointmentStatus.CONFIRMED,
      expiresAt: null,
    });
  }

  /** PENDING -> REJECTED, слот звільняється. */
  reject(id: string, reason?: string): Promise<AppointmentDto> {
    return this.transition(id, AppointmentStatus.PENDING, {
      status: AppointmentStatus.REJECTED,
      statusReason: reason ?? null,
    });
  }

  /** CONFIRMED -> CANCELLED, слот звільняється. */
  cancel(id: string, reason?: string): Promise<AppointmentDto> {
    return this.transition(id, AppointmentStatus.CONFIRMED, {
      status: AppointmentStatus.CANCELLED,
      statusReason: reason ?? null,
    });
  }

  /**
   * Переводить прострочені заявки PENDING в EXPIRED, чим звільняє їхні слоти.
   * Викликається фоновою задачею і перед операціями, яким важливий актуальний
   * стан. Безпечна для повторних і одночасних викликів.
   */
  async expireOverdue(now = new Date()): Promise<number> {
    const { count } = await this.prisma.appointment.updateMany({
      where: { status: AppointmentStatus.PENDING, expiresAt: { lte: now } },
      data: { status: AppointmentStatus.EXPIRED, decidedAt: now },
    });
    return count;
  }

  /**
   * Зміна статусу одним умовним UPDATE: з двох одночасних рішень щодо однієї
   * заявки спрацює лише перше, друге отримає 409.
   */
  private async transition(
    id: string,
    from: AppointmentStatus,
    data: {
      status: AppointmentStatus;
      expiresAt?: null;
      statusReason?: string | null;
    },
  ): Promise<AppointmentDto> {
    const now = new Date();
    await this.expireOverdue(now);
    const current = await this.prisma.appointment.findUnique({
      where: { id },
      select: { doctorId: true },
    });
    if (!current) throw new NotFoundException('Appointment not found');

    const { count } = await this.withDoctorLock(current.doctorId, (tx) =>
      tx.appointment.updateMany({
        where: { id, status: from },
        data: { ...data, decidedAt: now },
      }),
    );
    const appointment = await this.prisma.appointment.findUniqueOrThrow({
      where: { id },
      include: INCLUDE,
    });
    if (count === 0) {
      throw new ConflictException(
        `Appointment is ${appointment.status}, expected ${from}`,
      );
    }
    return appointment;
  }

  /** Зміна під блокуванням лікаря, див. common/doctor-lock.ts. */
  private withDoctorLock<T>(
    doctorId: string,
    work: (tx: Prisma.TransactionClient) => Promise<T>,
  ): Promise<T> {
    return withDoctorLock(this.prisma, doctorId, work);
  }

  /** Обмежує кількість слотів, які один номер може тримати непідтвердженими. */
  private async assertPendingLimit(phone: string, now: Date): Promise<void> {
    const pending = await this.prisma.appointment.count({
      where: {
        phone,
        source: AppointmentSource.PUBLIC,
        status: AppointmentStatus.PENDING,
        expiresAt: { gt: now },
      },
    });
    if (pending >= this.config.maxPendingPerPhone) {
      throw new HttpException(
        'Too many pending requests for this phone number',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }
  }
}

function toPatientFields(
  dto: Pick<
    CreateAppointmentDto,
    | 'firstName'
    | 'lastName'
    | 'middleName'
    | 'phone'
    | 'email'
    | 'contactChannel'
    | 'comment'
  >,
): PatientFields {
  const phone = normalizePhone(dto.phone);
  if (!phone)
    throw new BadRequestException('phone must be a valid phone number');
  if (dto.contactChannel === ContactChannel.EMAIL && !dto.email) {
    throw new BadRequestException(
      'email is required when contactChannel is EMAIL',
    );
  }
  return {
    patientFirstName: dto.firstName,
    patientLastName: dto.lastName,
    patientMiddleName: dto.middleName || null,
    phone,
    email: dto.email || null,
    contactChannel: dto.contactChannel,
    comment: dto.comment || null,
  };
}

function toPublicDto(appointment: PublicAppointmentDto): PublicAppointmentDto {
  const { id, status, startsAt, endsAt, expiresAt, doctor, service } =
    appointment;
  return { id, status, startsAt, endsAt, expiresAt, doctor, service };
}

/**
 * true, якщо прийом вміщається в актуальний графік лікаря. Викликається під
 * блокуванням лікаря: закриття чи зміну годин, збережені після перевірки
 * доступності, тут уже видно.
 */
async function fitsCurrentSchedule(
  tx: Prisma.TransactionClient,
  doctorId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<boolean> {
  const rules = await loadSchedule(tx, doctorId, [kyivDateOf(startsAt)]);
  return fitsSchedule(rules, startsAt, endsAt);
}
