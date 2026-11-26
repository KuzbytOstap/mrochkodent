import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { IsCalendarDate } from '../common/validators.js';

export class AvailabilityQuery {
  @ApiProperty({ format: 'uuid' })
  @IsUUID()
  serviceId: string;

  @ApiPropertyOptional({
    format: 'uuid',
    description:
      'Без цього параметра враховуються всі лікарі, які надають послугу',
  })
  @IsOptional()
  @IsUUID()
  doctorId?: string;

  @ApiPropertyOptional({
    example: '2026-12-01',
    description: 'Перша київська дата. За замовчуванням сьогодні.',
  })
  @IsOptional()
  @IsCalendarDate()
  from?: string;

  @ApiPropertyOptional({
    example: '2026-12-07',
    description:
      'Остання київська дата включно. За замовчуванням from + 6 днів, проміжок не довший за 31 день.',
  })
  @IsOptional()
  @IsCalendarDate()
  to?: string;
}

export class AvailableSlotDto {
  @ApiProperty({ format: 'date-time', description: 'UTC' })
  startsAt: Date;

  @ApiProperty({ format: 'date-time', description: 'UTC' })
  endsAt: Date;

  @ApiProperty({ type: [String], description: 'Лікарі, вільні в цей час' })
  doctorIds: string[];
}

export class AvailabilityDto {
  @ApiProperty({ example: 'Europe/Kyiv' })
  timeZone: string;

  @ApiProperty({ type: [AvailableSlotDto] })
  slots: AvailableSlotDto[];
}
