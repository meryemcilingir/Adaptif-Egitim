import { Injectable } from '@nestjs/common';

import type { RoleDefinition, SystemSettings } from '../generated/prisma/client.js';
import { unauthorized } from '../common/errors/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

/**
 * Sistem ayarları ve rol tanımları — okuma tarafı.
 * Düzenleme uçları (ayarlar ekranı, rol yönetimi) 8. adımda gelir.
 */
@Injectable()
export class SystemService {
  constructor(private readonly prisma: PrismaService) {}

  async settings(): Promise<SystemSettings> {
    const settings = await this.prisma.systemSettings.findUnique({ where: { id: 'settings' } });
    // Mock ile aynı davranış: ayar yoksa giriş yapılamaz (seed çalıştırılmamış demektir).
    if (!settings)
      throw unauthorized(tx('server.errors.settingsMissing', 'Sistem ayarları bulunamadı.'));
    return settings;
  }

  roleDefinitions(): Promise<RoleDefinition[]> {
    return this.prisma.roleDefinition.findMany();
  }
}
