import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import bcrypt from 'bcryptjs';
import type { Request } from 'express';

import type { User } from '../generated/prisma/client.js';
import { AuditService, clientIp } from '../audit/audit.service.js';
import { unauthorized, validation } from '../common/errors/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SystemService } from '../system/system.service.js';
import { UsersService } from '../users/users.service.js';
import { Caller } from './caller.js';
import {
  DataScope,
  Permission,
  Role,
  isRole,
  permissionsFromDefinitions,
  widestScope,
} from './permissions.js';
import { TokenService } from './token.service.js';
import { DemoMode, isDemoAccountEmail } from '../common/demo/demo-mode.js';
import { tx } from '../shared/core/api/server-text.js';

/** Frontend `AuthUser` (src/app/core/auth/session.model.ts). */
export interface AuthUser {
  readonly id: string;
  readonly fullName: string;
  readonly email: string;
  readonly avatarUrl: string | null;
  readonly roles: readonly Role[];
  readonly courseIds: readonly string[];
  readonly cohortIds: readonly string[];
  readonly programId: string | null;
  readonly title: string;
}

/** Frontend `Session`. */
export interface Session {
  readonly token: string;
  readonly user: AuthUser;
  readonly activeRole: Role;
  readonly permissions: readonly Permission[];
  readonly scope: DataScope;
  readonly issuedAt: string;
  readonly expiresAt: string;
  readonly serverTimeOffsetMs: number;
}

/**
 * Kullanıcı yokken de bir bcrypt karşılaştırması yapılır; yoksa yanıt süresi
 * "bu e-posta kayıtlı mı?" sorusunu sızdırırdı.
 */
const TIMING_DUMMY_HASH = bcrypt.hashSync('timing-dummy', 10);

/**
 * Kimlik doğrulama iş kuralları — mock'taki `auth.handlers.ts` ile aynı davranış.
 */
@Injectable()
export class AuthService {
  constructor(
    private readonly users: UsersService,
    private readonly system: SystemService,
    private readonly tokens: TokenService,
    private readonly audit: AuditService,
    private readonly prisma: PrismaService,
    private readonly demo: DemoMode,
  ) {}

  async login(body: unknown, request: Request): Promise<{ session: Session }> {
    const { email, password } = (body ?? {}) as { email?: unknown; password?: unknown };
    const hasEmail = typeof email === 'string' && email.length > 0;
    const hasPassword = typeof password === 'string' && password.length > 0;

    if (!hasEmail || !hasPassword) {
      throw validation(
        tx('server.errors.auth.credentialsRequired', 'E-posta ve parola zorunludur.'),
        [
          ...(hasEmail
            ? []
            : [
                {
                  field: 'email',
                  message: tx('server.errors.auth.emailRequired', 'E-posta zorunludur.'),
                },
              ]),
          ...(hasPassword
            ? []
            : [
                {
                  field: 'password',
                  message: tx('server.errors.auth.passwordRequired', 'Parola zorunludur.'),
                },
              ]),
        ],
      );
    }

    const account = await this.users.findByLogin(email.trim());
    const passwordMatches = await bcrypt.compare(
      password,
      account?.passwordHash ?? TIMING_DUMMY_HASH,
    );

    // Kullanıcı adı mı parola mı yanlış — bu bilgi sızdırılmaz, tek mesaj döner.
    if (!account || !passwordMatches) {
      if (account) await this.recordLogin(account, false, request);
      throw unauthorized(
        tx('server.errors.auth.invalidCredentials', 'E-posta veya parola hatalı.'),
      );
    }

    /*
     * Kilit kontrolü parola doğrulamasından SONRA: önce yapılsaydı yanlış parola
     * deneyen biri "hesap kilitli" cevabından hesabın var olduğunu öğrenirdi.
     */
    const settings = await this.system.settings();

    // Demo modunda demo hesapları kilitlenmez: yanlış parola deneyen ziyaretçi
    // tek tıkla giriş düğmesini herkes için bozamasın.
    if (!this.demoAccount(account) && account.failedLoginCount >= settings.loginAttempts) {
      throw unauthorized(
        tx(
          'server.errors.auth.locked',
          'Hesabınız arka arkaya başarısız giriş nedeniyle kilitlendi. Yöneticinizle iletişime geçin.',
        ),
      );
    }

    if (account.state === 'SUSPENDED' || account.state === 'ARCHIVED') {
      throw unauthorized(
        tx('server.errors.auth.inactive', 'Hesabınız etkin değil. Yöneticinizle iletişime geçin.'),
      );
    }

    await this.recordLogin(account, true, request);

    const refreshed = (await this.users.findById(account.id)) ?? account;
    const firstRole = refreshed.roles[0] as Role;

    return { session: await this.buildSession(refreshed, firstRole) };
  }

  async session(caller: Caller): Promise<{ session: Session }> {
    const account = await this.users.findById(caller.userId);
    if (!account) throw unauthorized();

    return { session: await this.buildSession(account, caller.role) };
  }

  async switchRole(caller: Caller, body: unknown): Promise<{ session: Session }> {
    const account = await this.users.findById(caller.userId);
    if (!account) throw unauthorized();

    const requested = (body as { role?: unknown } | null)?.role;
    if (!isRole(requested) || !(account.roles as Role[]).includes(requested)) {
      throw validation(tx('server.errors.auth.roleSwitch', 'Bu role geçiş yetkiniz yok.'));
    }

    return { session: await this.buildSession(account, requested) };
  }

  /**
   * Çıkış kaydı. Jeton durumsuz olduğu için sunucuda silinecek bir şey yok;
   * istemci jetonu atar. (Jeton iptal listesi gerekirse 9. adımda.)
   */
  async logout(caller: Caller | null, request: Request): Promise<{ success: true }> {
    if (caller) {
      const account = await this.users.findById(caller.userId);
      await this.audit.write({
        actor: { userId: caller.userId, role: caller.role },
        action: 'auth.logout',
        target: { type: 'User', id: caller.userId, label: account?.fullName ?? caller.userId },
        request,
      });
    }

    return { success: true };
  }

  private async buildSession(account: User, activeRole: Role): Promise<Session> {
    const issued = this.tokens.issue(account.id, activeRole, new Date());

    // Parola özeti ve yönetimsel alanlar oturuma ASLA konmaz; alanlar tek tek seçilir.
    const user: AuthUser = {
      id: account.id,
      fullName: account.fullName,
      email: account.email,
      avatarUrl: account.avatarUrl,
      roles: account.roles as Role[],
      courseIds: account.courseIds,
      cohortIds: account.cohortIds,
      programId: account.programId,
      title: account.title,
    };

    return {
      token: issued.token,
      user,
      activeRole,
      permissions: permissionsFromDefinitions([activeRole], await this.system.roleDefinitions()),
      scope: widestScope([activeRole]),
      issuedAt: issued.issuedAt.toISOString(),
      expiresAt: issued.expiresAt.toISOString(),
      serverTimeOffsetMs: 0,
    };
  }

  private demoAccount(account: User): boolean {
    return this.demo.enabled && isDemoAccountEmail(account.email);
  }

  private async recordLogin(account: User, success: boolean, request: Request): Promise<void> {
    const now = new Date();

    await this.prisma.loginEvent.create({
      data: {
        id: `lgn_${randomUUID()}`,
        userId: account.id,
        at: now,
        ipAddress: clientIp(request),
        userAgent: request.header('User-Agent') ?? 'Bilinmeyen istemci',
        success,
      },
    });

    // Demo hesabında başarısız deneme sayılmaz (olay ve denetim kaydı yine yazılır).
    if (success || !this.demoAccount(account)) {
      await this.users.recordLoginResult(account, success, now);
    }

    await this.audit.write({
      actor: { userId: account.id, role: account.roles[0] ?? 'STUDENT' },
      action: success ? 'auth.login' : 'auth.login_failed',
      target: { type: 'User', id: account.id, label: account.fullName },
      success,
      request,
    });
  }
}
