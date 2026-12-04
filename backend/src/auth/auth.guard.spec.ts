import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { ApiException } from '../common/errors/api-exception.js';
import { AuthGuard } from './auth.guard.js';
import { AuthenticatedRequest } from './caller.js';
import { IS_PUBLIC, PermissionRequirement, REQUIRED_PERMISSIONS } from './decorators.js';
import { FakeSystem, FakeUsers, fakeRequest, makeUser, tokenService } from './testing/auth-fakes.js';

const tokens = tokenService();

function setup(metadata: { public?: boolean; permissions?: PermissionRequirement } = {}, ...users: ReturnType<typeof makeUser>[]) {
  const reflector = {
    getAllAndOverride: (key: string) =>
      key === IS_PUBLIC ? metadata.public : key === REQUIRED_PERMISSIONS ? metadata.permissions : undefined,
  } as unknown as Reflector;

  const guard = new AuthGuard(
    reflector,
    tokens,
    new FakeUsers(...(users.length ? users : [makeUser()])) as never,
    new FakeSystem() as never,
  );

  const run = async (headers: Record<string, string>) => {
    const request = fakeRequest(headers) as AuthenticatedRequest;
    const context = {
      switchToHttp: () => ({ getRequest: () => request }),
      getHandler: () => undefined,
      getClass: () => undefined,
    } as unknown as ExecutionContext;
    const result = await guard.canActivate(context).catch((error: unknown) => error);
    return { result, caller: request.caller };
  };

  return { run };
}

const bearer = (role: 'INSTRUCTOR' | 'ASSESSMENT_SPECIALIST' = 'INSTRUCTOR', userId = 'usr_001') => ({
  Authorization: `Bearer ${tokens.issue(userId, role, new Date()).token}`,
});

describe('AuthGuard', () => {
  it('korumalı uçta jeton yoksa 401', async () => {
    const { result } = await setup().run({});
    expect((result as ApiException).getStatus()).toBe(401);
  });

  it('eski mock jetonunu (imzasız) kabul etmez', async () => {
    const { result } = await setup().run({ Authorization: 'Bearer mock.usr_001.PLATFORM_ADMIN' });
    expect((result as ApiException).getStatus()).toBe(401);
  });

  it('geçerli jetonla kullanıcıyı ve izinlerini çözer', async () => {
    const { result, caller } = await setup().run(bearer());
    expect(result).toBe(true);
    expect(caller?.role).toBe('INSTRUCTOR');
    expect(caller?.can('content:write')).toBe(true);
  });

  it('X-Active-Role başlığı yalnızca kullanıcının sahip olduğu rolse geçerlidir', async () => {
    const { run } = setup();
    expect((await run({ ...bearer(), 'X-Active-Role': 'ASSESSMENT_SPECIALIST' })).caller?.role).toBe(
      'ASSESSMENT_SPECIALIST',
    );
    expect((await run({ ...bearer(), 'X-Active-Role': 'PLATFORM_ADMIN' })).caller?.role).toBe('INSTRUCTOR');
  });

  it('askıya alınan hesabın jetonu anında geçersizleşir', async () => {
    const { result } = await setup({}, makeUser({ state: 'SUSPENDED' })).run(bearer());
    expect((result as ApiException).getStatus()).toBe(401);
  });

  it('gerekli izin yoksa 403 ve izin adı', async () => {
    const { result } = await setup({ permissions: { mode: 'all', permissions: ['admin:manage'] } }).run(bearer());
    expect((result as ApiException).getStatus()).toBe(403);
    expect((result as ApiException).details).toEqual({ permission: 'admin:manage' });
  });

  it('"any" modunda izinlerden biri yeterli', async () => {
    const { result } = await setup({
      permissions: { mode: 'any', permissions: ['admin:manage', 'content:write'] },
    }).run(bearer());
    expect(result).toBe(true);
  });

  it('herkese açık uçta jetonsuz geçer, jeton varsa yine çözer', async () => {
    const { run } = setup({ public: true });
    expect((await run({})).result).toBe(true);
    expect((await run(bearer())).caller?.userId).toBe('usr_001');
  });
});
