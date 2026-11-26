import { Global, Module } from '@nestjs/common';
import { BookingConfig } from './booking.config.js';

@Global()
@Module({
  providers: [BookingConfig],
  exports: [BookingConfig],
})
export class BookingConfigModule {}
