import { randomUUID } from 'node:crypto';

import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { ADMIN_OVERVIEW_HANDLERS } from '../shared/core/api/mock/handlers/admin/admin-overview.handlers.js';
import { SEARCH_HANDLERS } from '../shared/core/api/mock/handlers/admin/search.handlers.js';
import { MockRouter, type MockContext } from '../shared/core/api/mock/mock-router.js';
import type {
  AuditAction,
  AuditChange,
  AuditEvent,
} from '../shared/core/observability/audit.model.js';
import { equals, inList, runQuery } from '../shared/core/api/mock/db/query-engine.js';
import type { PageRequest } from '../shared/core/api/page-request.js';
import type { NotificationFeed } from '../shared/features/adaptive-learning/models/notification.model.js';
import { AnalyticsDataset } from '../analytics/analytics-dataset.js';
import { clientIp } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import { parsePageRequest, rawQuery } from '../common/crud/page-query.js';
import { notFound, validation } from '../common/errors/api-exception.js';
import { requestDb } from '../common/request-db.js';
import type {
  AuditEvent as AuditRow,
  Notification as NotificationRow,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

const FEED_LIMIT = 20;

/**
 * İstemcinin denetim kaydına yazabileceği eylemler.
 *
 * Mock'ta `POST /audit-events` HER oturumlu kullanıcıya açıktı ve eylem, hedef,
 * gerekçe, değişiklikler istemciden olduğu gibi alınıyordu: bir öğrenci "kullanıcı
 * silindi" gibi sahte kayıtlarla denetim izini kirletebilirdi. Frontend bu ucu
 * yalnızca sunucunun göremediği yetkisiz erişim denemesi için kullanır.
 */
const CLIENT_AUDIT_ACTIONS: ReadonlySet<string> = new Set(['permission.denied']);

/**
 * Yönetimin okuma uçları, bildirim akışı ve denetim kaydı — mock
 * `admin-overview.handlers.ts`, `search.handlers.ts`, `notification.handlers.ts`,
 * `audit.handlers.ts`.
 */
@Injectable()
export class AdminReadsService {
  private readonly overviewRouter = new MockRouter().register(ADMIN_OVERVIEW_HANDLERS);
  private readonly searchRouter = new MockRouter().register(SEARCH_HANDLERS);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataset: AnalyticsDataset,
  ) {}

  /** Genel bakış ve sistem sağlığı — ortak kodla, analitik veri kümesi üzerinde. */
  async overview(caller: Caller, request: Request): Promise<unknown> {
    return this.run(this.overviewRouter, caller, request, await this.dataset.get());
  }

  /**
   * Genel arama. Mock sınav ve soru sonuçlarını KAPSAM DIŞINDA da döndürüyordu
   * (ör. eğitmen başka derslerin soru metinlerini görebiliyordu). Rapor koduna
   * verilen veri kümesinde sınavlar ve sorular kullanıcının kapsamına daraltılır.
   */
  async search(caller: Caller, request: Request): Promise<unknown> {
    const db = await this.dataset.get();
    const scoped = requestDb({
      users: db.collection('users').all(),
      programs: db.collection('programs').all(),
      courses: db.collection('courses').all(),
      cohorts: db.collection('cohorts').all(),
      exams: db
        .collection('exams')
        .filter((exam) =>
          isWithinScope(caller, { courseId: exam.courseId, cohortIds: exam.cohortIds }),
        ),
      questions: db
        .collection('questions')
        .filter((question) => isWithinScope(caller, { courseId: question.courseId })),
    });
    return this.run(this.searchRouter, caller, request, scoped);
  }

  /* ── Bildirim akışı (kişisel) ───────────────────────────────────────── */

  async feed(caller: Caller): Promise<NotificationFeed> {
    const where = { userId: caller.userId };
    const [items, unreadCount] = await Promise.all([
      this.prisma.notification.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { seq: 'asc' }],
        take: FEED_LIMIT,
      }),
      this.prisma.notification.count({ where: { ...where, read: false } }),
    ]);
    return { items: items.map(toNotification), unreadCount };
  }

  async readAll(caller: Caller) {
    await this.prisma.notification.updateMany({
      where: { userId: caller.userId, read: false },
      data: { read: true },
    });
    return { unreadCount: 0 };
  }

  /** Başkasının bildirimi "bulunamadı" olarak döner — varlığı sızdırılmaz. */
  async read(caller: Caller, id: string) {
    const { count } = await this.prisma.notification.updateMany({
      where: { id, userId: caller.userId },
      data: { read: true },
    });
    if (count === 0) throw notFound('Bildirim');
    return toNotification((await this.prisma.notification.findUnique({ where: { id } }))!);
  }

  /* ── Denetim kaydı ───────────────────────────────────────────────────── */

  async auditEvents(page: PageRequest) {
    const events = (await this.prisma.auditEvent.findMany({ orderBy: { seq: 'asc' } })).map(
      toAuditEvent,
    );
    return runQuery(events, page, {
      searchable: (event: AuditEvent) => [
        event.targetLabel,
        event.actorName,
        event.reason,
        event.action,
        event.ipAddress,
      ],
      filters: {
        action: inList<AuditEvent>((event) => event.action),
        actorId: equals<AuditEvent>((event) => event.actorId),
        targetType: inList<AuditEvent>((event) => event.targetType),
        // Modül eylem önekinden TÜRETİLİR; ayrı alan tutulmaz.
        module: inList<AuditEvent>((event) => event.action.split('.')[0] ?? ''),
        result: inList<AuditEvent>((event) => (event.success ? 'success' : 'failure')),
      },
      defaultSort: { field: 'createdAt', direction: 'desc' },
    });
  }

  async auditTimeline(limitRaw: string | undefined, module: string | undefined) {
    const limit = Math.min(Math.max(Number(limitRaw ?? 50) || 50, 1), 200);
    const events = (
      await this.prisma.auditEvent.findMany({
        where: module ? { action: { startsWith: `${module}.` } } : {},
        orderBy: [{ createdAt: 'desc' }, { seq: 'asc' }],
        take: limit,
      })
    ).map(toAuditEvent);

    const days = new Map<string, AuditEvent[]>();
    for (const event of events) {
      const day = event.createdAt.slice(0, 10);
      days.set(day, [...(days.get(day) ?? []), event]);
    }
    return {
      days: [...days.entries()].map(([date, items]) => ({ date, events: items })),
      total: events.length,
    };
  }

  /**
   * İstemci taraflı denetim olayı. Yalnızca izinli eylemler; aktör, zaman ve IP
   * sunucudan gelir; değişiklik listesi alınmaz; reddedilmiş bir girişim olduğu
   * için `success` daima `false`.
   */
  async recordClientEvent(caller: Caller, body: unknown, request: Request): Promise<AuditEvent> {
    const raw = (body ?? {}) as Record<string, unknown>;
    const action = String(raw['action'] ?? '');
    if (!CLIENT_AUDIT_ACTIONS.has(action)) {
      throw validation(tx('server.errors.audit.clientEvent', 'Bu olay istemciden kaydedilemez.'), [
        {
          field: 'action',
          message: tx('server.errors.audit.actionNotAllowed', 'İzin verilmeyen denetim eylemi.'),
        },
      ]);
    }
    const text = (key: string, max: number) =>
      typeof raw[key] === 'string' ? (raw[key] as string).slice(0, max) : '';
    const actor = await this.prisma.user.findUnique({
      where: { id: caller.userId },
      select: { fullName: true },
    });

    const row = await this.prisma.auditEvent.create({
      data: {
        id: `aud_${randomUUID()}`,
        action,
        actorId: caller.userId,
        actorName: actor?.fullName ?? 'Bilinmiyor',
        actorRole: caller.role,
        targetType: text('targetType', 60),
        targetId: text('targetId', 120),
        targetLabel: text('targetLabel', 200),
        reason: null,
        changes: [],
        correlationId: request.header('X-Correlation-Id') ?? null,
        ipAddress: clientIp(request),
        success: false,
      },
    });
    return toAuditEvent(row);
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async run(
    router: MockRouter,
    caller: Caller,
    request: Request,
    db: unknown,
  ): Promise<unknown> {
    const matched = router.match('GET', request.path);
    if (!matched) throw notFound(tx('server.entities.endpoint', 'Uç nokta'));
    const query = rawQuery(request);
    const context: MockContext = {
      db: db as never,
      request: {
        method: 'GET',
        url: request.originalUrl,
        body: null,
        headers: { get: (name: string) => request.header(name) ?? null },
      },
      params: matched.params,
      query,
      page: parsePageRequest(query),
      body: null,
      caller,
      now: Date.now(),
    };
    return (await matched.handler.handle(context)).body;
  }
}

function toNotification({ seq: _seq, ...row }: NotificationRow) {
  return {
    ...row,
    kind: row.kind as NotificationFeed['items'][number]['kind'],
    createdAt: row.createdAt.toISOString(),
  };
}

function toAuditEvent({ seq: _seq, ...row }: AuditRow): AuditEvent {
  return {
    ...row,
    action: row.action as AuditAction,
    changes: row.changes as unknown as AuditChange[],
    createdAt: row.createdAt.toISOString(),
  };
}
