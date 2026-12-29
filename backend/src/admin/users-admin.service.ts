import { randomInt } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';

import { ROLES, type Role } from '../shared/core/auth/permission.model.js';
import type { AuditAction, AuditChange } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId, runQuery } from '../shared/core/api/mock/db/query-engine.js';
import type { PageRequest } from '../shared/core/api/page-request.js';
import {
  USER_LIMITS,
  type UserDetail,
  type UserDraft,
} from '../shared/features/administration/models/admin.model.js';
import type { User } from '../shared/features/adaptive-learning/models/user.model.js';
import { checkPassword } from '../shared/features/adaptive-learning/domain/system-settings.rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { newId } from '../catalog/field-validation.js';
import type { User as UserRow } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SystemService } from '../system/system.service.js';
import { tx, txEnum, txList, txLower } from '../shared/core/api/server-text.js';

/** Yaşam döngüsü eylemleri ve karşılık geldikleri durum değişikliği. */
export const LIFECYCLE = {
  disable: { state: 'SUSPENDED', action: 'user.disabled', label: 'Askıya alındı' },
  enable: { state: 'ACTIVE', action: 'user.enabled', label: 'Etkinleştirildi' },
  archive: { state: 'ARCHIVED', action: 'user.archived', label: 'Arşivlendi' },
  restore: { state: 'ACTIVE', action: 'user.restored', label: 'Arşivden çıkarıldı' },
} as const;
export type LifecycleAction = keyof typeof LIFECYCLE;

/**
 * Kullanıcı yönetimi — mock `user-admin.handlers.ts`.
 *
 * Parola özeti yanıta ASLA konmaz: her kayıt `toPublicUser` ile döner.
 *
 * Mock'tan farklar (güvenlik):
 *  · Geçici parola kriptografik rastgele üretilir ve yalnızca bcrypt özeti
 *    saklanır (mock `Math.random` ile tahmin edilebilir bir kalıp üretip DÜZ METİN saklıyordu).
 *  · "Son platform yöneticisi" kuralı rol DÜZENLEMEDE de uygulanır: tek yönetici
 *    kendi yönetici rolünü kaldırıp sistemi kilitleyemez (mock yalnızca askıya
 *    alma/silmede denetliyordu). Kişi kendi yönetici rolünü de kaldıramaz.
 *  · Kalıcı silme, kullanıcıya bağlı kayıt (ders, içerik, program, deneme) varsa
 *    reddedilir ve arşivleme önerilir; mock sahipsiz kayıt bırakıyordu.
 */
@Injectable()
export class UsersAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly system: SystemService,
    private readonly audit: AuditService,
  ) {}

  async list(page: PageRequest) {
    const users = (await this.prisma.user.findMany({ orderBy: { id: 'asc' } })).map(toPublicUser);
    return runQuery(users, page, {
      searchable: (user: User) => [
        user.fullName,
        user.email,
        user.username,
        user.department,
        user.title,
      ],
      filters: {
        role: includesId<User>((user) => user.roles),
        state: inList<User>((user) => user.state),
        programId: equals<User>((user) => user.programId),
        department: inList<User>((user) => user.department),
      },
      defaultSort: { field: 'fullName', direction: 'asc' },
    });
  }

  async get(id: string): Promise<User> {
    return toPublicUser(await this.find(id));
  }

  async create(caller: Caller, body: unknown, request: Request): Promise<User> {
    const draft = readDraft(body);
    await this.assertUniqueIdentity(draft, null);
    const settings = await this.system.settings();

    const row = await this.prisma.user.create({
      data: {
        id: newId('usr'),
        ...draft,
        roles: [...draft.roles],
        courseIds: [...draft.courseIds],
        cohortIds: [...draft.cohortIds],
        avatarUrl: null,
        // Hesap sahibi ilk girişini yapana kadar "davet edildi" (kullanıcı raporları şişmesin).
        state: 'INVITED',
        failedLoginCount: 0,
        // Geçici parola üretilir ama YANITTA DÖNMEZ: yönetici "parola sıfırla" ile alır.
        passwordHash: await bcrypt.hash(temporaryPassword(settings.passwordMinLength), 10),
      },
    });

    const user = toPublicUser(row);
    await this.writeAudit(caller, request, 'user.created', user, null, [
      { field: 'email', label: 'E-posta', oldValue: null, newValue: user.email },
      { field: 'roles', label: 'Roller', oldValue: null, newValue: user.roles.join(', ') },
    ]);
    return user;
  }

  async update(caller: Caller, id: string, body: unknown, request: Request): Promise<User> {
    const existing = await this.find(id);
    const draft = readDraft(body);

    const expected = (body as { expectedVersion?: unknown } | null)?.expectedVersion;
    if (typeof expected === 'number' && expected !== existing.version) {
      throw conflict(
        tx(
          'server.errors.users.conflictEdit',
          'Bu kullanıcı siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    }
    await this.assertUniqueIdentity(draft, existing.id);

    // Yönetici rolü kaldırılıyorsa: kendisi olamaz ve sistemde başka etkin yönetici kalmalı.
    const losesAdmin =
      existing.roles.includes('PLATFORM_ADMIN') && !draft.roles.includes('PLATFORM_ADMIN');
    if (losesAdmin) {
      if (existing.id === caller.userId)
        throw businessRule(
          tx('server.errors.users.ownAdminRole', 'Kendi yönetici rolünüzü kaldıramazsınız.'),
        );
      await this.assertNotLastAdmin(existing);
    }

    const { count } = await this.prisma.user.updateMany({
      where: { id: existing.id, version: existing.version },
      data: {
        ...draft,
        roles: [...draft.roles],
        courseIds: [...draft.courseIds],
        cohortIds: [...draft.cohortIds],
        version: existing.version + 1,
      },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.users.conflictEdit',
          'Bu kullanıcı siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );

    const before = toPublicUser(existing);
    const updated = await this.get(existing.id);
    const changes = diffUser(before, updated);
    await this.writeAudit(caller, request, 'user.updated', updated, null, changes);

    // Rol değişikliği ayrı bir kayıt üretir: yetki değişimi denetimde aranan olaydır.
    const roleChanges = changes.filter((change) => change.field === 'roles');
    if (roleChanges.length > 0) {
      await this.writeAudit(caller, request, 'user.roles_changed', updated, null, roleChanges);
    }
    return updated;
  }

  async remove(caller: Caller, id: string, body: unknown, request: Request): Promise<void> {
    const user = await this.find(id);
    if (user.id === caller.userId)
      throw businessRule(tx('server.errors.users.deleteSelf', 'Kendi hesabınızı silemezsiniz.'));
    await this.assertNotLastAdmin(user);

    const [courses, contents, programs, attempts] = await Promise.all([
      this.prisma.course.count({ where: { instructorId: id } }),
      this.prisma.contentItem.count({ where: { authorId: id } }),
      this.prisma.program.count({ where: { coordinatorId: id } }),
      this.prisma.attempt.count({ where: { studentId: id } }),
    ]);
    // Her kayıt türü ayrı bir kodla gider (sayıyla); arayüz listeyi etkin dilde kurar.
    const linked = [
      courses && tx('server.users.linked.courses', `${courses} ders`, { count: courses }),
      contents && tx('server.users.linked.contents', `${contents} içerik`, { count: contents }),
      programs && tx('server.users.linked.programs', `${programs} program`, { count: programs }),
      attempts &&
        tx('server.users.linked.attempts', `${attempts} sınav denemesi`, { count: attempts }),
    ].filter((item): item is string => Boolean(item));
    if (linked.length > 0) {
      throw businessRule(
        tx(
          'server.errors.users.linkedRecords',
          `Bu kullanıcıya bağlı kayıtlar var (${linked.join(', ')}). Geçmiş veri kopmasın diye silmek yerine arşivleyin.`,
          { linked: txList(linked) },
        ),
        { courses, contents, programs, attempts },
      );
    }

    await this.prisma.user.delete({ where: { id } });
    await this.writeAudit(caller, request, 'user.deleted', toPublicUser(user), reasonOf(body));
  }

  async lifecycle(
    caller: Caller,
    id: string,
    action: LifecycleAction,
    body: unknown,
    request: Request,
  ): Promise<User> {
    const user = await this.find(id);
    const rule = LIFECYCLE[action];

    if (user.id === caller.userId)
      throw businessRule(
        tx('server.errors.users.ownState', 'Kendi hesabınızın durumunu değiştiremezsiniz.'),
      );
    if (user.state === rule.state) {
      throw businessRule(
        tx(
          'server.errors.users.alreadyInState',
          `Kullanıcı zaten "${rule.label.toLocaleLowerCase('tr-TR')}" durumunda.`,
          { state: txLower(txEnum('enums.userState', rule.state, rule.label)) },
        ),
      );
    }
    // Son platform yöneticisi askıya alınamaz/arşivlenemez — sistem dışarıdan kilitlenirdi.
    if (rule.state !== 'ACTIVE') await this.assertNotLastAdmin(user);

    const updated = await this.save(user, {
      state: rule.state,
      archivedAt: rule.state === 'ARCHIVED' ? new Date() : null,
    });
    await this.writeAudit(caller, request, rule.action, updated, reasonOf(body), [
      { field: 'state', label: 'Durum', oldValue: user.state, newValue: rule.state },
    ]);
    return updated;
  }

  /**
   * Parola sıfırlama. E-posta gönderimi yoktur: geçici parola BİR KEZ yanıtta
   * döner, yönetici kullanıcıya iletir. Veritabanına yalnızca özeti yazılır.
   */
  async resetPassword(caller: Caller, id: string, body: unknown, request: Request) {
    const user = await this.find(id);
    const settings = await this.system.settings();
    const password = temporaryPassword(settings.passwordMinLength);

    const updated = await this.save(user, {
      passwordHash: await bcrypt.hash(password, 10),
      failedLoginCount: 0,
    });
    await this.writeAudit(caller, request, 'user.password_reset', updated, reasonOf(body));

    return {
      temporaryPassword: password,
      note: tx(
        'server.users.resetPasswordNote',
        'Bu projede e-posta gönderimi yoktur; geçici parolayı kullanıcıya siz iletmelisiniz.',
      ),
    };
  }

  async unlock(caller: Caller, id: string, body: unknown, request: Request): Promise<User> {
    const user = await this.find(id);
    const settings = await this.system.settings();
    if (user.failedLoginCount < settings.loginAttempts)
      throw businessRule(tx('server.errors.users.notLocked', 'Bu hesap kilitli değil.'));

    const updated = await this.save(user, { failedLoginCount: 0 });
    await this.writeAudit(caller, request, 'user.unlocked', updated, reasonOf(body), [
      {
        field: 'failedLoginCount',
        label: 'Başarısız giriş',
        oldValue: String(user.failedLoginCount),
        newValue: '0',
      },
    ]);
    return updated;
  }

  /** Kullanıcı detayı: atamalar, etkinlik özeti, son girişler, bildirimler, denetim. */
  async detail(id: string): Promise<UserDetail> {
    const user = await this.find(id);
    const p = this.prisma;
    const [settings, program, courses, cohorts, attempts, progress, logins, notifications, audit] =
      await Promise.all([
        this.system.settings(),
        user.programId
          ? p.program.findUnique({ where: { id: user.programId }, select: { name: true } })
          : null,
        p.course.findMany({
          where: { id: { in: user.courseIds } },
          orderBy: { id: 'asc' },
          select: { id: true, code: true, name: true },
        }),
        p.cohort.findMany({
          where: { OR: [{ id: { in: user.cohortIds } }, { studentIds: { has: user.id } }] },
          orderBy: { id: 'asc' },
          select: { id: true, name: true },
        }),
        p.attempt.findMany({
          where: { studentId: id },
          select: { submittedAt: true, scorePercent: true },
        }),
        p.contentProgress.findMany({
          where: { studentId: id },
          select: { state: true, spentMinutes: true, lastAccessedAt: true },
        }),
        p.loginEvent.findMany({
          where: { userId: id },
          orderBy: [{ at: 'desc' }, { seq: 'asc' }],
          take: 20,
          omit: { seq: true },
        }),
        p.notification.findMany({
          where: { userId: id },
          orderBy: [{ createdAt: 'desc' }, { seq: 'asc' }],
          take: 20,
        }),
        p.auditEvent.findMany({
          where: { OR: [{ actorId: id }, { targetId: id }] },
          orderBy: [{ createdAt: 'desc' }, { seq: 'asc' }],
          take: 20,
          omit: { seq: true },
        }),
      ]);

    const lastActivity = [
      ...attempts.map((attempt) => attempt.submittedAt.toISOString()),
      ...progress.map((item) => item.lastAccessedAt?.toISOString()),
    ]
      .filter((value): value is string => typeof value === 'string')
      .sort()
      .at(-1);

    return {
      user: toPublicUser(user),
      assignments: {
        programName: program?.name ?? null,
        courses: courses.map((course) => ({
          id: course.id,
          label: `${course.code} · ${course.name}`,
        })),
        cohorts: cohorts.map((cohort) => ({ id: cohort.id, label: cohort.name })),
      },
      activity: {
        examAttempts: attempts.length,
        completedContents: progress.filter((item) => item.state === 'completed').length,
        studyMinutes: progress.reduce((total, item) => total + item.spentMinutes, 0),
        // Denemesi yoksa ortalama SIFIR değil YOKTUR.
        averageScorePercent:
          attempts.length === 0
            ? null
            : Math.round(
                attempts.reduce((total, attempt) => total + attempt.scorePercent, 0) /
                  attempts.length,
              ),
        lastActivityAt: lastActivity ?? null,
      },
      logins: logins.map((event) => ({ ...event, at: event.at.toISOString() })),
      notifications: notifications.map((item) => ({
        id: item.id,
        title: item.title,
        createdAt: item.createdAt.toISOString(),
        read: item.read,
      })),
      audit: audit.map((event) => ({
        ...event,
        action: event.action as AuditAction,
        changes: event.changes as unknown as AuditChange[],
        createdAt: event.createdAt.toISOString(),
      })),
      locked: user.failedLoginCount >= settings.loginAttempts,
    };
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async find(id: string): Promise<UserRow> {
    const user = await this.prisma.user.findUnique({ where: { id } });
    if (!user) throw notFound(tx('server.entities.user', 'Kullanıcı'));
    return user;
  }

  private async save(user: UserRow, data: Record<string, unknown>): Promise<User> {
    const { count } = await this.prisma.user.updateMany({
      where: { id: user.id, version: user.version },
      data: { ...data, version: user.version + 1 },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.users.conflictAction',
          'Bu kullanıcı siz işlem yaparken başkası tarafından değiştirildi.',
        ),
      );
    return this.get(user.id);
  }

  private async assertNotLastAdmin(user: UserRow): Promise<void> {
    if (!user.roles.includes('PLATFORM_ADMIN')) return;
    const remaining = await this.prisma.user.count({
      where: { id: { not: user.id }, roles: { has: 'PLATFORM_ADMIN' }, state: 'ACTIVE' },
    });
    if (remaining === 0) {
      throw businessRule(
        tx(
          'server.errors.users.lastAdmin',
          'Sistemdeki son platform yöneticisi devre dışı bırakılamaz. Önce başka bir yönetici atayın.',
        ),
      );
    }
  }

  private async assertUniqueIdentity(draft: UserDraft, currentId: string | null): Promise<void> {
    const notSelf = currentId ? { id: { not: currentId } } : {};
    const emailTaken = await this.prisma.user.count({
      where: { ...notSelf, email: { equals: draft.email, mode: 'insensitive' } },
    });
    if (emailTaken) {
      throw validation(tx('server.errors.users.emailTaken', 'Bu e-posta adresi kullanımda.'), [
        {
          field: 'email',
          message: tx(
            'server.errors.users.emailTakenField',
            'Bu e-posta adresi başka bir hesaba ait.',
          ),
        },
      ]);
    }
    const usernameTaken = await this.prisma.user.count({
      where: { ...notSelf, username: { equals: draft.username, mode: 'insensitive' } },
    });
    if (usernameTaken) {
      throw validation(tx('server.errors.users.usernameTaken', 'Bu kullanıcı adı kullanımda.'), [
        {
          field: 'username',
          message: tx(
            'server.errors.users.usernameTakenField',
            'Bu kullanıcı adı başka bir hesaba ait.',
          ),
        },
      ]);
    }
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    user: User,
    reason: string | null,
    changes: readonly AuditChange[] = [],
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type: 'User', id: user.id, label: user.fullName },
      reason,
      changes,
      request,
    });
  }
}

/** Parola özeti ve iç alanlar dışarı çıkmaz — tek çıkış noktası. */
export function toPublicUser(row: UserRow): User {
  const { passwordHash: _hash, ...rest } = row;
  return {
    ...rest,
    roles: rest.roles as Role[],
    primaryRole: rest.primaryRole as Role,
    state: rest.state as User['state'],
    lastLoginAt: rest.lastLoginAt?.toISOString() ?? null,
    archivedAt: rest.archivedAt?.toISOString() ?? null,
    createdAt: rest.createdAt.toISOString(),
    updatedAt: rest.updatedAt.toISOString(),
  };
}

function reasonOf(body: unknown): string | null {
  const reason = (body as { reason?: unknown } | null)?.reason;
  return typeof reason === 'string' && reason.trim() ? reason.trim() : null;
}

function readDraft(body: unknown): UserDraft {
  const raw = (body ?? {}) as Partial<Record<keyof UserDraft, unknown>>;
  const text = (value: unknown) => (typeof value === 'string' ? value.trim() : '');
  const list = (value: unknown) =>
    Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];

  const fullName = text(raw.fullName);
  const email = text(raw.email).toLowerCase();
  const username = text(raw.username).toLowerCase();
  const department = text(raw.department);
  const title = text(raw.title);
  const roles = list(raw.roles).filter((role): role is Role =>
    (ROLES as readonly string[]).includes(role),
  );
  const errors: { field: string; message: string }[] = [];

  if (fullName.length < USER_LIMITS.fullName.min || fullName.length > USER_LIMITS.fullName.max) {
    errors.push({
      field: 'fullName',
      message: tx(
        'server.errors.users.fullNameLength',
        `Ad soyad ${USER_LIMITS.fullName.min}-${USER_LIMITS.fullName.max} karakter olmalıdır.`,
        { min: USER_LIMITS.fullName.min, max: USER_LIMITS.fullName.max },
      ),
    });
  }
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email))
    errors.push({
      field: 'email',
      message: tx('server.errors.users.emailInvalid', 'Geçerli bir e-posta adresi girin.'),
    });
  if (username.length < USER_LIMITS.username.min || username.length > USER_LIMITS.username.max) {
    errors.push({
      field: 'username',
      message: tx(
        'server.errors.users.usernameLength',
        `Kullanıcı adı ${USER_LIMITS.username.min}-${USER_LIMITS.username.max} karakter olmalıdır.`,
        { min: USER_LIMITS.username.min, max: USER_LIMITS.username.max },
      ),
    });
  }
  if (department.length > USER_LIMITS.department.max)
    errors.push({
      field: 'department',
      message: tx('server.errors.users.departmentLong', 'Birim adı çok uzun.'),
    });
  if (roles.length === 0)
    errors.push({
      field: 'roles',
      message: tx('server.errors.users.roleRequired', 'En az bir rol seçilmelidir.'),
    });

  const requested = raw.primaryRole as Role | undefined;
  const primaryRole = requested && roles.includes(requested) ? requested : roles[0];
  if (!primaryRole)
    errors.push({
      field: 'primaryRole',
      message: tx(
        'server.errors.users.primaryRole',
        'Birincil rol, seçili roller arasından olmalıdır.',
      ),
    });

  if (errors.length > 0)
    throw validation(tx('server.errors.users.invalid', 'Kullanıcı bilgileri geçersiz.'), errors);

  return {
    fullName,
    email,
    username,
    department,
    title,
    roles,
    primaryRole: primaryRole!,
    programId: typeof raw.programId === 'string' && raw.programId ? raw.programId : null,
    courseIds: list(raw.courseIds),
    cohortIds: list(raw.cohortIds),
  };
}

function diffUser(before: User, after: User): AuditChange[] {
  const fields: readonly { field: keyof UserDraft; label: string }[] = [
    { field: 'fullName', label: 'Ad soyad' },
    { field: 'email', label: 'E-posta' },
    { field: 'username', label: 'Kullanıcı adı' },
    { field: 'department', label: 'Birim' },
    { field: 'title', label: 'Ünvan' },
    { field: 'primaryRole', label: 'Birincil rol' },
    { field: 'programId', label: 'Program' },
  ];
  const stringify = (value: unknown) =>
    value === null || value === undefined || value === '' ? null : String(value);

  const changes: AuditChange[] = fields
    .filter((entry) => before[entry.field] !== after[entry.field])
    .map((entry) => ({
      field: entry.field,
      label: entry.label,
      oldValue: stringify(before[entry.field]),
      newValue: stringify(after[entry.field]),
    }));

  if (before.roles.join(',') !== after.roles.join(',')) {
    changes.push({
      field: 'roles',
      label: 'Roller',
      oldValue: before.roles.join(', '),
      newValue: after.roles.join(', '),
    });
  }
  return changes;
}

/**
 * Geçici parola: kriptografik rastgele, politikaya UYAN (büyük harf, rakam,
 * küçük harf; en az politika uzunluğu ve 12 karakter).
 */
export function temporaryPassword(minLength: number): string {
  const sets = ['ABCDEFGHJKLMNPQRSTUVWXYZ', 'abcdefghijkmnpqrstuvwxyz', '23456789'];
  const all = sets.join('');
  const length = Math.max(minLength, 12);

  for (;;) {
    const chars = [
      ...sets.map((set) => set[randomInt(set.length)]!),
      ...Array.from({ length: length - sets.length }, () => all[randomInt(all.length)]!),
    ];
    // Karıştır (Fisher–Yates, kriptografik rastgele).
    for (let i = chars.length - 1; i > 0; i--) {
      const j = randomInt(i + 1);
      [chars[i], chars[j]] = [chars[j]!, chars[i]!];
    }
    const password = chars.join('');
    if (
      checkPassword(password, {
        minLength,
        requireNumber: true,
        requireUppercase: true,
        requireSymbol: false,
      }).length === 0
    ) {
      return password;
    }
  }
}
