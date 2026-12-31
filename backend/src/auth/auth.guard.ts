import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';

import { forbidden, unauthorized } from '../common/errors/api-exception.js';
import { SystemService } from '../system/system.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthenticatedRequest, Caller, createCaller } from './caller.js';
import { IS_PUBLIC, PermissionRequirement, REQUIRED_PERMISSIONS } from './decorators.js';
import { Role, isRole, permissionsFromDefinitions } from './permissions.js';
import { TokenService } from './token.service.js';
import { tx } from '../shared/core/api/server-text.js';

/** Bu durumlardaki hesap geçerli bir jetonla bile istek yapamaz. */
const BLOCKED_STATES = new Set(['SUSPENDED', 'ARCHIVED']);

/**
 * Global guard — her istek buradan geçer.
 *
 *  1. Jeton doğrulanır, kullanıcı VERİTABANINDAN okunur (askıya alınan hesap anında düşer).
 *  2. Aktif rol: `X-Active-Role` başlığı (kullanıcı o role sahipse) → jetondaki rol → ilk rol.
 *     Mock ile aynı öncelik; frontend rol değiştirince başlığı günceller.
 *  3. İzinler rol tanımlarından hesaplanır.
 *  4. `@Public()` değilse oturum zorunlu (401); `@RequirePermissions` varsa izin zorunlu (403).
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly tokens: TokenService,
    private readonly users: UsersService,
    private readonly system: SystemService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const targets = [context.getHandler(), context.getClass()];

    request.caller = (await this.resolveCaller(request)) ?? undefined;

    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;

    const caller = request.caller;
    if (!caller) throw unauthorized();

    const requirement = this.reflector.getAllAndOverride<PermissionRequirement | undefined>(
      REQUIRED_PERMISSIONS,
      targets,
    );
    if (requirement) assertPermissions(caller, requirement);

    return true;
  }

  private async resolveCaller(request: AuthenticatedRequest): Promise<Caller | null> {
    const header = request.header('Authorization');
    if (!header?.startsWith('Bearer ')) return null;

    const payload = this.tokens.verify(header.slice('Bearer '.length).trim());
    if (!payload) return null;

    const user = await this.users.findById(payload.sub);
    if (!user || BLOCKED_STATES.has(user.state)) return null;

    const roles = user.roles as Role[];
    const requested = request.header('X-Active-Role');
    const role =
      [requested, payload.role].find(
        (candidate): candidate is Role => isRole(candidate) && roles.includes(candidate),
      ) ?? roles[0];
    if (!role) return null;

    const permissions = permissionsFromDefinitions([role], await this.system.roleDefinitions());

    return createCaller({
      userId: user.id,
      role,
      permissions,
      courseIds: user.courseIds,
      cohortIds: user.cohortIds,
      programId: user.programId,
    });
  }
}

function assertPermissions(caller: Caller, requirement: PermissionRequirement): void {
  const granted =
    requirement.mode === 'all'
      ? requirement.permissions.every((permission) => caller.can(permission))
      : requirement.permissions.some((permission) => caller.can(permission));

  if (!granted) {
    throw forbidden(
      tx('server.errors.permissionMissing', 'Bu işlem için gerekli izne sahip değilsiniz.'),
      {
        permission: requirement.permissions.join(', '),
      },
    );
  }
}
