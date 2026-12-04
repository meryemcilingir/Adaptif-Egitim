import { Body, Controller, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { PageRequest } from '../shared/core/api/page-request.js';
import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { Page } from '../common/crud/page-query.js';
import { GradingService } from './grading.service.js';

/** Değerlendirme ve deneme uçları — mock `grading.handlers.ts`, `assessment.handlers.ts`. */
@Controller()
export class GradingController {
  constructor(private readonly grading: GradingService) {}

  @Get('grading/queue')
  @RequirePermissions('attempt:grade')
  queue(@CurrentCaller() caller: Caller, @Page() page: PageRequest) {
    return this.grading.queue(caller, page);
  }

  /** Hakemlik: puanlama kuyruğundan ayrı, `attempt:override` ister. */
  @Get('grading/conflicts')
  @RequirePermissions('attempt:override')
  conflicts(@CurrentCaller() caller: Caller, @Page() page: PageRequest) {
    return this.grading.conflicts(caller, page);
  }

  @Get('attempts')
  @RequirePermissions('attempt:read')
  list(@CurrentCaller() caller: Caller, @Page() page: PageRequest) {
    return this.grading.list(caller, page);
  }

  @Get('attempts/:id/detail')
  @RequirePermissions('attempt:read')
  detail(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.grading.detail(caller, id);
  }

  @Get('attempts/:id')
  @RequirePermissions('attempt:read')
  get(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.grading.get(caller, id);
  }

  @Put('attempts/:id/grade')
  @RequirePermissions('attempt:grade')
  grade(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.grading.grade(caller, id, body, request);
  }

  @Post('attempts/:id/regrade')
  @RequirePermissions('attempt:grade')
  regrade(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.grading.regrade(caller, id, body, request);
  }

  @Post('attempts/:id/resolve-conflict')
  @HttpCode(200)
  @RequirePermissions('attempt:override')
  resolveConflict(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.grading.resolveConflict(caller, id, body, request);
  }

  @Post('attempts/:id/release')
  @HttpCode(200)
  @RequirePermissions('attempt:grade')
  release(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.grading.release(caller, id, request);
  }
}
