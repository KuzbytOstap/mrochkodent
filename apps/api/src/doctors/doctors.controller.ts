import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminKeyGuard } from '../auth/admin-key.guard.js';
import {
  CreateDoctorDto,
  CreateScheduleExceptionDto,
  DoctorDto,
  ListDoctorsQuery,
  ListScheduleExceptionsQuery,
  ScheduleConflictResponseDto,
  ScheduleExceptionDto,
  SetDoctorServicesDto,
  SetWorkingHoursDto,
  UpdateDoctorDto,
  WorkingHoursDto,
} from './doctor.dto.js';
import { DoctorsService } from './doctors.service.js';

@ApiTags('doctors')
@Controller('doctors')
export class DoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get()
  @ApiOperation({ summary: 'Активні лікарі для публічної форми запису' })
  @ApiOkResponse({ type: [DoctorDto] })
  list(@Query() query: ListDoctorsQuery): Promise<DoctorDto[]> {
    return this.doctors.listPublic(query.serviceId);
  }
}

@ApiTags('admin: doctors')
@ApiBearerAuth()
@UseGuards(AdminKeyGuard)
@Controller('admin/doctors')
export class AdminDoctorsController {
  constructor(private readonly doctors: DoctorsService) {}

  @Get()
  @ApiOperation({ summary: 'Усі лікарі, включно з неактивними' })
  @ApiOkResponse({ type: [DoctorDto] })
  list(): Promise<DoctorDto[]> {
    return this.doctors.listAll();
  }

  @Post()
  @ApiOperation({ summary: 'Додати лікаря' })
  @ApiCreatedResponse({ type: DoctorDto })
  create(@Body() dto: CreateDoctorDto): Promise<DoctorDto> {
    return this.doctors.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Змінити дані лікаря',
    description: 'isActive: false прибирає лікаря з публічного запису.',
  })
  @ApiOkResponse({ type: DoctorDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateDoctorDto,
  ): Promise<DoctorDto> {
    return this.doctors.update(id, dto);
  }

  @Put(':id/services')
  @ApiOperation({ summary: 'Задати перелік послуг лікаря' })
  @ApiOkResponse({ type: DoctorDto })
  setServices(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetDoctorServicesDto,
  ): Promise<DoctorDto> {
    return this.doctors.setServices(id, dto.serviceIds);
  }

  @Get(':id/working-hours')
  @ApiOperation({ summary: 'Тижневий розклад лікаря' })
  @ApiOkResponse({ type: [WorkingHoursDto] })
  getWorkingHours(
    @Param('id', ParseUUIDPipe) id: string,
  ): Promise<WorkingHoursDto[]> {
    return this.doctors.getWorkingHours(id);
  }

  @Put(':id/working-hours')
  @ApiOperation({ summary: 'Замінити тижневий розклад лікаря' })
  @ApiOkResponse({ type: [WorkingHoursDto] })
  setWorkingHours(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetWorkingHoursDto,
  ): Promise<WorkingHoursDto[]> {
    return this.doctors.setWorkingHours(id, dto.items);
  }

  @Get(':id/schedule-exceptions')
  @ApiOperation({ summary: 'Винятки в розкладі лікаря' })
  @ApiOkResponse({ type: [ScheduleExceptionDto] })
  listExceptions(
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: ListScheduleExceptionsQuery,
  ): Promise<ScheduleExceptionDto[]> {
    return this.doctors.listExceptions(id, query.from, query.to);
  }

  @Post(':id/schedule-exceptions')
  @ApiOperation({
    summary: 'Додати виняток у розклад',
    description:
      'WORKING_HOURS задає інші робочі години дня замість тижневих. CLOSED закриває весь день (без часу) або проміжок; закриття перетинатися з підтвердженими записами й чинними заявками не може. Без type: без часу це CLOSED на весь день, із часом WORKING_HOURS.',
  })
  @ApiCreatedResponse({ type: ScheduleExceptionDto })
  @ApiConflictResponse({
    type: ScheduleConflictResponseDto,
    description:
      'Закриття перетинається з підтвердженим записом чи чинною заявкою; нічого не збережено',
  })
  addException(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateScheduleExceptionDto,
  ): Promise<ScheduleExceptionDto> {
    return this.doctors.addException(id, dto);
  }

  @Delete(':id/schedule-exceptions/:exceptionId')
  @HttpCode(204)
  @ApiOperation({ summary: 'Видалити виняток' })
  @ApiNoContentResponse()
  removeException(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('exceptionId', ParseUUIDPipe) exceptionId: string,
  ): Promise<void> {
    return this.doctors.removeException(id, exceptionId);
  }
}
