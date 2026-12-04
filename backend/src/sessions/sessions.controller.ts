import { Body, Controller, Get, HttpCode, Param, Post, Put, Res } from '@nestjs/common';
import type { Response } from 'express';

import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../auth/decorators.js';
import { SessionsService } from './sessions.service.js';

/**
 * Sınav oturumu uçları — mock `session.handlers.ts`.
 *
 * Oturum içi uçlar (`sessions/:token/...`) için ayrı izin istenmez: oturum
 * yalnızca sahibine açıktır (servis denetler) ve oturumu yalnızca
 * `session:start` yetkisi olan açabilir.
 */
@Controller()
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @Get('exams/:id/waiting-room')
  @RequirePermissions('exam:read')
  waitingRoom(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.sessions.waitingRoom(caller, id);
  }

  /**
   * Mock `exam:read` istiyordu: sınava erişebilen her rol (ör. program
   * yöneticisi) oturum açabiliyordu. Oturum açmak öğrenci yetkisidir.
   * Yarım kalan oturum dönerse 200, yenisi açılırsa 201 (mock ile aynı).
   */
  @Post('exams/:id/session')
  @RequirePermissions('session:start')
  async start(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    const { created, view } = await this.sessions.start(caller, id);
    response.status(created ? 201 : 200);
    return view;
  }

  @Get('sessions/:token')
  get(@CurrentCaller() caller: Caller, @Param('token') token: string) {
    return this.sessions.get(caller, token);
  }

  @Put('sessions/:token/answers')
  saveAnswer(@CurrentCaller() caller: Caller, @Param('token') token: string, @Body() body: unknown) {
    return this.sessions.saveAnswer(caller, token, body);
  }

  @Put('sessions/:token/flag')
  flag(@CurrentCaller() caller: Caller, @Param('token') token: string, @Body() body: unknown) {
    return this.sessions.flag(caller, token, body);
  }

  @Post('sessions/:token/heartbeat')
  @HttpCode(200)
  heartbeat(@CurrentCaller() caller: Caller, @Param('token') token: string, @Body() body: unknown) {
    return this.sessions.heartbeat(caller, token, body);
  }

  @Put('sessions/:token/position')
  position(@CurrentCaller() caller: Caller, @Param('token') token: string, @Body() body: unknown) {
    return this.sessions.position(caller, token, body);
  }

  @Post('sessions/:token/submit')
  submit(@CurrentCaller() caller: Caller, @Param('token') token: string, @Body() body: unknown) {
    return this.sessions.submit(caller, token, body);
  }

  @Get('my/exam-history')
  history(@CurrentCaller() caller: Caller) {
    return this.sessions.history(caller);
  }
}
