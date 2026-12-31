import { forbidden } from '../common/errors/api-exception.js';
import { Caller } from './caller.js';
import { DataScope, ROLE_DATA_SCOPE } from './permissions.js';
import { tx } from '../shared/core/api/server-text.js';

/**
 * Veri kapsamı (PROJECT_RULES.md §6) — mock'taki `isWithinScope` ile birebir.
 * Liste uçları sorguyu bununla daraltır; yetkisiz kayıt istemciye hiç ulaşmaz.
 * 2. adımdan itibaren katalog/ölçme uçları kullanır.
 */
export interface ScopeTarget {
  readonly ownerId?: string | null;
  readonly courseId?: string | null;
  readonly cohortId?: string | null;
  readonly cohortIds?: readonly string[];
}

export function scopeOf(caller: Caller): DataScope {
  return ROLE_DATA_SCOPE[caller.role];
}

export function isWithinScope(caller: Caller, target: ScopeTarget): boolean {
  switch (scopeOf(caller)) {
    case 'global':
    case 'program':
      return true;

    case 'course':
      return (
        (target.courseId != null && caller.courseIds.includes(target.courseId)) ||
        target.ownerId === caller.userId
      );

    case 'cohort': {
      const cohorts = target.cohortIds ?? (target.cohortId ? [target.cohortId] : []);
      return cohorts.some((id) => caller.cohortIds.includes(id));
    }

    case 'own':
      return (
        target.ownerId === caller.userId ||
        (target.ownerId == null &&
          (target.courseId == null || caller.courseIds.includes(target.courseId)))
      );
  }
}

export function assertWithinScope(caller: Caller, target: ScopeTarget): void {
  if (!isWithinScope(caller, target)) {
    throw forbidden(tx('server.errors.scope.record', 'Bu kaydı görüntüleme kapsamınız dışında.'));
  }
}
