import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import {
  dateColumnToString,
  dateStringToColumn,
  minutesToTime,
  timeToMinutes,
} from '../common/kyiv-time.js';
import {
  isForeignKeyViolation,
  isRecordNotFound,
} from '../common/prisma-errors.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  CreateDoctorDto,
  CreateScheduleExceptionDto,
  DoctorDto,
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
  startMinute: number | null;
  endMinute: number | null;
  note: string | null;
}): ScheduleExceptionDto {
  return {
    id: row.id,
    date: dateColumnToString(row.date),
    startTime: row.startMinute === null ? null : minutesToTime(row.startMinute),
    endTime: row.endMinute === null ? null : minutesToTime(row.endMinute),
    note: row.note,
  };
}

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

    await this.prisma.$transaction([
      this.prisma.workingHours.deleteMany({ where: { doctorId: id } }),
      this.prisma.workingHours.createMany({ data: rows }),
    ]);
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

    const row = await this.prisma.scheduleException.create({
      data: {
        doctorId: id,
        date: dateStringToColumn(dto.date),
        note: dto.note,
        ...range,
      },
    });
    return toExceptionDto(row);
  }

  async removeException(id: string, exceptionId: string): Promise<void> {
    const { count } = await this.prisma.scheduleException.deleteMany({
      where: { id: exceptionId, doctorId: id },
    });
    if (count === 0)
      throw new NotFoundException('Schedule exception not found');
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
