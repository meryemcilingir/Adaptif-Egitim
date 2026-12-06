import type { Request } from 'express';

import { Permission, Role } from './permissions.js';

/**
 * İsteği yapan kullanıcı — mock'taki `MockCaller` ile aynı şekil.
 *
 * İzinler istemciden GELMEZ: token'daki kullanıcı için sunucudaki rol
 * tanımlarından hesaplanır. İstemci kendi iznini uyduramaz.
 */
export interface Caller {
  readonly userId: string;
  readonly role: Role;
  readonly permissions: readonly Permission[];
  readonly courseIds: readonly string[];
  readonly cohortIds: readonly string[];
  readonly programId: string | null;
  can(permission: Permission): boolean;
}

export function createCaller(input: Omit<Caller, 'can'>): Caller {
  return { ...input, can: (permission) => input.permissions.includes(permission) };
}

export interface AuthenticatedRequest extends Request {
  caller?: Caller;
}
