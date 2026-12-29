import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { PERMISSIONS, type Permission } from '../shared/core/auth/permission.model.js';
import {
  lockedPermissionsOf,
  validateRoleDefinition,
} from '../shared/core/auth/role-definition.js';
import type { AuditAction, AuditChange } from '../shared/core/observability/audit.model.js';
import type { RoleRow } from '../shared/features/administration/models/admin.model.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { newId } from '../catalog/field-validation.js';
import type { RoleDefinition as RoleRowDb } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

interface RoleBody {
  readonly name: string;
  readonly description: string;
  readonly permissions: readonly Permission[];
}

/**
 * Rol ve izin yönetimi — mock `role-admin.handlers.ts`.
 *
 * Oturum izinleri bu tablodan hesaplanır (`AuthGuard`). Bir değişiklik bir
 * sonraki istekte yürürlüğe girer. Sistem rolleri silinemez/arşivlenemez,
 * adları ve anahtarları değişmez; kilitli izinler (yöneticinin `admin:manage`
 * izni) kaldırılamaz — kurallar frontend'le ortak (`role-definition.ts`).
 */
@Injectable()
export class RolesAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async list(): Promise<RoleRow[]> {
    const [roles, counts] = await Promise.all([
      this.prisma.roleDefinition.findMany({ orderBy: { id: 'asc' } }),
      this.userCounts(),
    ]);
    return roles
      .map((role) => toRow(role, counts))
      .sort((a, b) => Number(b.system) - Number(a.system) || a.name.localeCompare(b.name, 'tr-TR'));
  }

  async create(caller: Caller, body: unknown, request: Request): Promise<RoleRow> {
    const input = readBody(body);
    await this.assertValid({ key: '', ...input }, null);

    const role = await this.prisma.roleDefinition.create({
      data: {
        id: newId('rol'),
        key: await this.keyFrom(input.name),
        name: input.name,
        description: input.description,
        permissions: [...input.permissions],
        // Elle oluşturulan roller sistem rolü değildir; arşivlenebilir.
        system: false,
      },
    });
    await this.writeAudit(caller, request, 'role.created', role, null, [
      {
        field: 'permissions',
        label: 'İzinler',
        oldValue: null,
        newValue: `${role.permissions.length} izin`,
      },
    ]);
    return toRow(role, await this.userCounts());
  }

  async update(caller: Caller, id: string, body: unknown, request: Request): Promise<RoleRow> {
    const existing = await this.find(id);
    const input = readBody(body);

    const expected = (body as { expectedVersion?: unknown } | null)?.expectedVersion;
    if (typeof expected === 'number' && expected !== existing.version) {
      throw conflict(
        tx(
          'server.errors.roles.conflict',
          'Bu rol siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    }
    await this.assertValid({ key: existing.key, ...input }, existing.id);

    // Sistem rolünün ADI değişmez (kodda ROLE_LABELS ile görünür); izinleri düzenlenebilir.
    const updated = await this.save(existing, {
      name: existing.system ? existing.name : input.name,
      description: input.description,
      permissions: [...input.permissions],
    });
    await this.writeAudit(caller, request, 'role.updated', updated, null, [
      {
        field: 'permissions',
        label: 'İzinler',
        oldValue: `${existing.permissions.length} izin`,
        newValue: `${updated.permissions.length} izin`,
      },
    ]);
    return toRow(updated, await this.userCounts());
  }

  async duplicate(caller: Caller, id: string, request: Request): Promise<RoleRow> {
    const source = await this.find(id);
    const name = await this.uniqueName(`${source.name} (kopya)`);

    const copy = await this.prisma.roleDefinition.create({
      data: {
        id: newId('rol'),
        key: await this.keyFrom(name),
        name,
        description: source.description,
        permissions: [...source.permissions],
        system: false,
      },
    });
    await this.writeAudit(caller, request, 'role.duplicated', copy, `Kaynak: ${source.name}`);
    return toRow(copy, await this.userCounts());
  }

  /** Arşivle / arşivden çıkar (aynı uç). Kullanıcısı olan rol arşivlenemez. */
  async toggleArchive(caller: Caller, id: string, request: Request): Promise<RoleRow> {
    const role = await this.find(id);
    if (role.system) {
      throw businessRule(
        tx(
          'server.errors.roles.systemArchive',
          'Sistem rolleri arşivlenemez. Bunlar guard ve veri kapsamı kurallarında doğrudan kullanılır.',
        ),
      );
    }

    const restoring = role.archivedAt !== null;
    const inUse = (await this.userCounts()).get(role.key) ?? 0;
    if (!restoring && inUse > 0) {
      throw businessRule(
        tx(
          'server.errors.roles.inUse',
          `Bu rol ${inUse} kullanıcıya atanmış. Önce kullanıcıların rollerini değiştirin.`,
          { inUse },
        ),
      );
    }

    const updated = await this.save(role, { archivedAt: restoring ? null : new Date() });
    await this.writeAudit(
      caller,
      request,
      restoring ? 'role.restored' : 'role.archived',
      updated,
      null,
    );
    return toRow(updated, await this.userCounts());
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async find(id: string): Promise<RoleRowDb> {
    const role = await this.prisma.roleDefinition.findUnique({ where: { id } });
    if (!role) throw notFound('Rol');
    return role;
  }

  private async save(role: RoleRowDb, data: Record<string, unknown>): Promise<RoleRowDb> {
    const { count } = await this.prisma.roleDefinition.updateMany({
      where: { id: role.id, version: role.version },
      data: { ...data, version: role.version + 1 },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.roles.conflict',
          'Bu rol siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    return this.find(role.id);
  }

  /** Kullanıcı sayısı SAKLANMAZ, her istekte sayılır. */
  private async userCounts(): Promise<Map<string, number>> {
    const users = await this.prisma.user.findMany({ select: { roles: true } });
    const counts = new Map<string, number>();
    for (const user of users)
      for (const role of user.roles) counts.set(role, (counts.get(role) ?? 0) + 1);
    return counts;
  }

  private async assertValid(
    body: RoleBody & { key: string },
    currentId: string | null,
  ): Promise<void> {
    const others = await this.prisma.roleDefinition.findMany({
      where: currentId ? { id: { not: currentId } } : {},
      select: { name: true },
    });

    const violations = validateRoleDefinition({
      key: body.key,
      name: body.name,
      description: body.description,
      permissions: body.permissions,
      existingNames: others.map((role) => role.name),
    });
    if (violations.length > 0) {
      throw validation(
        tx('server.errors.roles.invalid', 'Rol tanımı geçersiz.'),
        violations.map((violation) => ({ field: violation.field, message: violation.message })),
      );
    }
    // Kilitli izinler istemci göndermese bile korunur.
    if (
      lockedPermissionsOf(body.key).some((permission) => !body.permissions.includes(permission))
    ) {
      throw businessRule(
        tx('server.errors.roles.lockedPermissions', 'Bu rolden kaldırılamayacak izinler var.'),
      );
    }
  }

  /** Özel rol anahtarı — sistem rol anahtarlarıyla çakışmaz (`CUSTOM_` öneki). */
  private async keyFrom(name: string): Promise<string> {
    const base = name
      .toLocaleUpperCase('tr-TR')
      .replace(/[^A-Z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 30);
    const prefix = `CUSTOM_${base || 'ROL'}`;
    const taken = new Set(
      (await this.prisma.roleDefinition.findMany({ select: { key: true } })).map(
        (role) => role.key,
      ),
    );
    if (!taken.has(prefix)) return prefix;

    let index = 2;
    while (taken.has(`${prefix}_${index}`)) index += 1;
    return `${prefix}_${index}`;
  }

  private async uniqueName(candidate: string): Promise<string> {
    const taken = new Set(
      (await this.prisma.roleDefinition.findMany({ select: { name: true } })).map((role) =>
        role.name.toLocaleLowerCase('tr-TR'),
      ),
    );
    if (!taken.has(candidate.toLocaleLowerCase('tr-TR'))) return candidate;

    let index = 2;
    while (taken.has(`${candidate} ${index}`.toLocaleLowerCase('tr-TR'))) index += 1;
    return `${candidate} ${index}`;
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    role: RoleRowDb,
    reason: string | null,
    changes: readonly AuditChange[] = [],
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type: 'Role', id: role.id, label: role.name },
      reason,
      changes,
      request,
    });
  }
}

function readBody(body: unknown): RoleBody {
  const raw = (body ?? {}) as Partial<Record<keyof RoleBody, unknown>>;
  return {
    name: typeof raw.name === 'string' ? raw.name.trim() : '',
    description: typeof raw.description === 'string' ? raw.description.trim() : '',
    // Tanınmayan izinler sessizce atılır: istemci uydurma bir izin ekleyemez.
    permissions: (Array.isArray(raw.permissions) ? raw.permissions : []).filter(
      (permission): permission is Permission =>
        (PERMISSIONS as readonly unknown[]).includes(permission),
    ),
  };
}

function toRow(role: RoleRowDb, counts: Map<string, number>): RoleRow {
  return {
    id: role.id,
    key: role.key,
    name: role.name,
    description: role.description,
    permissions: role.permissions as Permission[],
    system: role.system,
    archivedAt: role.archivedAt?.toISOString() ?? null,
    userCount: counts.get(role.key) ?? 0,
    updatedAt: role.updatedAt.toISOString(),
    version: role.version,
  };
}
