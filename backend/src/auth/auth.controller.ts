import { Body, Controller, Get, HttpCode, Post, Req } from '@nestjs/common';
import type { Request } from 'express';

import { AuthService } from './auth.service.js';
import type { Caller } from './caller.js';
import { CurrentCaller, OptionalCaller, Public } from './decorators.js';
import { DemoMode } from '../common/demo/demo-mode.js';

/** `src/app/core/api/api-endpoints.ts → API.auth` */
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly demo: DemoMode,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  login(@Body() body: unknown, @Req() request: Request) {
    return this.auth.login(body, request);
  }

  @Get('session')
  session(@CurrentCaller() caller: Caller) {
    return this.auth.session(caller);
  }

  @Post('switch-role')
  @HttpCode(200)
  switchRole(@CurrentCaller() caller: Caller, @Body() body: unknown) {
    return this.auth.switchRole(caller, body);
  }

  /** Oturumu düşmüş istemci de çıkış yapabilmeli; bu yüzden herkese açık. */
  @Public()
  @Post('logout')
  @HttpCode(200)
  logout(@OptionalCaller() caller: Caller | null, @Req() request: Request) {
    return this.auth.logout(caller, request);
  }

  /** Sınav sayacının istemci saatinden bağımsız çalışması için (BR-07). */
  @Public()
  @Get('server-time')
  serverTime() {
    // `demoMode`: arayüz "bazı yönetim işlemleri kapalı" notunu gösterir.
    return { serverTime: new Date().toISOString(), demoMode: this.demo.enabled };
  }
}
