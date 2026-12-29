import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';

import { Role, isRole } from './permissions.js';

export interface IssuedToken {
  readonly token: string;
  readonly issuedAt: Date;
  readonly expiresAt: Date;
}

interface TokenPayload {
  readonly sub: string;
  readonly role: Role;
}

/**
 * Oturum jetonu: imzalı JWT (`sub` = kullanıcı, `role` = aktif rol).
 *
 * Mock'taki `mock.<userId>.<role>` jetonu herkes tarafından üretilebiliyordu;
 * bu jeton sunucunun gizli anahtarı olmadan üretilemez ve süresi dolunca geçersizdir.
 */
@Injectable()
export class TokenService {
  private readonly lifetimeSeconds: number;

  constructor(
    private readonly jwt: JwtService,
    config: ConfigService,
  ) {
    this.lifetimeSeconds = Number(config.get('JWT_EXPIRES_HOURS') ?? 12) * 3600;
  }

  issue(userId: string, role: Role, now: Date): IssuedToken {
    const iat = Math.floor(now.getTime() / 1000);
    const exp = iat + this.lifetimeSeconds;

    return {
      // `iat`/`exp` açıkça verilir: oturum gövdesindeki `issuedAt`/`expiresAt` ile birebir aynı olsun.
      token: this.jwt.sign({ sub: userId, role, iat, exp }),
      issuedAt: new Date(iat * 1000),
      expiresAt: new Date(exp * 1000),
    };
  }

  /** Geçersiz, süresi dolmuş ya da bozuk jetonda `null` döner; asla fırlatmaz. */
  verify(token: string): TokenPayload | null {
    try {
      const payload = this.jwt.verify<{ sub?: unknown; role?: unknown }>(token);
      if (typeof payload.sub !== 'string' || !isRole(payload.role)) return null;
      return { sub: payload.sub, role: payload.role };
    } catch {
      return null;
    }
  }
}
