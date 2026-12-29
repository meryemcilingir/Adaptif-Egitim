import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Post,
  Put,
  Req,
  type Type,
} from '@nestjs/common';
import type { Request } from 'express';

import type { PageRequest } from '../../shared/core/api/page-request.js';
import type { Caller } from '../../auth/caller.js';
import { CurrentCaller, RequirePermissions } from '../../auth/decorators.js';
import type { Permission } from '../../auth/permissions.js';
import { Page } from './page-query.js';
import type { CrudService, StatefulEntity } from './crud.service.js';

export interface CrudPermissions {
  readonly read: Permission;
  readonly write: Permission;
  readonly publish: Permission;
}

/**
 * Ortak CRUD + yayın akışı uçlarını üreten controller fabrikası
 * (mock `createCrudHandlers`'ın yol/izin tablosu):
 *
 *   GET    /path               read     liste (sayfalı)
 *   GET    /path/:id           read     detay
 *   POST   /path               write    oluştur (201)
 *   PUT    /path/:id           write    güncelle
 *   DELETE /path/:id           write    sil (204)
 *   POST   /path/:id/transition publish durum geçişi
 */
export function createCrudController<T extends StatefulEntity>(
  path: string,
  permissions: CrudPermissions,
  serviceType: Type<{ readonly crud: CrudService<T> }>,
): Type<unknown> {
  @Controller(path)
  class GeneratedCrudController {
    constructor(@Inject(serviceType) private readonly service: { readonly crud: CrudService<T> }) {}

    @Get()
    @RequirePermissions(permissions.read)
    list(@CurrentCaller() caller: Caller, @Page() page: PageRequest) {
      return this.service.crud.list(caller, page);
    }

    @Get(':id')
    @RequirePermissions(permissions.read)
    get(@CurrentCaller() caller: Caller, @Param('id') id: string) {
      return this.service.crud.get(caller, id);
    }

    @Post()
    @RequirePermissions(permissions.write)
    create(@CurrentCaller() caller: Caller, @Body() body: unknown, @Req() request: Request) {
      return this.service.crud.create(caller, body, request);
    }

    @Put(':id')
    @RequirePermissions(permissions.write)
    update(
      @CurrentCaller() caller: Caller,
      @Param('id') id: string,
      @Body() body: unknown,
      @Req() request: Request,
    ) {
      return this.service.crud.update(caller, id, body, request);
    }

    @Delete(':id')
    @HttpCode(204)
    @RequirePermissions(permissions.write)
    remove(@CurrentCaller() caller: Caller, @Param('id') id: string, @Req() request: Request) {
      return this.service.crud.remove(caller, id, request);
    }

    @Post(':id/transition')
    @HttpCode(200)
    @RequirePermissions(permissions.publish)
    transition(
      @CurrentCaller() caller: Caller,
      @Param('id') id: string,
      @Body() body: unknown,
      @Req() request: Request,
    ) {
      return this.service.crud.transition(caller, id, body, request);
    }
  }

  Object.defineProperty(GeneratedCrudController, 'name', {
    value: `${serviceType.name.replace(/Service$/, '')}Controller`,
  });

  return GeneratedCrudController;
}
