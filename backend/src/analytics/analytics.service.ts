import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { ANALYTICS_HANDLERS } from '../shared/core/api/mock/handlers/analytics.handlers.js';
import { ANALYTICS_REPORT_HANDLERS } from '../shared/core/api/mock/handlers/analytics/analytics-reports.handlers.js';
import { MockRouter, type MockContext } from '../shared/core/api/mock/mock-router.js';
import {
  REPORT_LIMITS,
  type SavedReport,
} from '../shared/features/adaptive-learning/models/analytics.model.js';
import type { Caller } from '../auth/caller.js';
import { parsePageRequest, rawQuery } from '../common/crud/page-query.js';
import { businessRule, notFound } from '../common/errors/api-exception.js';
import { newId } from '../catalog/field-validation.js';
import { Prisma, type SavedReport as SavedReportRow } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { AnalyticsDataset } from './analytics-dataset.js';
import { tx } from '../shared/core/api/server-text.js';

/** Raporları kaydeden/değiştiren uçlar burada; mock router'a yalnızca OKUMA uçları kaydedilir. */
const READ_ONLY = [...ANALYTICS_HANDLERS, ...ANALYTICS_REPORT_HANDLERS].filter(
  (handler) => handler.method === 'GET',
);

/**
 * Analitik raporları ve rol panelleri — 7. adım.
 *
 * Okuma uçları frontend'le ORTAK rapor kodunu çalıştırır (mock handler'ları,
 * `sync-shared` ile gelir). Her rapor kendi izin ve veri kapsamı kontrolünü
 * (`requirePermission`, `isWithinScope`, BR-17 küçük grup gizliliği) yapar;
 * ayrıca Nest guard'ı oturumu zorunlu kılar. Veri `AnalyticsDataset`'ten gelir.
 */
@Injectable()
export class AnalyticsService {
  private readonly router = new MockRouter().register(READ_ONLY);

  constructor(
    private readonly prisma: PrismaService,
    private readonly dataset: AnalyticsDataset,
  ) {}

  /** Analitik okuma ucunu ortak rapor koduyla çalıştırır; tanımsız yol 404. */
  async read(caller: Caller, request: Request): Promise<unknown> {
    const path = request.path;
    const matched = this.router.match('GET', path);
    if (!matched) throw notFound(tx('server.entities.endpoint', 'Uç nokta'));

    const query = rawQuery(request);
    const context: MockContext = {
      db: (await this.dataset.get()) as never,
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

    const response = await matched.handler.handle(context);
    return response.body;
  }

  /* ── Kayıtlı raporlar (kişiseldir) ───────────────────────────────────── */

  async reports(caller: Caller): Promise<SavedReport[]> {
    const rows = await this.prisma.savedReport.findMany({
      where: { ownerId: caller.userId },
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
    });
    return rows.map(toReport);
  }

  async createReport(caller: Caller, body: unknown): Promise<SavedReport> {
    const input = (body ?? {}) as Partial<SavedReport>;
    const name = String(input.name ?? '').trim();
    assertReportName(name);

    const row = await this.prisma.savedReport.create({
      data: {
        id: newId('rpt'),
        name,
        description: String(input.description ?? '').slice(0, REPORT_LIMITS.description.max),
        ownerId: caller.userId,
        filters: json(input.filters ?? {}),
        widgets: json(
          (Array.isArray(input.widgets) ? input.widgets : []).slice(0, REPORT_LIMITS.widgets.max),
        ),
        schedule: input.schedule ? json(input.schedule) : undefined,
      },
    });
    return toReport(row);
  }

  async updateReport(caller: Caller, id: string, body: unknown): Promise<SavedReport> {
    const report = await this.ownedReport(caller, id);
    const input = (body ?? {}) as Partial<SavedReport>;
    const name = String(input.name ?? report.name).trim();
    assertReportName(name);

    const row = await this.prisma.savedReport.update({
      where: { id: report.id },
      data: {
        name,
        description: String(input.description ?? report.description).slice(
          0,
          REPORT_LIMITS.description.max,
        ),
        filters: json(input.filters ?? report.filters),
        widgets: json(
          (Array.isArray(input.widgets) ? input.widgets : report.widgets).slice(
            0,
            REPORT_LIMITS.widgets.max,
          ),
        ),
        // `null` zamanlamayı kaldırır; alan hiç gönderilmezse dokunulmaz.
        ...(input.schedule === undefined
          ? {}
          : { schedule: input.schedule ? json(input.schedule) : Prisma.DbNull }),
        updatedAt: new Date(),
      },
    });
    return toReport(row);
  }

  async deleteReport(caller: Caller, id: string): Promise<void> {
    const report = await this.ownedReport(caller, id);
    await this.prisma.savedReport.delete({ where: { id: report.id } });
  }

  /** Başkasının raporu "bulunamadı" olarak döner — varlığı bile sızdırılmaz. */
  private async ownedReport(caller: Caller, id: string): Promise<SavedReport> {
    const row = await this.prisma.savedReport.findUnique({ where: { id } });
    if (!row || row.ownerId !== caller.userId) throw notFound('Rapor');
    return toReport(row);
  }
}

function assertReportName(name: string): void {
  if (name.length < REPORT_LIMITS.name.min) {
    throw businessRule(
      tx(
        'server.errors.analytics.reportNameMin',
        `Rapor adı en az ${REPORT_LIMITS.name.min} karakter olmalıdır.`,
        { min: REPORT_LIMITS.name.min },
      ),
    );
  }
  if (name.length > REPORT_LIMITS.name.max) {
    throw businessRule(
      tx(
        'server.errors.analytics.reportNameMax',
        `Rapor adı en fazla ${REPORT_LIMITS.name.max} karakter olabilir.`,
        { max: REPORT_LIMITS.name.max },
      ),
    );
  }
}

function toReport(row: SavedReportRow): SavedReport {
  return {
    ...row,
    filters: row.filters as SavedReport['filters'],
    widgets: row.widgets as unknown as SavedReport['widgets'],
    schedule: (row.schedule ?? null) as SavedReport['schedule'],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
