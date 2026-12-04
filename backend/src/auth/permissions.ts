/**
 * Rol, izin ve veri kapsamı sözleşmesi.
 *
 * KAYNAK: `src/app/core/auth/permission.model.ts` ve `role-definition.ts`
 * (frontend). İki taraf aynı matrisi kullanmak ZORUNDADIR; frontend'de bir
 * izin değiştiğinde burası da güncellenir. (Ortak paket 9. adımda.)
 *
 * Varsayılan matris yalnızca TOHUM ve yedektir: çalışma zamanında doğruluk
 * kaynağı `role_definitions` tablosudur — yönetici bir rolün iznini
 * değiştirdiğinde etki oradan yayılır.
 */

export const ROLES = [
  'STUDENT',
  'INSTRUCTOR',
  'ASSESSMENT_SPECIALIST',
  'PROGRAM_MANAGER',
  'OBSERVER',
  'PLATFORM_ADMIN',
] as const;

export type Role = (typeof ROLES)[number];

export function isRole(value: unknown): value is Role {
  return typeof value === 'string' && (ROLES as readonly string[]).includes(value);
}

export const PERMISSIONS = [
  'course:read',
  'course:write',
  'course:publish',
  'outcome:read',
  'outcome:write',
  'outcome:map',
  'content:read',
  'content:write',
  'question:read',
  'question:write',
  'question:publish',
  'blueprint:read',
  'blueprint:write',
  'exam:read',
  'exam:write',
  'exam:publish',
  'session:start',
  'session:terminate',
  'attempt:read',
  'attempt:grade',
  'attempt:override',
  'rubric:write',
  'analytics:student',
  'analytics:cohort',
  'analytics:item',
  'audit:read',
  'admin:manage',
  'term:read',
] as const;

export type Permission = (typeof PERMISSIONS)[number];

export const ROLE_PERMISSIONS: Readonly<Record<Role, readonly Permission[]>> = {
  STUDENT: [
    'course:read',
    'outcome:read',
    'content:read',
    'exam:read',
    'session:start',
    'attempt:read',
    'analytics:student',
  ],
  INSTRUCTOR: [
    'course:read',
    'outcome:read',
    'content:read',
    'content:write',
    'question:read',
    'question:write',
    'exam:read',
    'attempt:read',
    'attempt:grade',
    'rubric:write',
    'analytics:student',
    'analytics:cohort',
  ],
  ASSESSMENT_SPECIALIST: [
    'course:read',
    'outcome:read',
    'question:read',
    'question:publish',
    'blueprint:read',
    'blueprint:write',
    'exam:read',
    'exam:write',
    'exam:publish',
    'attempt:read',
    'analytics:student',
    'analytics:cohort',
    'analytics:item',
  ],
  PROGRAM_MANAGER: [
    'course:read',
    'course:write',
    'course:publish',
    'outcome:read',
    'outcome:write',
    'outcome:map',
    'content:read',
    'content:write',
    'exam:read',
    'exam:publish',
    'session:terminate',
    'attempt:read',
    'attempt:override',
    'analytics:student',
    'analytics:cohort',
    'term:read',
  ],
  OBSERVER: [
    'course:read',
    'outcome:read',
    'content:read',
    'exam:read',
    'attempt:read',
    'analytics:student',
    'analytics:cohort',
  ],
  PLATFORM_ADMIN: ['analytics:student', 'audit:read', 'admin:manage'],
};

/** Genişten dara: global > program > course > cohort > own */
export const DATA_SCOPES = ['own', 'course', 'cohort', 'program', 'global'] as const;
export type DataScope = (typeof DATA_SCOPES)[number];

export const ROLE_DATA_SCOPE: Readonly<Record<Role, DataScope>> = {
  STUDENT: 'own',
  INSTRUCTOR: 'course',
  ASSESSMENT_SPECIALIST: 'program',
  PROGRAM_MANAGER: 'program',
  OBSERVER: 'cohort',
  PLATFORM_ADMIN: 'global',
};

/** Birden fazla rol varsa en geniş kapsam geçerlidir. */
export function widestScope(roles: readonly Role[]): DataScope {
  return roles.reduce<DataScope>((widest, role) => {
    const scope = ROLE_DATA_SCOPE[role];
    return DATA_SCOPES.indexOf(scope) > DATA_SCOPES.indexOf(widest) ? scope : widest;
  }, 'own');
}

export interface RoleDefinitionLike {
  readonly key: string;
  readonly permissions: readonly string[];
  readonly archivedAt: Date | string | null;
}

/**
 * Kullanıcının izinleri rol TANIMLARINDAN hesaplanır.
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
