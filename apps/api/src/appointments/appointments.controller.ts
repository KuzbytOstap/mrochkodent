import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { AdminKeyGuard } from '../auth/admin-key.guard.js';
import {
  AppointmentDto,
  AppointmentListDto,
  CreateAppointmentDto,
  CreateStaffAppointmentDto,
  ListAppointmentsQuery,
  PublicAppointmentDto,
  StatusReasonDto,
} from './appointment.dto.js';
import { AppointmentsService } from './appointments.service.js';

@ApiTags('appointments')
@Controller('appointments')
export class AppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Post()
  // Публічна форма без авторизації: жорсткіший ліміт, ніж загальний.
  @Throttle({ default: { limit: 5, ttl: 60_000 } })
  @ApiOperation({
    summary: 'Подати заявку на прийом',
    description:
      'Заявка отримує статус PENDING і одразу резервує слот. Якщо адміністратор не ухвалить рішення до expiresAt, вона протерміновується і слот звільняється.',
  })
  @ApiCreatedResponse({ type: PublicAppointmentDto })
  @ApiConflictResponse({ description: 'Слот недоступний або щойно зайнятий' })
  @ApiTooManyRequestsResponse({
    description:
      'Забагато запитів або забагато активних заявок із цього номера',
  })
  create(@Body() dto: CreateAppointmentDto): Promise<PublicAppointmentDto> {
    return this.appointments.createPublic(dto);
  }
}

@ApiTags('admin: appointments')
@ApiBearerAuth()
@UseGuards(AdminKeyGuard)
@Controller('admin/appointments')
export class AdminAppointmentsController {
  constructor(private readonly appointments: AppointmentsService) {}

  @Get()
  @ApiOperation({ summary: 'Список бронювань із фільтрами' })
  @ApiOkResponse({ type: AppointmentListDto })
  list(@Query() query: ListAppointmentsQuery): Promise<AppointmentListDto> {
    return this.appointments.list(query);
  }

  @Get(':id')
  @ApiOperation({ summary: 'Одне бронювання' })
  @ApiOkResponse({ type: AppointmentDto })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentDto> {
    return this.appointments.get(id);
  }

  @Post()
  @ApiOperation({
    summary: 'Створити запис від імені персоналу',
    description:
      'Запис одразу CONFIRMED. Сітка слотів не перевіряється, але весь прийом має вміщатися в робочі години дня з урахуванням винятків і не зачіпати закриттів.',
  })
  @ApiCreatedResponse({ type: AppointmentDto })
  @ApiConflictResponse({
    description:
      'Час зайнятий іншим прийомом, закритий у розкладі або поза робочими годинами',
  })
  create(@Body() dto: CreateStaffAppointmentDto): Promise<AppointmentDto> {
    return this.appointments.createByStaff(dto);
  }

  @Post(':id/confirm')
  @HttpCode(200)
  @ApiOperation({ summary: 'Підтвердити заявку (PENDING -> CONFIRMED)' })
  @ApiOkResponse({ type: AppointmentDto })
  @ApiConflictResponse({ description: 'Заявка вже не в статусі PENDING' })
  confirm(@Param('id', ParseUUIDPipe) id: string): Promise<AppointmentDto> {
    return this.appointments.confirm(id);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @ApiOperation({ summary: 'Відхилити заявку (PENDING -> REJECTED)' })
  @ApiOkResponse({ type: AppointmentDto })
  @ApiConflictResponse({ description: 'Заявка вже не в статусі PENDING' })
  reject(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StatusReasonDto,
  ): Promise<AppointmentDto> {
    return this.appointments.reject(id, dto.reason);
  }

  @Post(':id/cancel')
  @HttpCode(200)
  @ApiOperation({
    summary: 'Скасувати підтверджений запис (CONFIRMED -> CANCELLED)',
  })
  @ApiOkResponse({ type: AppointmentDto })
  @ApiConflictResponse({ description: 'Запис не в статусі CONFIRMED' })
  cancel(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: StatusReasonDto,
  ): Promise<AppointmentDto> {
    return this.appointments.cancel(id, dto.reason);
  }
}
