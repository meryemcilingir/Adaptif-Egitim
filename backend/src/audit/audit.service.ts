import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { PrismaService } from '../prisma/prisma.service.js';

export interface AuditActor {
  readonly userId: string;
  readonly role: string;
}

export interface AuditTarget {
  readonly type: string;
  readonly id: string;
  readonly label: string;
}

export interface AuditChange {
  readonly field: string;
  readonly label: string;
  readonly oldValue: string | null;
  readonly newValue: string | null;
}

export interface AuditEntry {
  readonly actor: AuditActor;
  /** `src/app/core/observability/audit.model.ts → AUDIT_ACTIONS` değerlerinden biri. */
  readonly action: string;
  readonly target: AuditTarget;
  readonly reason?: string | null;
  readonly changes?: readonly AuditChange[];
  readonly success?: boolean;
  readonly request: Request;
}

/**
 * Denetim kaydı yazıcısı (BR-18) — mock'taki `writeAudit` karşılığı.
 *
 * Kim, ne zaman, hangi adresten bilgisi istemciden ALINMAZ: aktör oturumdan,
 * zaman sunucudan, adres bağlantıdan gelir. Mock'tan farkı: IP artık gerçek.
 */
@Injectable()
export class AuditService {
  constructor(private readonly prisma: PrismaService) {}

  async write(entry: AuditEntry): Promise<void> {
    const actor = await this.prisma.user.findUnique({
      where: { id: entry.actor.userId },
      select: { fullName: true },
    });

    await this.prisma.auditEvent.create({
      data: {
        id: `aud_${randomUUID()}`,
        action: entry.action,
        actorId: entry.actor.userId,
        actorName: actor?.fullName ?? 'Bilinmiyor',
        actorRole: entry.actor.role,
        targetType: entry.target.type,
        targetId: entry.target.id,
        targetLabel: entry.target.label,
        reason: entry.reason ?? null,
        changes: [...(entry.changes ?? [])].map((change) => ({ ...change })),
        correlationId: entry.request.header('X-Correlation-Id') ?? null,
        ipAddress: clientIp(entry.request),
        success: entry.success ?? true,
      },
    });
  }
}

export function clientIp(request: Request): string {
  return request.ip ?? request.socket.remoteAddress ?? 'bilinmiyor';
}
