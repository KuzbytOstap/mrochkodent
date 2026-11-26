import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { IsCalendarDate, IsTimeOfDay, Trim } from '../common/validators.js';
import {
  AppointmentStatus,
  ScheduleExceptionType,
} from '../generated/prisma/enums.js';

export class DoctorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  firstName: string;

  @ApiProperty()
  lastName: string;

  @ApiProperty({ type: String, nullable: true })
  middleName: string | null;

  @ApiProperty({ type: String, nullable: true })
  specialty: string | null;

  @ApiProperty()
  isActive: boolean;

  @ApiProperty({ type: [String], description: 'Послуги, які надає лікар' })
  serviceIds: string[];
}

export class CreateDoctorDto {
  @ApiProperty({ maxLength: 100 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  firstName: string;

  @ApiProperty({ maxLength: 100 })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  lastName: string;

  @ApiPropertyOptional({ maxLength: 100 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(100)
  middleName?: string;

  @ApiPropertyOptional({ maxLength: 200 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(200)
  specialty?: string;

  @ApiPropertyOptional({ default: true })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateDoctorDto extends PartialType(CreateDoctorDto) {}

export class SetDoctorServicesDto {
  @ApiProperty({ type: [String], format: 'uuid' })
  @IsArray()
  @ArrayMaxSize(200)
  @ArrayUnique()
  @IsUUID(undefined, { each: true })
  serviceIds: string[];
}

export class WorkingHoursDto {
  @ApiProperty({
    minimum: 1,
    maximum: 7,
    description: '1 = понеділок, 7 = неділя',
  })
  @IsInt()
  @Min(1)
  @Max(7)
  weekday: number;

  @ApiProperty({ example: '09:00', description: 'Місцевий час Europe/Kyiv' })
  @IsTimeOfDay()
  startTime: string;

  @ApiProperty({ example: '18:00', description: 'Місцевий час Europe/Kyiv' })
  @IsTimeOfDay()
  endTime: string;
}

export class SetWorkingHoursDto {
  @ApiProperty({
    type: [WorkingHoursDto],
    description:
      'Повний тижневий розклад. Кілька проміжків на один день задають перерву між ними.',
  })
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => WorkingHoursDto)
  items: WorkingHoursDto[];
}

export class ScheduleExceptionDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ example: '2026-12-25' })
  date: string;

  @ApiProperty({
    enum: ScheduleExceptionType,
    enumName: 'ScheduleExceptionType',
    description:
      'WORKING_HOURS: інші робочі години дня замість тижневих. CLOSED: лікар не працює весь день (без часу) або в проміжку.',
  })
  type: ScheduleExceptionType;

  @ApiProperty({ type: String, nullable: true, example: '10:00' })
  startTime: string | null;

  @ApiProperty({ type: String, nullable: true, example: '14:00' })
  endTime: string | null;

  @ApiProperty({ type: String, nullable: true })
  note: string | null;
}

export class CreateScheduleExceptionDto {
  @ApiProperty({ example: '2026-12-25', description: 'Київська дата' })
  @IsCalendarDate()
  date: string;

  @ApiPropertyOptional({
    enum: ScheduleExceptionType,
    enumName: 'ScheduleExceptionType',
    description:
      'Без типу: без часу це закриття всього дня (CLOSED), із часом це інші робочі години (WORKING_HOURS). CLOSED не зберігається, якщо перетинається з підтвердженим записом чи чинною заявкою.',
  })
  @IsOptional()
  @IsEnum(ScheduleExceptionType)
  type?: ScheduleExceptionType;

  @ApiPropertyOptional({
    example: '10:00',
    description:
      'Київський час. Без startTime і endTime виняток стосується всього дня.',
  })
  @IsOptional()
  @IsTimeOfDay()
  startTime?: string;

  @ApiPropertyOptional({ example: '14:00' })
  @IsOptional()
  @IsTimeOfDay()
  endTime?: string;

  @ApiPropertyOptional({ maxLength: 300 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(300)
  note?: string;
}

/** Запис, через який закриття не можна зберегти. */
export class ScheduleConflictDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus' })
  status: AppointmentStatus;

  @ApiProperty({ format: 'date-time' })
  startsAt: Date;

  @ApiProperty({ format: 'date-time' })
  endsAt: Date;

  @ApiProperty()
  patientFirstName: string;

  @ApiProperty()
  patientLastName: string;

  @ApiProperty()
  serviceName: string;
}

/** Тіло 409 на закриття, що перетинається з записами. */
export class ScheduleConflictResponseDto {
  @ApiProperty({ example: 409 })
  statusCode: number;

  @ApiProperty({ example: 'Closure overlaps existing appointments' })
  message: string;

  @ApiProperty({ type: [ScheduleConflictDto] })
  conflicts: ScheduleConflictDto[];
}

export class ListScheduleExceptionsQuery {
  @ApiPropertyOptional({ example: '2026-12-01' })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({ example: '2026-12-31' })
  @IsOptional()
  @IsCalendarDate()
  to?: string;
}

export class ListDoctorsQuery {
  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Лише лікарі, які надають цю послугу',
  })
  @IsOptional()
  @IsUUID()
  serviceId?: string;
}
