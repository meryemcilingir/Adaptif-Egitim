import { Global, Module } from '@nestjs/common';

import { SystemService } from './system.service.js';

@Global()
@Module({
  providers: [SystemService],
  exports: [SystemService],
})
export class SystemModule {}
