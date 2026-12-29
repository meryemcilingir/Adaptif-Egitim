import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { OutcomesService } from './outcomes.service.js';

/**
 * Kazanım grafiği ve önkoşul uçları.
 *
 * Bu controller modülde CRUD controller'ından ÖNCE kaydedilir: `/outcomes/graph`
 * gibi özgül yollar `/outcomes/:id` kalıbına takılmasın (mock router'daki sıra kuralı).
 */
@Controller('outcomes')
export class OutcomeGraphController {
  constructor(private readonly outcomes: OutcomesService) {}

  @Get('graph')
  @RequirePermissions('outcome:read')
  graph(@CurrentCaller() caller: Caller, @Query('courseId') courseId?: string) {
    return this.outcomes.graph(caller, courseId || null);
  }

  @Post('graph/validate')
  @HttpCode(200)
  @RequirePermissions('outcome:read')
  validate(@Body() body: unknown) {
    return this.outcomes.validateGraph(body);
  }

  @Get(':id/prerequisites')
  @RequirePermissions('outcome:read')
  prerequisites(@Param('id') id: string) {
    return this.outcomes.prerequisites(id);
  }

  @Put(':id/prerequisites')
  @RequirePermissions('outcome:write')
  setPrerequisites(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.outcomes.setPrerequisites(caller, id, body, request);
  }
}
