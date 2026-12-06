import { Injectable } from '@nestjs/common';

import type { User } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Kullanıcı tablosuna erişim. Yönetim uçları (liste, davet, askıya alma)
 * 8. adımda buraya eklenecek; şimdilik auth'un ihtiyacı kadar.
 */
@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  findById(id: string): Promise<User | null> {
    return this.prisma.user.findUnique({ where: { id } });
  }

  /** Giriş e-posta VEYA kullanıcı adıyla yapılabilir; büyük/küçük harf duyarsız. */
  findByLogin(identifier: string): Promise<User | null> {
    return this.prisma.user.findFirst({
      where: {
        OR: [
          { email: { equals: identifier, mode: 'insensitive' } },
          { username: { equals: identifier, mode: 'insensitive' } },
        ],
      },
    });
  }

  /** Başarısızlıkta sayaç artar, başarıda sıfırlanır (kilit ayrı bir bayrak değildir). */
  async recordLoginResult(user: User, success: boolean, at: Date): Promise<void> {
    await this.prisma.user.update({
      where: { id: user.id },
      data: success
        ? { failedLoginCount: 0, lastLoginAt: at }
        : { failedLoginCount: { increment: 1 } },
    });
  }
}
