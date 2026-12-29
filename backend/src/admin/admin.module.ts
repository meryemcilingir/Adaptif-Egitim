import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Module,
  Param,
  Post,
  Put,
  Query,
  Req,
} from '@nestjs/common';
import type { Request } from 'express';

import type { PageRequest } from '../shared/core/api/page-request.js';
import { AnalyticsModule } from '../analytics/analytics.module.js';
import type { Caller } from '../auth/caller.js';
import { CurrentCaller, RequireAnyPermission, RequirePermissions } from '../auth/decorators.js';
import { Page } from '../common/crud/page-query.js';
import { AdminReadsService } from './admin-reads.service.js';
import { CampaignsService } from './campaigns.service.js';
import { RolesAdminService } from './roles-admin.service.js';
import { TermsSettingsService } from './terms-settings.service.js';
import { UsersAdminService, type LifecycleAction } from './users-admin.service.js';
import { DemoBlocked } from '../common/demo/demo-mode.js';

/* ── Kullanıcılar ───────────────────────────────────────────────────────── */

@Controller('users')
@RequirePermissions('admin:manage')
export class UsersAdminController {
  constructor(private readonly users: UsersAdminService) {}

  @Get()
  list(@Page() page: PageRequest) {
    return this.users.list(page);
  }

  @Get(':id/detail')
  detail(@Param('id') id: string) {
    return this.users.detail(id);
  }

  @Get(':id')
  get(@Param('id') id: string) {
    return this.users.get(id);
  }

  @Post()
  create(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.users.create(caller, body, request);
  }

  @Put(':id')
  @DemoBlocked('demo-user')
  update(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.users.update(caller, id, body, request);
  }

  @Delete(':id')
  @HttpCode(204)
  @DemoBlocked('demo-user')
  remove(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.users.remove(caller, id, body, request);
  }

  @Post(':id/reset-password')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  resetPassword(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.users.resetPassword(caller, id, body, request);
  }

  @Post(':id/unlock')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  unlock(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.users.unlock(caller, id, body, request);
  }

  /* Yaşam döngüsü: dört uç, tek servis yolu (aynı kurallar). */

  @Post(':id/disable')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  disable(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.lifecycle(caller, id, 'disable', body, request);
  }

  @Post(':id/enable')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  enable(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.lifecycle(caller, id, 'enable', body, request);
  }

  @Post(':id/archive')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  archive(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.lifecycle(caller, id, 'archive', body, request);
  }

  @Post(':id/restore')
  @HttpCode(200)
  @DemoBlocked('demo-user')
  restore(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.lifecycle(caller, id, 'restore', body, request);
  }

  private lifecycle(
    caller: Caller,
    id: string,
    action: LifecycleAction,
    body: unknown,
    request: Request,
  ) {
    return this.users.lifecycle(caller, id, action, body, request);
  }
}

/* ── Roller, dönemler, ayarlar, kampanyalar, genel bakış ────────────────── */

@Controller('admin')
export class AdminController {
  constructor(
    private readonly roles: RolesAdminService,
    private readonly config: TermsSettingsService,
    private readonly campaigns: CampaignsService,
    private readonly reads: AdminReadsService,
  ) {}

  @Get('roles')
  @RequirePermissions('admin:manage')
  listRoles() {
    return this.roles.list();
  }

  @Post('roles')
  @RequirePermissions('admin:manage')
  createRole(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.roles.create(caller, body, request);
  }

  @Put('roles/:id')
  @RequirePermissions('admin:manage')
  @DemoBlocked('system-role')
  updateRole(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.roles.update(caller, id, body, request);
  }

  @Post('roles/:id/duplicate')
  @RequirePermissions('admin:manage')
  duplicateRole(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.roles.duplicate(caller, id, request);
  }

  @Post('roles/:id/archive')
  @HttpCode(200)
  @RequirePermissions('admin:manage')
  @DemoBlocked('system-role')
  archiveRole(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.roles.toggleArchive(caller, id, request);
  }

  /** Program yöneticisi akademik takvimi salt okunur görür (`term:read`). */
  @Get('terms')
  @RequireAnyPermission('admin:manage', 'term:read')
  terms() {
    return this.config.terms();
  }

  @Post('terms')
  @RequirePermissions('admin:manage')
  createTerm(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.config.createTerm(caller, body, request);
  }

  @Put('terms/:id')
  @RequirePermissions('admin:manage')
  updateTerm(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.config.updateTerm(caller, id, body, request);
  }

  @Post('terms/:id/archive')
  @HttpCode(200)
  @RequirePermissions('admin:manage')
  archiveTerm(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.config.toggleTermArchive(caller, id, request);
  }

  @Get('settings')
  @RequirePermissions('admin:manage')
  settings() {
    return this.config.settings();
  }

  @Put('settings')
  @RequirePermissions('admin:manage')
  @DemoBlocked('always')
  updateSettings(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.config.updateSettings(caller, body, request);
  }

  @Get('notification-campaigns')
  @RequirePermissions('admin:manage')
  listCampaigns(@Page() page: PageRequest) {
    return this.campaigns.list(page);
  }

  @Post('notification-campaigns/preview')
  @HttpCode(200)
  @RequirePermissions('admin:manage')
  previewCampaign(@Body() body: unknown) {
    return this.campaigns.preview(body);
  }

  @Post('notification-campaigns')
  @RequirePermissions('admin:manage')
  createCampaign(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.campaigns.create(caller, body, request);
  }

  @Put('notification-campaigns/:id')
  @RequirePermissions('admin:manage')
  updateCampaign(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: Request,
  ) {
    return this.campaigns.update(caller, id, body, request);
  }

  @Post('notification-campaigns/:id/send')
  @HttpCode(200)
  @RequirePermissions('admin:manage')
  @DemoBlocked('always')
  sendCampaign(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
    return this.campaigns.send(caller, id, request);
  }

  @Delete('notification-campaigns/:id')
  @HttpCode(204)
  @RequirePermissions('admin:manage')
  deleteCampaign(
    @CurrentCaller() caller: Caller,
    @Param('id') id: string,
    @Req() request: Request,
  ) {
    return this.campaigns.remove(caller, id, request);
  }

  @Get('overview')
  @RequirePermissions('admin:manage')
  overview(@CurrentCaller() caller: Caller, @Req() request: Request) {
    return this.reads.overview(caller, request);
  }

  @Get('health')
  @RequirePermissions('admin:manage')
  health(@CurrentCaller() caller: Caller, @Req() request: Request) {
    return this.reads.overview(caller, request);
  }

  /** Genel arama: her grup kendi iznine göre açılır (ortak kod), sonuçlar kapsama daraltılır. */
  @Get('search')
  search(@CurrentCaller() caller: Caller, @Req() request: Request) {
    return this.reads.search(caller, request);
  }
}

/* ── Kişisel bildirimler ve denetim kaydı ───────────────────────────────── */

@Controller('notifications')
export class NotificationsController {
  constructor(private readonly reads: AdminReadsService) {}

  @Get()
  feed(@CurrentCaller() caller: Caller) {
    return this.reads.feed(caller);
  }

  @Post('read-all')
  @HttpCode(200)
  readAll(@CurrentCaller() caller: Caller) {
    return this.reads.readAll(caller);
  }

  @Post(':id/read')
  @HttpCode(200)
  read(@CurrentCaller() caller: Caller, @Param('id') id: string) {
    return this.reads.read(caller, id);
  }
}

@Controller('audit-events')
export class AuditEventsController {
  constructor(private readonly reads: AdminReadsService) {}

  @Get()
  @RequirePermissions('audit:read')
  list(@Page() page: PageRequest) {
    return this.reads.auditEvents(page);
  }

  @Get('timeline')
  @RequirePermissions('audit:read')
  timeline(@Query('limit') limit?: string, @Query('module') module?: string) {
    return this.reads.auditTimeline(limit, module);
  }

  /** Yalnızca istemci taraflı izinli olaylar (bkz. `CLIENT_AUDIT_ACTIONS`). */
  @Post()
  record(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
    return this.reads.recordClientEvent(caller, body, request);
  }
}

/** 8. adım — yönetim: kullanıcı, rol, dönem, ayarlar, kampanya, arama, bildirim, denetim kaydı. */
@Module({
  imports: [AnalyticsModule],
  controllers: [
    UsersAdminController,
    AdminController,
    NotificationsController,
    AuditEventsController,
  ],
  providers: [
    UsersAdminService,
    RolesAdminService,
    TermsSettingsService,
    CampaignsService,
    AdminReadsService,
  ],
})
export class AdminModule {}
