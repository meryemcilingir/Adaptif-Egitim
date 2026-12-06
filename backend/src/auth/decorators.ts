import { ExecutionContext, SetMetadata, createParamDecorator } from '@nestjs/common';

import { AuthenticatedRequest, Caller } from './caller.js';
import { Permission } from './permissions.js';

export const IS_PUBLIC = 'auth:public';
export const REQUIRED_PERMISSIONS = 'auth:permissions';

export interface PermissionRequirement {
  readonly mode: 'all' | 'any';
  readonly permissions: readonly Permission[];
}

/**
 * Oturum zorunlu değil. Geçerli bir token gelirse yine çözülür ve
 * `@OptionalCaller()` ile okunabilir (ör. çıkış kaydı).
 */
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Verilen izinlerin HEPSİ zorunlu — yoksa 403 (mock: `requirePermission`). */
export const RequirePermissions = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, { mode: 'all', permissions } satisfies PermissionRequirement);

/** Verilenlerden EN AZ BİRİ zorunlu (mock: `requireAnyPermission`). */
export const RequireAnyPermission = (...permissions: Permission[]) =>
  SetMetadata(REQUIRED_PERMISSIONS, { mode: 'any', permissions } satisfies PermissionRequirement);

/** Korunan uçlarda oturumdaki kullanıcı. Guard boş bırakmaz. */
export const CurrentCaller = createParamDecorator(
  (_: unknown, context: ExecutionContext): Caller =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().caller!,
);

/** `@Public()` uçlarda: oturum varsa kullanıcı, yoksa `null`. */
export const OptionalCaller = createParamDecorator(
  (_: unknown, context: ExecutionContext): Caller | null =>
    context.switchToHttp().getRequest<AuthenticatedRequest>().caller ?? null,
);
