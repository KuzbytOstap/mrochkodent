import { Module } from '@nestjs/common';
import { ServiceCatalogService } from './service-catalog.service.js';
import {
  AdminServicesController,
  ServicesController,
} from './services.controller.js';

@Module({
  controllers: [ServicesController, AdminServicesController],
  providers: [ServiceCatalogService],
})
export class ServicesModule {}
