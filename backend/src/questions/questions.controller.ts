import { Body, Controller, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { QuestionsService } from './questions.service.js';

/**
 * Soruya özgü uçlar — mock `question.handlers.ts` ile aynı yol, izin ve durum kodları.
 *
 * Modülde CRUD controller'ından ÖNCE kaydedilir: `bulk`, `export`,
 * `import/preview` gibi özgül yollar `/questions/:id` kalıbına takılmasın.
 */
@Controller('questions')
export class QuestionsController {
  constructor(private readonly questions: QuestionsService) {}

  /* ── Toplu işlemler, dışa/içe aktarma ────────────────────────────────── */

  @Post('bulk')
  @HttpCode(200)
  @RequirePermissions('question:write')
  bulk(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.questions.bulk(caller, body, request);
  }

  @Post('export')
  @HttpCode(200)
  @RequirePermissions('question:read')
  export(@CurrentCaller() caller: Caller, @Body() body: unknown) {
    return this.questions.export(caller, body);
  }

  @Post('import/preview')
  @HttpCode(200)
  @RequirePermissions('question:write')
  importPreview(@Body() body: unknown) {
    return this.questions.importPreview(body);
  }

  /* ── Detay ve versiyonlar ────────────────────────────────────────────── */

  @Get(':id/detail')
  @RequirePermissions('question:read')
  detail(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.questions.detail(caller, id);
  }

  @Get(':id/versions/compare')
  @RequirePermissions('question:read')
  compare(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Query('from') from: string,
    @Query('to') to: string,
  ) {
    return this.questions.compareVersions(caller, id, Number(from), Number(to));
  }

  @Get(':id/versions')
  @RequirePermissions('question:read')
  versions(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.questions.versions(caller, id);
  }

  @Post(':id/versions')
  @RequirePermissions('question:write')
  createVersion(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.questions.createVersion(caller, id, body, request);
  }

  /* ── Kopyala, favori, yumuşak silme ──────────────────────────────────── */

  @Post(':id/duplicate')
  @RequirePermissions('question:write')
  duplicate(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.questions.duplicate(caller, id, request);
  }

  @Put(':id/favorite')
  @RequirePermissions('question:read')
  favorite(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.questions.setFavorite(caller, id, body);
  }

  @Post(':id/soft-delete')
  @HttpCode(200)
  @RequirePermissions('question:write')
  softDelete(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.questions.softDelete(caller, id, request);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @RequirePermissions('question:write')
  restore(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.questions.restore(caller, id, request);
  }

  /* ── İnceleme akışı ──────────────────────────────────────────────────── */

  @Post(':id/submit-review')
  @HttpCode(200)
  @RequirePermissions('question:write')
  submitReview(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.questions.submitReview(caller, id, body, request);
  }

  @Post(':id/resubmit-review')
  @HttpCode(200)
  @RequirePermissions('question:write')
  resubmitReview(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.questions.resubmitReview(caller, id, body, request);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @RequirePermissions('question:publish')
  approve(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.questions.approve(caller, id, body, request);
  }

  @Post(':id/request-revision')
  @HttpCode(200)
  @RequirePermissions('question:publish')
  requestRevision(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.questions.requestRevision(caller, id, body, request);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @RequirePermissions('question:publish')
  reject(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown, @Req() request: Request) {
    return this.questions.reject(caller, id, body, request);
  }

  @Post(':id/comments')
  @RequirePermissions('question:read')
  comment(@CurrentCaller() caller: Caller, @Param('id') id: string, @Body() body: unknown) {
    return this.questions.addComment(caller, id, body);
  }
}
