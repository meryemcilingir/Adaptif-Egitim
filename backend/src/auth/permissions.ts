/**
 * Rol, izin ve veri kapsamı sözleşmesi.
 *
 * Matris frontend'den gelir (`src/shared/core/auth/permission.model.ts`,
 * `npm run sync:shared` ile üretilir): iki taraf aynı dosyayı kullanır.
 * Burada yalnızca veritabanı satırlarıyla çalışan sunucu yardımcıları var.
 *
 * Varsayılan matris TOHUM ve yedektir; çalışma zamanında doğruluk kaynağı
 * `role_definitions` tablosudur.
 */
import {
  PERMISSIONS,
  ROLES,
  ROLE_PERMISSIONS,
  type Permission,
  type Role,
} from '../shared/core/auth/permission.model.js';

export {
  DATA_SCOPES,
  PERMISSIONS,
  ROLES,
  ROLE_DATA_SCOPE,
  ROLE_PERMISSIONS,
  widestScope,
  type DataScope,
  type Permission,
  type Role,
} from '../shared/core/auth/permission.model.js';

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export interface RoleDefinitionLike {
  readonly key: string;
  readonly permissions: readonly string[];
  readonly archivedAt: Date | string | null;
}

/**
 * Kullanıcının izinleri rol TANIMLARINDAN hesaplanır (frontend
 * `permissionsFromDefinitions` ile aynı kural, veritabanı satırı için).
 *
 * Tanım bulunamaz ya da arşivlenmişse derleme zamanı varsayılana düşülür:
 * kullanıcı izinsiz kalmaz. Tanımda bilinmeyen bir izin varsa yok sayılır.
 */
export function permissionsFromDefinitions(
  roles: readonly Role[],
  definitions: readonly RoleDefinitionLike[],
): readonly Permission[] {
  const byKey = new Map(definitions.map((definition) => [definition.key, definition]));
  const known = new Set<string>(PERMISSIONS);

  return [
    ...new Set(
      roles.flatMap((role) => {
        const definition = byKey.get(role);
        return definition && definition.archivedAt === null
          ? (definition.permissions.filter((permission) => known.has(permission)) as Permission[])
          : ROLE_PERMISSIONS[role];
      }),
    ),
  ];
}
