import { Body, Controller, Get, HttpCode, Module, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { CatalogModule } from '../catalog/catalog.module.js';
import { LearningService } from './learning.service.js';

/** Öğrenme uçları — mock `learning.handlers.ts` ile aynı yol, izin ve durum kodları. */
@Controller()
export class LearningController {
  constructor(private readonly learning: LearningService) {}

  @Get('learning/path')
  @RequirePermissions('content:read')
  path(@CurrentCaller() caller: Caller, @Query('studentId') studentId?: string, @Query('courseId') courseId?: string) {
    return this.learning.path(caller, studentId, courseId);
  }

  @Get('learning/recommendations')
  @RequirePermissions('content:read')
  recommendations(@CurrentCaller() caller: Caller, @Query('studentId') studentId?: string, @Query('limit') limit?: string) {
    return this.learning.recommendations(caller, studentId, limit);
  }

  /** Kısmi başarı raporlar (200); `POST /contents` (oluştur) ile çakışmaz. */
  @Post('contents/bulk')
  @HttpCode(200)
  @RequirePermissions('content:write')
  bulk(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.learning.bulk(caller, body, request);
  }

  @Get('contents/:id/detail')
  @RequirePermissions('content:read')
  detail(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.learning.contentDetail(caller, id);
  }

  /** Mock yalnızca oturum istiyordu; öğrenci kontrolü serviste. */
  @Put('contents/:id/progress')
  progress(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.learning.saveProgress(caller, id, body);
  }
}

/** 6. adım — öğrenme yolu, öneriler, içerik detayı ve ilerlemesi. */
@Module({
  imports: [CatalogModule],
  controllers: [LearningController],
  providers: [LearningService],
})
export class LearningModule {}
