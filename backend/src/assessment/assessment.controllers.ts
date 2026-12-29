import { Body, Controller, Get, HttpCode, Param, Post, Put, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { BlueprintsService } from './blueprints.service.js';
import { ExamsService } from './exams.service.js';

/**
 * Blueprint ve sınava özgü uçlar — mock `blueprint.handlers.ts`, `exam.handlers.ts`.
 * Modülde CRUD controller'larından ÖNCE kaydedilir (özgül yollar önce).
 */

@Controller('blueprints')
export class BlueprintsController {
  constructor(private readonly blueprints: BlueprintsService) {}

  @Get(':id/detail')
  @RequirePermissions('blueprint:read')
  detail(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.blueprints.detail(caller, id);
  }
}

@Controller('exams')
export class ExamsController {
  constructor(private readonly exams: ExamsService) {}

  @Get(':id/detail')
  @RequirePermissions('exam:read')
  detail(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.exams.detail(caller, id);
  }

  @Get(':id/validate')
  @RequirePermissions('exam:read')
  validate(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.exams.constraints(caller, id);
  }

  /** Mock bu ucu 200 ile döndürür (yeni kayıt oluşmaz, var olan güncellenir). */
  @Post(':id/auto-select')
  @HttpCode(200)
  @RequirePermissions('exam:write')
  autoSelect(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.exams.autoSelect(caller, id, body);
  }

  @Put(':id/questions')
  @RequirePermissions('exam:write')
  setQuestions(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.exams.setQuestions(caller, id, body);
  }

  @Post(':id/duplicate')
  @RequirePermissions('exam:write')
  duplicate(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.exams.duplicate(caller, id, body, request);
  }
}
