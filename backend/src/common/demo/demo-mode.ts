import {
  CanActivate,
  ExecutionContext,
  Global,
  Injectable,
  Module,
  SetMetadata,
  UseGuards,
  applyDecorators,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';

import { PrismaService } from '../../prisma/prisma.service.js';
import { HttpError } from '../errors/api-exception.js';

/**
 * Demo modu (`DEMO_MODE=true`, varsayılan kapalı).
 *
 * Canlı demoda herkes aynı parolayla aynı altı hesaba giriyor. Bir ziyaretçinin
 * sonraki ziyaretçilerin demosunu bozabileceği işlemler kapatılır; olağan
 * düzenleme (program, ders, soru, sınav...) açık kalır:
 *   · demo hesaplarında başarısız giriş sayılmaz (kilitlenme yok),
 *   · demo hesaplarında HER düzenleme: profil, e-posta, roller, atamalar, durum
 *     (askıya alma/etkinleştirme/arşiv/geri alma), kilit açma, parola sıfırlama ve silme —
 *     hesaplar e-postayla tanındığı için düzenlenebilselerdi koruma da kalkardı,
 *   · sistem rollerini değiştirme ve arşivleme,
 *   · sistem ayarlarını kaydetme,
 *   · bildirim gönderme.
 * Engellenen işlem 403 + `DEMO_DISABLED` döner; arayüz kodu çevirir.
 */

/** Giriş ekranındaki tek tıkla giriş düğmelerinin hesapları (seed-organization.ts). */
export const DEMO_ACCOUNT_EMAILS: readonly string[] = [
  'student@adaptif.dev',
  'instructor@adaptif.dev',
  'specialist@adaptif.dev',
  'manager@adaptif.dev',
  'observer@adaptif.dev',
  'admin@adaptif.dev',
];

export function isDemoAccountEmail(email: string | null | undefined): boolean {
  return !!email && DEMO_ACCOUNT_EMAILS.includes(email.trim().toLowerCase());
}

export function demoDisabled(): HttpError {
  return new HttpError(403, 'DEMO_DISABLED', 'Disabled in the demo');
}

@Injectable()
export class DemoMode {
  readonly enabled: boolean;

  constructor(config: ConfigService) {
    this.enabled =
      String(config.get('DEMO_MODE') ?? '')
        .trim()
        .toLowerCase() === 'true';
  }
}

/** Engellenecek uç ve hedefi: `demo-user` (:id bir demo hesabıysa), `system-role` (:id sistem rolüyse), `always`. */
export type DemoBlockKind = 'demo-user' | 'system-role' | 'always';

const DEMO_BLOCK = 'demo:block';

@Injectable()
export class DemoModeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly demo: DemoMode,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    if (!this.demo.enabled) return true;

    const kind = this.reflector.get<DemoBlockKind | undefined>(DEMO_BLOCK, context.getHandler());
    if (!kind) return true;

    const id = context.switchToHttp().getRequest<Request>().params?.['id'];

    if (kind === 'always') throw demoDisabled();
    if (typeof id !== 'string') return true;

    if (kind === 'demo-user') {
      const user = await this.prisma.user.findUnique({ where: { id }, select: { email: true } });
      if (isDemoAccountEmail(user?.email)) throw demoDisabled();
      return true;
    }

    const role = await this.prisma.roleDefinition.findUnique({
      where: { id },
      select: { system: true },
    });
    if (role?.system) throw demoDisabled();
    return true;
  }
}

/** Uç, demo modunda (ve hedef uyuyorsa) `DEMO_DISABLED` ile reddedilir. */
export function DemoBlocked(kind: DemoBlockKind) {
  return applyDecorators(SetMetadata(DEMO_BLOCK, kind), UseGuards(DemoModeGuard));
}

@Global()
@Module({
  providers: [DemoMode, DemoModeGuard],
  exports: [DemoMode, DemoModeGuard],
})
export class DemoModule {}
