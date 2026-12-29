import { Body, Controller, Delete, Get, HttpCode, Module, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { AnalyticsDataset } from './analytics-dataset.js';
import { AnalyticsService } from './analytics.service.js';

/** Kayıtlı raporlar — genel okuma controller'ından ÖNCE kaydedilir. */
@Controller('analytics/saved-reports')
@RequirePermissions('analytics:student')
export class SavedReportsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get()
  list(@CurrentCaller() caller: Caller) {
    return this.analytics.reports(caller);
  }

  @Post()
  create(@CurrentCaller() caller: Caller, @Body() body: unknown) {
    return this.analytics.createReport(caller, body);
  }

  @Put(':id')
  update(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.analytics.updateReport(caller, id, body);
  }

  @Delete(':id')
  @HttpCode(204)
  remove(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.analytics.deleteReport(caller, id);
  }
}

/**
 * Tüm analitik okuma uçları (`/api/analytics/...`): panel, ustalık, grup
 * karşılaştırması, madde analizi, genel bakış, öğrenci/grup raporları, trendler…
 * Hangi yolun hangi rapora gittiği ve izinleri ortak rapor kodundadır.
 */
@Controller('analytics')
export class AnalyticsController {
  constructor(private readonly analytics: AnalyticsService) {}

  @Get('*path')
  read(@CurrentCaller() caller: Caller, @Req() request: Request) {
    return this.analytics.read(caller, request);
  }
}

/** 7. adım — analitik raporları ve rol panelleri. */
@Module({
  controllers: [SavedReportsController, AnalyticsController],
  providers: [AnalyticsService, AnalyticsDataset],
  exports: [AnalyticsDataset],
})
export class AnalyticsModule {}
