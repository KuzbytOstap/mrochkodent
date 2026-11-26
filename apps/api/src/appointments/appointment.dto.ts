import { ApiProperty, ApiPropertyOptional, OmitType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  Equals,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import { IsInstant, Trim } from '../common/validators.js';
import {
  AppointmentSource,
  AppointmentStatus,
  ContactChannel,
} from '../generated/prisma/enums.js';

export class CreateAppointmentDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description: 'Без цього поля лікаря серед вільних обирає система',
  })
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @ApiProperty({
    format: 'date-time',
    example: '2026-12-01T08:00:00Z',
    description: 'Початок слота з GET /availability',
  })
  @IsInstant()
  startsAt: string;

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

  @ApiProperty({
    example: '+380501234567',
    description: 'Зберігається в E.164. Запис 0501234567 доповнюється до +380.',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(32)
  phone: string;

  @ApiPropertyOptional({
    format: 'email',
    description: "Обов'язковий, якщо contactChannel = EMAIL",
  })
  @IsOptional()
  @Trim()
  @IsEmail()
  @MaxLength(254)
  email?: string;

  @ApiProperty({ enum: ContactChannel, enumName: 'ContactChannel' })
  @IsEnum(ContactChannel)
  contactChannel: ContactChannel;

  @ApiPropertyOptional({ maxLength: 1000 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(1000)
  comment?: string;

  @ApiProperty({
    enum: [true],
    description: 'Згода на обробку персональних даних, має бути true',
  })
  @Equals(true)
  consent: boolean;
}

export class CreateStaffAppointmentDto extends OmitType(CreateAppointmentDto, [
  'consent',
  'doctorId',
] as const) {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  doctorId: string;
}

export class AppointmentDoctorDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  firstName: string;

  @ApiProperty()
  lastName: string;
}

export class AppointmentServiceDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty()
  name: string;
}

/** Те, що бачить пацієнт після подання заявки. */
export class PublicAppointmentDto {
  @ApiProperty({ format: 'uuid' })
  id: string;

  @ApiProperty({ enum: AppointmentStatus, enumName: 'AppointmentStatus' })
  status: AppointmentStatus;

  @ApiProperty({ format: 'date-time' })
  startsAt: Date;

  @ApiProperty({ format: 'date-time' })
  endsAt: Date;

  @ApiProperty({
    type: String,
    format: 'date-time',
    nullable: true,
    description:
      'Коли заявка PENDING протермінується без рішення адміністратора',
  })
  expiresAt: Date | null;

  @ApiProperty({ type: AppointmentDoctorDto })
  doctor: AppointmentDoctorDto;

  @ApiProperty({ type: AppointmentServiceDto })
  service: AppointmentServiceDto;
}

export class AppointmentDto extends PublicAppointmentDto {
  @ApiProperty({ enum: AppointmentSource, enumName: 'AppointmentSource' })
  source: AppointmentSource;

  @ApiProperty()
  patientFirstName: string;

  @ApiProperty()
  patientLastName: string;

  @ApiProperty({ type: String, nullable: true })
  patientMiddleName: string | null;

  @ApiProperty()
  phone: string;

  @ApiProperty({ type: String, nullable: true })
  email: string | null;

  @ApiProperty({ enum: ContactChannel, enumName: 'ContactChannel' })
  contactChannel: ContactChannel;

  @ApiProperty({ type: String, nullable: true })
  comment: string | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  consentAt: Date | null;

  @ApiProperty({ type: String, format: 'date-time', nullable: true })
  decidedAt: Date | null;

  @ApiProperty({ type: String, nullable: true })
  statusReason: string | null;

  @ApiProperty({ format: 'date-time' })
  createdAt: Date;
}

export class AppointmentListDto {
  @ApiProperty({ type: [AppointmentDto] })
  items: AppointmentDto[];

  @ApiProperty()
  total: number;
}

export class ListAppointmentsQuery {
  @ApiPropertyOptional({
    enum: AppointmentStatus,
    enumName: 'AppointmentStatus',
  })
  @IsOptional()
  @IsEnum(AppointmentStatus)
  status?: AppointmentStatus;

  @ApiPropertyOptional({ format: 'uuid' })
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Прийоми, що починаються не раніше цього моменту',
  })
  @IsOptional()
  @IsInstant()
  from?: string;

  @ApiPropertyOptional({
    format: 'date-time',
    description: 'Прийоми, що починаються раніше цього моменту',
  })
  @IsOptional()
  @IsInstant()
  to?: string;

  @ApiPropertyOptional({ default: 50, minimum: 1, maximum: 200 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(200)
  limit?: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(0)
  offset?: number;
}

export class StatusReasonDto {
  @ApiPropertyOptional({ maxLength: 500 })
  @IsOptional()
  @Trim()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
