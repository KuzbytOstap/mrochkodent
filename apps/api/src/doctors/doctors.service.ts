import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  loadSchedule,
  type ScheduleRules,
} from '../availability/doctor-schedule.js';
import { fitsSchedule } from '../availability/slots.js';
import { withDoctorLock } from '../common/doctor-lock.js';
import {
  addDays,
  dateColumnToString,
  dateStringToColumn,
  kyivDateOf,
  kyivToUtc,
  minutesToTime,
  timeToMinutes,
} from '../common/kyiv-time.js';
import {
  isForeignKeyViolation,
  isRecordNotFound,
} from '../common/prisma-errors.js';
import {
  AppointmentStatus,
  ScheduleExceptionType,
} from '../generated/prisma/enums.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateDoctorDto,
  CreateScheduleExceptionDto,
  DoctorDto,
  ScheduleConflictDto,
  ScheduleExceptionDto,
  UpdateDoctorDto,
  WorkingHoursDto,
} from './doctor.dto.js';

const DOCTOR_SELECT = {
  id: true,
  firstName: true,
  lastName: true,
  middleName: true,
  specialty: true,
  isActive: true,
  services: { select: { serviceId: true } },
} as const;

type DoctorRow = Omit<DoctorDto, 'serviceIds'> & {
  services: { serviceId: string }[];
};

function toDoctorDto({ services, ...doctor }: DoctorRow): DoctorDto {
  return { ...doctor, serviceIds: services.map((s) => s.serviceId) };
}

function toExceptionDto(row: {
  id: string;
  date: Date;
  type: ScheduleExceptionType;
  startMinute: number | null;
  endMinute: number | null;
  note: string | null;
}): ScheduleExceptionDto {
  return {
    id: row.id,
    date: dateColumnToString(row.date),
    type: row.type,
    startTime: row.startMinute === null ? null : minutesToTime(row.startMinute),
    endTime: row.endMinute === null ? null : minutesToTime(row.endMinute),
    note: row.note,
  };
}

/** Поля запису, які API показує в конфлікті з розкладом. */
const CONFLICT_SELECT = {
  id: true,
  status: true,
  startsAt: true,
  endsAt: true,
  patientFirstName: true,
  patientLastName: true,
  service: { select: { name: true } },
} as const;

type ConflictRow = Omit<ScheduleConflictDto, 'serviceName'> & {
  service: { name: string };
};

/** Запис тримає час: підтверджений або заявка, що ще не протермінувалась. */
function activeAppointment(now: Date) {
  return {
    OR: [
      { status: AppointmentStatus.CONFIRMED },
      { status: AppointmentStatus.PENDING, expiresAt: { gt: now } },
    ],
  };
}

/** 409 зі списком записів, через які зміну розкладу не збережено. */
function scheduleConflict(
  message: string,
  rows: ConflictRow[],
): ConflictException {
  return new ConflictException({
    statusCode: 409,
    message,
    conflicts: rows.map(
      ({ service, ...rest }): ScheduleConflictDto => ({
        ...rest,
        serviceName: service.name,
      }),
    ),
  });
}

const HOURS_CONFLICT =
  'Working hours change leaves appointments outside working time';

@Injectable()
export class DoctorsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Активні лікарі для публічної форми; неактивні послуги у відповідь не потрапляють. */
  async listPublic(serviceId?: string): Promise<DoctorDto[]> {
    const doctors = await this.prisma.doctor.findMany({
      where: {
        isActive: true,
        ...(serviceId && { services: { some: { serviceId } } }),
      },
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: {
        ...DOCTOR_SELECT,
        services: {
          where: { service: { isActive: true } },
          select: { serviceId: true },
        },
      },
    });
    return doctors.map(toDoctorDto);
  }

  async listAll(): Promise<DoctorDto[]> {
    const doctors = await this.prisma.doctor.findMany({
      orderBy: [{ lastName: 'asc' }, { firstName: 'asc' }],
      select: DOCTOR_SELECT,
    });
    return doctors.map(toDoctorDto);
  }

  async create(dto: CreateDoctorDto): Promise<DoctorDto> {
    const doctor = await this.prisma.doctor.create({
      data: dto,
      select: DOCTOR_SELECT,
    });
    return toDoctorDto(doctor);
  }

  async update(id: string, dto: UpdateDoctorDto): Promise<DoctorDto> {
    try {
      const doctor = await this.prisma.doctor.update({
        where: { id },
        data: dto,
        select: DOCTOR_SELECT,
      });
      return toDoctorDto(doctor);
    } catch (error) {
      if (isRecordNotFound(error)) throw doctorNotFound();
      throw error;
    }
  }

  async setServices(id: string, serviceIds: string[]): Promise<DoctorDto> {
    await this.ensureExists(id);
    try {
      await this.prisma.$transaction([
        this.prisma.doctorService.deleteMany({ where: { doctorId: id } }),
        this.prisma.doctorService.createMany({
          data: serviceIds.map((serviceId) => ({ doctorId: id, serviceId })),
        }),
      ]);
    } catch (error) {
      if (isForeignKeyViolation(error)) {
        throw new BadRequestException('Unknown service in serviceIds');
      }
      throw error;
    }
    const doctor = await this.prisma.doctor.findUniqueOrThrow({
      where: { id },
      select: DOCTOR_SELECT,
    });
    return toDoctorDto(doctor);
  }

  async getWorkingHours(id: string): Promise<WorkingHoursDto[]> {
    await this.ensureExists(id);
    const rows = await this.prisma.workingHours.findMany({
      where: { doctorId: id },
      orderBy: [{ weekday: 'asc' }, { startMinute: 'asc' }],
    });
    return rows.map((row) => ({
      weekday: row.weekday,
      startTime: minutesToTime(row.startMinute),
      endTime: minutesToTime(row.endMinute),
    }));
  }

  /** Заміняє тижневий розклад цілком. Наявні бронювання не змінюються. */
  async setWorkingHours(
    id: string,
    items: WorkingHoursDto[],
  ): Promise<WorkingHoursDto[]> {
    await this.ensureExists(id);
    const rows = items
      .map((item) => ({
        doctorId: id,
        weekday: item.weekday,
        ...toMinuteRange(item.startTime, item.endTime),
      }))
      .sort((a, b) => a.weekday - b.weekday || a.startMinute - b.startMinute);

    rows.forEach((row, index) => {
      const previous = rows[index - 1];
      if (
        previous?.weekday === row.weekday &&
        row.startMinute < previous.endMinute
      ) {
        throw new BadRequestException(
          `Working hours overlap on weekday ${row.weekday}`,
        );
      }
    });

    await withDoctorLock(this.prisma, id, async (tx) => {
      const displaced = await displacedAppointments(tx, id, (rules) => ({
        ...rules,
        workingHours: rows,
      }));
      if (displaced.length > 0) throw scheduleConflict(HOURS_CONFLICT, displaced);
      await tx.workingHours.deleteMany({ where: { doctorId: id } });
      await tx.workingHours.createMany({ data: rows });
    });
    return this.getWorkingHours(id);
  }

  async listExceptions(
    id: string,
    from?: string,
    to?: string,
  ): Promise<ScheduleExceptionDto[]> {
    await this.ensureExists(id);
    const rows = await this.prisma.scheduleException.findMany({
      where: {
        doctorId: id,
        date: {
          ...(from && { gte: dateStringToColumn(from) }),
          ...(to && { lte: dateStringToColumn(to) }),
        },
      },
      orderBy: [{ date: 'asc' }, { startMinute: 'asc' }],
    });
    return rows.map(toExceptionDto);
  }

  /**
   * Додає виняток. Закриття (CLOSED) не зберігається, якщо перетинається з
   * підтвердженим записом або чинною заявкою: 409 зі списком цих записів.
   * Наявні записи не змінюються. Інші робочі години (WORKING_HOURS) записи не
   * перевіряють, як і раніше.
   */
  async addException(
    id: string,
    dto: CreateScheduleExceptionDto,
  ): Promise<ScheduleExceptionDto> {
    await this.ensureExists(id);
    if ((dto.startTime === undefined) !== (dto.endTime === undefined)) {
      throw new BadRequestException(
        'startTime and endTime must be provided together',
      );
    }
    const range =
      dto.startTime !== undefined && dto.endTime !== undefined
        ? toMinuteRange(dto.startTime, dto.endTime)
        : { startMinute: null, endMinute: null };
    // Без типу як до його появи: без часу вихідний, із часом інші години.
    const type =
      dto.type ??
      (range.startMinute === null
        ? ScheduleExceptionType.CLOSED
        : ScheduleExceptionType.WORKING_HOURS);
    if (
      type === ScheduleExceptionType.WORKING_HOURS &&
      range.startMinute === null
    ) {
      throw new BadRequestException(
        'WORKING_HOURS requires startTime and endTime',
      );
    }
    const data = {
      doctorId: id,
      date: dateStringToColumn(dto.date),
      type,
      note: dto.note,
      ...range,
    };

    if (type === ScheduleExceptionType.WORKING_HOURS) {
      const added = await withDoctorLock(this.prisma, id, async (tx) => {
        // Інші години заміняють тижневі: записи поза ними лишилися б без
        // робочого часу.
        const displaced = await displacedAppointments(
          tx,
          id,
          (rules) => ({
            ...rules,
            exceptions: [
              ...rules.exceptions,
              { ...data, date: dto.date },
            ],
          }),
          dto.date,
        );
        if (displaced.length > 0) {
          throw scheduleConflict(HOURS_CONFLICT, displaced);
        }
        return tx.scheduleException.create({ data });
      });
      return toExceptionDto(added);
    }

    const from = kyivToUtc(dto.date, range.startMinute ?? 0);
    const to =
      range.endMinute === null
        ? kyivToUtc(addDays(dto.date, 1), 0)
        : kyivToUtc(dto.date, range.endMinute);
    // Під тим самим блокуванням, що й створення запису: між перевіркою і
    // збереженням ніхто не займе закритий час.
    const row = await withDoctorLock(this.prisma, id, async (tx) => {
      const conflicts = await tx.appointment.findMany({
        where: {
          doctorId: id,
          startsAt: { lt: to },
          endsAt: { gt: from },
          // Як у розрахунку доступності: прострочена заявка вже не тримає час.
          ...activeAppointment(new Date()),
        },
        orderBy: { startsAt: 'asc' },
        select: CONFLICT_SELECT,
      });
      if (conflicts.length > 0) {
        throw scheduleConflict(
          'Closure overlaps existing appointments',
          conflicts,
        );
      }
      return tx.scheduleException.create({ data });
    });
    return toExceptionDto(row);
  }

  /**
   * Видаляє виняток. Закриття звільняє час і видаляється завжди. Інші робочі
   * години (WORKING_HOURS) не видаляються, якщо без них підтверджені записи
   * чи чинні заявки опиняться поза робочим часом: 409 зі списком.
   */
  async removeException(id: string, exceptionId: string): Promise<void> {
    await withDoctorLock(this.prisma, id, async (tx) => {
      const exception = await tx.scheduleException.findFirst({
        where: { id: exceptionId, doctorId: id },
        select: { type: true, date: true },
      });
      if (!exception) {
        throw new NotFoundException('Schedule exception not found');
      }
      if (exception.type === ScheduleExceptionType.WORKING_HOURS) {
        const displaced = await displacedAppointments(
          tx,
          id,
          (rules) => ({
            ...rules,
            exceptions: rules.exceptions.filter((e) => e.id !== exceptionId),
          }),
          dateColumnToString(exception.date),
        );
        if (displaced.length > 0) {
          throw scheduleConflict(HOURS_CONFLICT, displaced);
        }
      }
      await tx.scheduleException.delete({ where: { id: exceptionId } });
    });
  }

  private async ensureExists(id: string): Promise<void> {
    const doctor = await this.prisma.doctor.findUnique({
      where: { id },
      select: { id: true },
    });
    if (!doctor) throw doctorNotFound();
  }
}

function doctorNotFound(): NotFoundException {
  return new NotFoundException('Doctor not found');
}

function toMinuteRange(
  startTime: string,
  endTime: string,
): { startMinute: number; endMinute: number } {
  const startMinute = timeToMinutes(startTime);
  const endMinute = timeToMinutes(endTime);
  if (startMinute >= endMinute) {
    throw new BadRequestException('startTime must be earlier than endTime');
  }
  return { startMinute, endMinute };
}

/**
 * Записи лікаря, які зараз у робочих годинах, а після зміни розкладу з них
 * випадуть. Записи, що й до зміни були поза годинами (наприклад, давні), не
 * блокують змін, яких не стосуються. Лише ті, що ще не закінчились: минулим
 * прийомам графік уже байдужий.
 *
 * @param change новий розклад із поточного (без мутацій)
 * @param date київська дата, якщо зміна стосується лише її
 */
async function displacedAppointments(
  tx: Prisma.TransactionClient,
  doctorId: string,
  change: (rules: ScheduleRules) => ScheduleRules,
  date?: string,
): Promise<ConflictRow[]> {
  const now = new Date();
  const appointments = await tx.appointment.findMany({
    where: {
      doctorId,
      endsAt: { gt: now },
      ...(date && {
        startsAt: {
          gte: kyivToUtc(date, 0),
          lt: kyivToUtc(addDays(date, 1), 0),
        },
      }),
      ...activeAppointment(now),
    },
    orderBy: { startsAt: 'asc' },
    select: CONFLICT_SELECT,
  });
  if (appointments.length === 0) return [];

  const dates = [...new Set(appointments.map((a) => kyivDateOf(a.startsAt)))];
  const before = await loadSchedule(tx, doctorId, dates);
  const after = change(before);
  return appointments.filter(
    (a) =>
      fitsSchedule(before, a.startsAt, a.endsAt) &&
      !fitsSchedule(after, a.startsAt, a.endsAt),
  );
}
