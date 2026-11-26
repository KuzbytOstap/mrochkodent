import { Controller, Get, Query } from '@nestjs/common';
import { ApiOkResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { addDays, CLINIC_TIME_ZONE, kyivDateOf } from '../common/kyiv-time.js';
import { AvailabilityDto, AvailabilityQuery } from './availability.dto.js';
import { AvailabilityService } from './availability.service.js';

@ApiTags('availability')
@Controller('availability')
export class AvailabilityController {
  constructor(private readonly availability: AvailabilityService) {}

  @Get()
  @ApiOperation({
    summary: 'Вільні слоти для послуги',
    description:
      'Слот вільний, якщо він у робочому часі лікаря і не перетинається із записами CONFIRMED чи чинними заявками PENDING.',
  })
  @ApiOkResponse({ type: AvailabilityDto })
  async find(@Query() query: AvailabilityQuery): Promise<AvailabilityDto> {
    const from = query.from ?? kyivDateOf(new Date());
    const to = query.to ?? addDays(from, 6);
    const slots = await this.availability.findSlots({
      serviceId: query.serviceId,
      doctorId: query.doctorId,
      from,
      to,
    });
    return { timeZone: CLINIC_TIME_ZONE, slots };
  }
}
