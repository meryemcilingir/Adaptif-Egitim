import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { ROLE_LABELS, type Role } from '../shared/core/auth/permission.model.js';
import { txEnum, tx } from '../shared/core/api/server-text.js';
import type { AuditAction, AuditChange } from '../shared/core/observability/audit.model.js';
import { equals, inList, runQuery } from '../shared/core/api/mock/db/query-engine.js';
import type { PageRequest } from '../shared/core/api/page-request.js';
import {
  NOTIFICATION_AUDIENCE_LABELS,
  resolveRecipients,
  validateCampaign,
  type NotificationAudience,
  type NotificationTarget,
} from '../shared/features/adaptive-learning/domain/notification-targeting.js';
import {
  CAMPAIGN_KINDS,
  type CampaignDraft,
  type CampaignKind,
  type NotificationCampaign,
} from '../shared/features/administration/models/admin.model.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { newId } from '../catalog/field-validation.js';
import type { NotificationCampaign as CampaignRow } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { SystemService } from '../system/system.service.js';
import { toPublicUser } from './users-admin.service.js';

/**
 * Bildirim kampanyaları — mock `campaign.handlers.ts`. Hedefleme kuralları
 * (`resolveRecipients`, `validateCampaign`) frontend'le ortaktır.
 *
 * Mock'tan fark: gönderim tek işlem ve koşullu güncellemeyle yapılır — aynı
 * kampanyaya aynı anda iki "gönder" gelirse alıcılar bildirimi İKİ KEZ almaz.
 */
@Injectable()
export class CampaignsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly system: SystemService,
    private readonly audit: AuditService,
  ) {}

  async list(page: PageRequest) {
    const rows = (await this.prisma.notificationCampaign.findMany({ orderBy: { id: 'asc' } })).map(
      toCampaign,
    );
    return runQuery(rows, page, {
      searchable: (campaign: NotificationCampaign) => [
        campaign.title,
        campaign.body,
        campaign.audienceLabel,
        campaign.createdByName,
      ],
      filters: {
        state: inList<NotificationCampaign>((campaign) => campaign.state),
        kind: inList<NotificationCampaign>((campaign) => campaign.kind),
        audience: equals<NotificationCampaign>((campaign) => campaign.audience),
      },
      defaultSort: { field: 'createdAt', direction: 'desc' },
    });
  }

  async preview(body: unknown) {
    const target = readTarget(body);
    const recipients = resolveRecipients(target, await this.users());
    return { recipientCount: recipients.length, label: await this.audienceLabel(target) };
  }

  async create(caller: Caller, body: unknown, request: Request): Promise<NotificationCampaign> {
    const draft = await this.readDraft(body);
    const author = await this.prisma.user.findUnique({
      where: { id: caller.userId },
      select: { fullName: true },
    });

    const row = await this.prisma.notificationCampaign.create({
      data: {
        id: newId('ntc'),
        title: draft.title,
        body: draft.body,
        kind: draft.kind,
        audience: draft.audience,
        audienceValue: draft.audienceValue,
        // Veritabanına düz metin yazılır (tx değeri bir String nesnesidir).
        audienceLabel: String(
          await this.audienceLabel({ audience: draft.audience, value: draft.audienceValue }),
        ),
        // Zamanlanmış kampanyalar da elle gönderilir; gerçek bir zamanlayıcı yoktur.
        state: draft.scheduledFor ? 'SCHEDULED' : 'DRAFT',
        recipientCount: null,
        scheduledFor: draft.scheduledFor ? new Date(draft.scheduledFor) : null,
        createdBy: caller.userId,
        createdByName: author?.fullName ?? 'Bilinmiyor',
        deliveryNote: NOT_SENT,
      },
    });
    const campaign = toCampaign(row);
    await this.writeAudit(caller, request, 'notification.created', campaign);
    return campaign;
  }

  async update(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<NotificationCampaign> {
    const existing = await this.find(id);
    const draft = await this.readDraft(body);

    const expected = (body as { expectedVersion?: unknown } | null)?.expectedVersion;
    if (typeof expected === 'number' && expected !== existing.version) {
      throw conflict(
        tx(
          'server.errors.campaigns.conflict',
          'Bu bildirim siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );
    }
    if (existing.state === 'SENT')
      throw businessRule(
        tx(
          'server.errors.campaigns.sentNoEdit',
          'Gönderilmiş bildirim düzenlenemez. Yeni bir bildirim oluşturun.',
        ),
      );

    const { count } = await this.prisma.notificationCampaign.updateMany({
      where: { id: existing.id, version: existing.version, NOT: { state: 'SENT' } },
      data: {
        title: draft.title,
        body: draft.body,
        kind: draft.kind,
        audience: draft.audience,
        audienceValue: draft.audienceValue,
        // Veritabanına düz metin yazılır (tx değeri bir String nesnesidir).
        audienceLabel: String(
          await this.audienceLabel({ audience: draft.audience, value: draft.audienceValue }),
        ),
        state: draft.scheduledFor ? 'SCHEDULED' : 'DRAFT',
        scheduledFor: draft.scheduledFor ? new Date(draft.scheduledFor) : null,
        updatedAt: new Date(),
        version: existing.version + 1,
      },
    });
    if (count === 0)
      throw conflict(
        tx(
          'server.errors.campaigns.conflict',
          'Bu bildirim siz düzenlerken başkası tarafından değiştirildi.',
        ),
      );

    const updated = toCampaign(await this.find(id));
    await this.writeAudit(caller, request, 'notification.updated', updated);
    return updated;
  }

  async send(caller: Caller, id: string, request: Request): Promise<NotificationCampaign> {
    const campaign = await this.find(id);
    if (campaign.state === 'SENT')
      throw businessRule(
        tx('server.errors.campaigns.alreadySent', 'Bu bildirim zaten gönderilmiş.'),
      );

    const settings = await this.system.settings();
    const target: NotificationTarget = {
      audience: campaign.audience as NotificationAudience,
      value: campaign.audienceValue,
    };
    const recipients = resolveRecipients(target, await this.users());

    const violations = validateCampaign({
      title: campaign.title,
      body: campaign.body,
      target,
      recipientCount: recipients.length,
    });
    if (violations.length > 0) {
      throw validation(
        tx('server.errors.campaigns.sendFailed', 'Bildirim gönderilemedi.'),
        violations.map((violation) => ({ field: violation.field, message: violation.message })),
      );
    }

    const now = new Date();
    const sent = await this.prisma.$transaction(async (tx) => {
      // Koşullu güncelleme: yalnızca HENÜZ gönderilmemişse. Eşzamanlı ikinci istek 0 satır günceller.
      const { count } = await tx.notificationCampaign.updateMany({
        where: { id: campaign.id, NOT: { state: 'SENT' } },
        data: {
          state: 'SENT',
          sentAt: now,
          recipientCount: recipients.length,
          updatedAt: now,
          version: { increment: 1 },
          deliveryNote: settings.emailEnabled ? SENT_SIMULATED : SENT_EMAIL_OFF,
        },
      });
      if (count === 0) return false;

      await tx.notification.createMany({
        data: recipients.map((userId) => ({
          id: newId('ntf'),
          userId,
          kind: 'system',
          title: campaign.title,
          message: campaign.body,
          link: null,
          read: false,
          createdAt: now,
        })),
      });
      return true;
    });
    if (!sent)
      throw businessRule(
        tx('server.errors.campaigns.alreadySent', 'Bu bildirim zaten gönderilmiş.'),
      );

    const result = toCampaign(await this.find(id));
    await this.writeAudit(caller, request, 'notification.sent', result, [
      {
        field: 'recipientCount',
        label: 'Alıcı sayısı',
        oldValue: null,
        newValue: String(recipients.length),
      },
    ]);
    return result;
  }

  async remove(caller: Caller, id: string, request: Request): Promise<void> {
    const campaign = await this.find(id);
    if (campaign.state === 'SENT') {
      throw businessRule(
        tx(
          'server.errors.campaigns.sentNoDelete',
          'Gönderilmiş bildirim silinemez. Gönderim geçmişi denetim için korunur.',
        ),
      );
    }
    const { count } = await this.prisma.notificationCampaign.deleteMany({
      where: { id, NOT: { state: 'SENT' } },
    });
    if (count === 0)
      throw businessRule(
        tx(
          'server.errors.campaigns.sentNoDelete',
          'Gönderilmiş bildirim silinemez. Gönderim geçmişi denetim için korunur.',
        ),
      );
    await this.writeAudit(caller, request, 'notification.deleted', toCampaign(campaign));
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async find(id: string): Promise<CampaignRow> {
    const campaign = await this.prisma.notificationCampaign.findUnique({ where: { id } });
    if (!campaign) throw notFound('Bildirim');
    return campaign;
  }

  /** Hedefleme için kullanıcılar — parola özeti hiçbir zaman alınmaz. */
  private async users() {
    return (
      await this.prisma.user.findMany({ orderBy: { id: 'asc' }, omit: { passwordHash: true } })
    ).map((user) => toPublicUser({ ...user, passwordHash: '' }));
  }

  private async readDraft(body: unknown): Promise<CampaignDraft> {
    const raw = (body ?? {}) as Record<string, unknown>;
    const target = readTarget(body);
    const recipients = resolveRecipients(target, await this.users());
    const kind = String(raw['kind'] ?? '') as CampaignKind;
    const scheduledFor =
      typeof raw['scheduledFor'] === 'string' && raw['scheduledFor'] ? raw['scheduledFor'] : null;

    if (scheduledFor && Number.isNaN(Date.parse(scheduledFor))) {
      throw validation(tx('server.errors.campaigns.invalid', 'Bildirim bilgileri geçersiz.'), [
        {
          field: 'scheduledFor',
          message: tx('server.errors.campaigns.dateInvalid', 'Geçerli bir tarih girin.'),
        },
      ]);
    }

    const draft: CampaignDraft = {
      title: typeof raw['title'] === 'string' ? raw['title'].trim() : '',
      body: typeof raw['body'] === 'string' ? raw['body'].trim() : '',
      kind: CAMPAIGN_KINDS.includes(kind) ? kind : 'announcement',
      audience: target.audience,
      audienceValue: target.value,
      scheduledFor,
    };

    // Taslakta alıcı sayısı sıfır olabilir (hedef kitle henüz boş); gönderimde ayrıca denetlenir.
    const violations = validateCampaign({
      title: draft.title,
      body: draft.body,
      target,
      recipientCount: recipients.length === 0 ? 1 : recipients.length,
    });
    if (violations.length > 0) {
      throw validation(
        tx('server.errors.campaigns.invalid', 'Bildirim bilgileri geçersiz.'),
        violations.map((violation) => ({ field: violation.field, message: violation.message })),
      );
    }
    return draft;
  }

  private async audienceLabel(target: NotificationTarget): Promise<string> {
    const value = target.value ?? '';
    switch (target.audience) {
      case 'all':
        return txEnum('enums.notificationAudience', 'all', NOTIFICATION_AUDIENCE_LABELS.all);
      case 'role':
        return ROLE_LABELS[value as Role]
          ? txEnum('roles', value, ROLE_LABELS[value as Role])
          : value;
      case 'program':
        return (await this.prisma.program.findUnique({ where: { id: value } }))?.name ?? value;
      case 'course': {
        const course = await this.prisma.course.findUnique({ where: { id: value } });
        return course ? `${course.code} · ${course.name}` : value;
      }
      case 'cohort':
        return (await this.prisma.cohort.findUnique({ where: { id: value } }))?.name ?? value;
      case 'user':
        return (
          (await this.prisma.user.findUnique({ where: { id: value }, select: { fullName: true } }))
            ?.fullName ?? value
        );
      default:
        return value;
    }
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    campaign: NotificationCampaign,
    changes: readonly AuditChange[] = [],
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type: 'NotificationCampaign', id: campaign.id, label: campaign.title },
      reason: null,
      changes,
      request,
    });
  }
}

function readTarget(body: unknown): NotificationTarget {
  const raw = (body ?? {}) as Record<string, unknown>;
  return {
    audience: (typeof raw['audience'] === 'string'
      ? raw['audience']
      : 'all') as NotificationAudience,
    value: typeof raw['audienceValue'] === 'string' ? raw['audienceValue'] : null,
  };
}

/**
 * Kayıtlı `audienceLabel` oluşturulduğu andaki Türkçe metindir. "Tüm kullanıcılar"
 * ve rol hedefleri koddan yeniden kurulur ki arayüz etkin dilde gösterebilsin;
 * program, ders, grup ve kişi hedefleri zaten kaydın adıdır (veri).
 */
function audienceLabelOf(row: CampaignRow): string {
  if (row.audience === 'all') return txEnum('enums.notificationAudience', 'all', row.audienceLabel);
  if (row.audience === 'role' && row.audienceValue && ROLE_LABELS[row.audienceValue as Role]) {
    return txEnum('roles', row.audienceValue, row.audienceLabel);
  }
  return row.audienceLabel;
}

/**
 * Gönderim notu sistemin yazdığı sabit cümlelerden biridir ve kayıtta Türkçe durur.
 * Bilinen cümleler okunurken koda çevrilir; diğerleri olduğu gibi gösterilir.
 */
const NOT_SENT = 'Henüz gönderilmedi.';
const SENT_SIMULATED =
  'Uygulama içi bildirim oluşturuldu. E-posta gönderimi bu projede simüle edilir, gerçek posta çıkmaz.';
const SENT_EMAIL_OFF = 'Uygulama içi bildirim oluşturuldu. E-posta gönderimi ayarlardan kapalı.';
const SENT_NO_EMAIL = 'Uygulama içi bildirim oluşturuldu. E-posta gönderimi bu projede yapılmaz.';

const DELIVERY_NOTES: Readonly<Record<string, () => string>> = {
  [NOT_SENT]: () => tx('server.campaigns.note.notSent', NOT_SENT),
  [SENT_SIMULATED]: () => tx('server.campaigns.note.sentSimulated', SENT_SIMULATED),
  [SENT_EMAIL_OFF]: () => tx('server.campaigns.note.sentEmailOff', SENT_EMAIL_OFF),
  [SENT_NO_EMAIL]: () => tx('server.campaigns.note.sentNoEmail', SENT_NO_EMAIL),
  // `SEED_LANG=en` ile yüklenen demo kampanyalarının notları (seed-administration.ts).
  'Not sent yet.': () => tx('server.campaigns.note.notSent', NOT_SENT),
  'In-app notification created. This project does not send email.': () =>
    tx('server.campaigns.note.sentNoEmail', SENT_NO_EMAIL),
};

function deliveryNoteOf<T extends string | null>(note: T): T {
  return ((note !== null && DELIVERY_NOTES[note]?.()) || note) as T;
}

function toCampaign(row: CampaignRow): NotificationCampaign {
  return {
    ...row,
    audienceLabel: audienceLabelOf(row),
    deliveryNote: deliveryNoteOf(row.deliveryNote),
    kind: row.kind as NotificationCampaign['kind'],
    audience: row.audience as NotificationCampaign['audience'],
    state: row.state as NotificationCampaign['state'],
    scheduledFor: row.scheduledFor?.toISOString() ?? null,
    sentAt: row.sentAt?.toISOString() ?? null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}
