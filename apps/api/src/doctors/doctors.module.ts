import { Module } from '@nestjs/common';
import {
  AdminDoctorsController,
  DoctorsController,
} from './doctors.controller.js';
import { DoctorsService } from './doctors.service.js';

@Module({
  controllers: [DoctorsController, AdminDoctorsController],
  providers: [DoctorsService],
})
export class DoctorsModule {}
