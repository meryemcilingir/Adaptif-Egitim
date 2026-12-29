import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { AdminController, UsersAdminController } from '../../admin/admin.module.js';
import { HttpError } from '../errors/api-exception.js';
import { DemoMode, DemoModeGuard, isDemoAccountEmail } from './demo-mode.js';

/** Veritabanı yerine iki küçük tablo: kullanıcı e-postaları ve rol tanımları. */
function fakePrisma() {
  const users: Record<string, { email: string }> = {
    usr_demo_admin: { email: 'admin@adaptif.dev' },
    usr_demo_student: { email: 'student@adaptif.dev' },
    usr_other: { email: 'elif.yilmaz@adaptif.dev' },
  };
  const roles: Record<string, { system: boolean }> = {
    rol_student: { system: true },
    rol_custom: { system: false },
  };
  return {
    user: { findUnique: async ({ where }: { where: { id: string } }) => users[where.id] ?? null },
    roleDefinition: {
      findUnique: async ({ where }: { where: { id: string } }) => roles[where.id] ?? null,
    },
  };
}

function guard(enabled: boolean) {
  return new DemoModeGuard(new Reflector(), { enabled } as DemoMode, fakePrisma() as never);
}

function contextFor(handler: (...args: never[]) => unknown, id?: string): ExecutionContext {
  return {
    getHandler: () => handler,
    getClass: () => undefined,
    switchToHttp: () => ({ getRequest: () => ({ params: id ? { id } : {} }) }),
  } as unknown as ExecutionContext;
}

async function outcome(enabled: boolean, handler: (...args: never[]) => unknown, id?: string) {
  try {
    return await guard(enabled).canActivate(contextFor(handler, id));
  } catch (error) {
    return error;
  }
}

function expectDemoDisabled(result: unknown) {
  expect(result).toBeInstanceOf(HttpError);
  const error = result as HttpError;
  expect(error.status).toBe(403);
  expect(error.code).toBe('DEMO_DISABLED');
  expect(error.toBody()).toMatchObject({ code: 'DEMO_DISABLED', message: 'Disabled in the demo' });
}

const users = UsersAdminController.prototype;
const admin = AdminController.prototype;

/** İstenen engeller: [uç, demo hedefi, demo olmayan hedef (izinli)] */
const DEMO_USER_ACTIONS = [
  ['PUT /users/:id (profil, e-posta, roller, atamalar)', users.update],
  ['DELETE /users/:id', users.remove],
  ['POST /users/:id/reset-password', users.resetPassword],
  ['POST /users/:id/disable (askıya al)', users.disable],
  ['POST /users/:id/archive', users.archive],
  ['POST /users/:id/enable', users.enable],
  ['POST /users/:id/restore', users.restore],
  ['POST /users/:id/unlock', users.unlock],
] as const;

const SYSTEM_ROLE_ACTIONS = [
  ['PUT /admin/roles/:id', admin.updateRole],
  ['POST /admin/roles/:id/archive', admin.archiveRole],
] as const;

const ALWAYS_BLOCKED = [
  ['PUT /admin/settings', admin.updateSettings],
  ['POST /admin/notification-campaigns/:id/send', admin.sendCampaign],
] as const;

describe('DEMO_MODE kapalıyken', () => {
  it.each([...DEMO_USER_ACTIONS, ...SYSTEM_ROLE_ACTIONS, ...ALWAYS_BLOCKED])(
    '%s engellenmez',
    async (_, handler) => {
      expect(await outcome(false, handler, 'usr_demo_admin')).toBe(true);
      expect(await outcome(false, handler, 'rol_student')).toBe(true);
    },
  );
});

describe('DEMO_MODE açıkken', () => {
  it.each(DEMO_USER_ACTIONS)(
    '%s demo hesabında 403 DEMO_DISABLED, diğer hesapta serbest',
    async (_, handler) => {
      expectDemoDisabled(await outcome(true, handler, 'usr_demo_admin'));
      expectDemoDisabled(await outcome(true, handler, 'usr_demo_student'));
      expect(await outcome(true, handler, 'usr_other')).toBe(true);
    },
  );

  it.each(SYSTEM_ROLE_ACTIONS)(
    '%s sistem rolünde 403 DEMO_DISABLED, özel rolde serbest',
    async (_, handler) => {
      expectDemoDisabled(await outcome(true, handler, 'rol_student'));
      expect(await outcome(true, handler, 'rol_custom')).toBe(true);
    },
  );

  it.each(ALWAYS_BLOCKED)('%s her zaman 403 DEMO_DISABLED', async (_, handler) => {
    expectDemoDisabled(await outcome(true, handler, 'cmp_001'));
  });

  it.each([
    ['POST /users (yeni kullanıcı)', users.create],
    ['POST /admin/roles', admin.createRole],
    ['POST /admin/roles/:id/duplicate', admin.duplicateRole],
    ['POST /admin/terms', admin.createTerm],
    ['POST /admin/notification-campaigns (taslak)', admin.createCampaign],
  ])('%s olağan düzenleme olarak açık kalır', async (_, handler) => {
    expect(await outcome(true, handler as never, 'usr_demo_admin')).toBe(true);
  });
});

describe('demo hesapları', () => {
  it('altı demo e-postasını büyük/küçük harf ve boşluktan bağımsız tanır', () => {
    for (const email of ['student', 'instructor', 'specialist', 'manager', 'observer', 'admin']) {
      expect(isDemoAccountEmail(`${email}@adaptif.dev`)).toBe(true);
    }
    expect(isDemoAccountEmail(' Admin@Adaptif.dev ')).toBe(true);
    expect(isDemoAccountEmail('elif.yilmaz@adaptif.dev')).toBe(false);
    expect(isDemoAccountEmail(null)).toBe(false);
  });

  it('DemoMode yalnızca DEMO_MODE=true ile açılır', () => {
    const make = (value: unknown) => new DemoMode({ get: () => value } as never).enabled;
    expect(make('true')).toBe(true);
    expect(make('TRUE')).toBe(true);
    expect(make(undefined)).toBe(false);
    expect(make('false')).toBe(false);
    expect(make('1')).toBe(false);
  });
});

describe('kullanıcı kaydını değiştiren her uç', () => {
  /*
   * Kullanıcı kaydına yazan uçların tamamı UsersAdminController'dadır (toplu işlem,
   * CSV içe aktarma ya da grup üyeliği üzerinden kullanıcı değiştiren uç yoktur).
   * Yeni bir yazma ucu eklenirse bu test onu demo koruması olmadan bırakmaz.
   */
  it('oluşturma dışındaki tüm yazma uçları demo hesapları için engellidir', async () => {
    const writes = Object.getOwnPropertyNames(UsersAdminController.prototype).filter(
      (name) => !['constructor', 'list', 'detail', 'get', 'create', 'lifecycle'].includes(name),
    );
    expect(writes.sort()).toEqual(
      [
        'archive',
        'disable',
        'enable',
        'remove',
        'resetPassword',
        'restore',
        'unlock',
        'update',
      ].sort(),
    );
    for (const name of writes) {
      const handler = (
        UsersAdminController.prototype as unknown as Record<string, (...args: never[]) => unknown>
      )[name]!;
      expectDemoDisabled(await outcome(true, handler, 'usr_demo_admin'));
    }
  });
});
