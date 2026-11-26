import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { AdminKeyGuard } from '../auth/admin-key.guard.js';
import { ServiceCatalogService } from './service-catalog.service.js';
import {
  CreateServiceDto,
  ServiceDto,
  UpdateServiceDto,
} from './service.dto.js';

@ApiTags('services')
@Controller('services')
export class ServicesController {
  constructor(private readonly catalog: ServiceCatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Активні послуги для публічної форми запису' })
  @ApiOkResponse({ type: [ServiceDto] })
  list(): Promise<ServiceDto[]> {
    return this.catalog.list(true);
  }
}

@ApiTags('admin: services')
@ApiBearerAuth()
@UseGuards(AdminKeyGuard)
@Controller('admin/services')
export class AdminServicesController {
  constructor(private readonly catalog: ServiceCatalogService) {}

  @Get()
  @ApiOperation({ summary: 'Усі послуги, включно з неактивними' })
  @ApiOkResponse({ type: [ServiceDto] })
  list(): Promise<ServiceDto[]> {
    return this.catalog.list(false);
  }

  @Post()
  @ApiOperation({ summary: 'Створити послугу' })
  @ApiCreatedResponse({ type: ServiceDto })
  create(@Body() dto: CreateServiceDto): Promise<ServiceDto> {
    return this.catalog.create(dto);
  }

  @Patch(':id')
  @ApiOperation({
    summary: 'Змінити послугу',
    description:
      'Нова тривалість діє лише для майбутніх бронювань. Щоб прибрати послугу з форми запису, вимкни isActive.',
  })
  @ApiOkResponse({ type: ServiceDto })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
  ): Promise<ServiceDto> {
    return this.catalog.update(id, dto);
  }
}
