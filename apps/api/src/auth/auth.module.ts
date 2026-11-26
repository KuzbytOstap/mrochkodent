import { Global, Module } from '@nestjs/common';
import { AdminKeyGuard } from './admin-key.guard.js';

@Global()
@Module({
  providers: [AdminKeyGuard],
  exports: [AdminKeyGuard],
})
export class AuthModule {}
