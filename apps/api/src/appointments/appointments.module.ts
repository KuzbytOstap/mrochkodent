import { Module } from '@nestjs/common';
import { AvailabilityModule } from '../availability/availability.module.js';
import { AppointmentExpiryTask } from './appointment-expiry.task.js';
import {
  AdminAppointmentsController,
  AppointmentsController,
} from './appointments.controller.js';
import { AppointmentsService } from './appointments.service.js';

@Module({
  imports: [AvailabilityModule],
  controllers: [AppointmentsController, AdminAppointmentsController],
  providers: [AppointmentsService, AppointmentExpiryTask],
})
export class AppointmentsModule {}
