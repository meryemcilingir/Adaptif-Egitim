import { Module } from '@nestjs/common';

import { GradingController } from '../grading/grading.controller.js';
import { GradingService } from '../grading/grading.service.js';
import { SessionsController } from './sessions.controller.js';
import { SessionsService } from './sessions.service.js';

/** 5. adım — sınav oturumu, denemeler ve değerlendirme. */
@Module({
  controllers: [SessionsController, GradingController],
  providers: [SessionsService, GradingService],
  exports: [SessionsService, GradingService],
})
export class SessionsModule {}
