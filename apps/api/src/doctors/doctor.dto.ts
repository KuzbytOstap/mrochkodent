import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayUnique,
  IsArray,
  IsBoolean,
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
    example: '10:00',
    description: 'Без startTime і endTime день вважається вихідним',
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
