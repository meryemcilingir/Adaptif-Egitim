import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';

import type { FakeDb } from '../shared/core/api/mock/db/fake-db.js';
import { requestDb, type RequestDbData } from '../common/request-db.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Analitik raporları ve rol panelleri için okunur veri kümesi.
 *
 * Raporlar (yaklaşık 5.500 satır, frontend mock'undan ortak kod olarak gelir)
 * kurum geneli toplamlar hesaplar: tüm denemeler, ustalık puanları, ilerleme…
 * Bu hesapları SQL'e birebir yeniden yazmak hem çok büyük bir iş hem de
 * sayıların mock'tan sapması için sürekli bir risk olurdu. Bunun yerine ilgili
 * tablolar okunur ve raporlara bellek-içi veritabanı olarak verilir.
 *
 * BİLİNÇLİ ÖDÜNLEŞİM (docs/BackendRoadmap.md → 7. adım):
 * Bu yöntem veri boyutuyla doğrusal büyür. Bugünkü hacimde (~11 bin satır) bir
 * yükleme onlarca milisaniyedir; yüz binler mertebesinde raporların SQL toplamlarına
 * (materialized view) taşınması gerekir.
 *
 * Bir sayfa açılırken panel birkaç analitik ucu birlikte çağırır. Kısa bir pencere
 * (varsayılan 5 sn, `ANALYTICS_DATASET_TTL_MS`) içinde gelen istekler aynı kümeyi
 * paylaşır; raporlar en fazla bu kadar eski veri gösterebilir.
 *
 * GÜVENLİK: Parola özeti kümeye ASLA girmez (mock'taki `password` alanı boş metindir).
 */
@Injectable()
export class AnalyticsDataset {
  private readonly logger = new Logger('AnalyticsDataset');
  private readonly ttlMs: number;
  private cached: { expiresAt: number; db: Promise<FakeDb> } | null = null;

  constructor(
    private readonly prisma: PrismaService,
    config: ConfigService,
  ) {
    this.ttlMs = Number(config.get('ANALYTICS_DATASET_TTL_MS') ?? 5000);
  }

  get(): Promise<FakeDb> {
    const now = Date.now();
    if (this.cached && this.cached.expiresAt > now) return this.cached.db;

    const db = this.load(now);
    this.cached = { expiresAt: now + this.ttlMs, db };
    // Yükleme başarısız olursa hata önbellekte kalmasın.
    db.catch(() => {
      this.cached = null;
    });
    return db;
  }

  private async load(now: number): Promise<FakeDb> {
    const started = Date.now();
    const p = this.prisma;
    const byId = { orderBy: { id: 'asc' as const } };
    // Kimlikleri sıralı olmayan tablolarda temel sıra ekleme sırasıdır (seed sırası = mock sırası).
    const bySeq = { orderBy: { seq: 'asc' as const } };

    const [
      users, programs, terms, cohorts, courses, outcomes, contents, contentProgress,
      questions, blueprints, exams, sessions, attempts, masteryScores, recommendations,
      itemAnalyses, savedReports, auditEvents, notifications,
      questionVersions, answerDrafts, rubrics, roleDefinitions, loginEvents, systemSettings, notificationCampaigns,
    ] = await Promise.all([
      p.user.findMany({ ...byId, omit: { passwordHash: true } }),
      p.program.findMany(byId),
      p.term.findMany(byId),
      p.cohort.findMany(byId),
      p.course.findMany(byId),
      p.learningOutcome.findMany(byId),
      p.contentItem.findMany(byId),
      p.contentProgress.findMany(bySeq),
      p.question.findMany(byId),
      p.examBlueprint.findMany(byId),
      p.exam.findMany(byId),
      p.examSession.findMany(byId),
      p.attempt.findMany(byId),
      p.masteryScore.findMany(bySeq),
      p.recommendation.findMany(bySeq),
      p.itemAnalysis.findMany(byId),
      p.savedReport.findMany(byId),
      p.auditEvent.findMany(bySeq),
      p.notification.findMany(bySeq),
      // Raporların hesaplamadığı ama yönetici panelinin "toplam kayıt" sayısına giren tablolar.
      // Mock'taki koleksiyon listesinin (`COLLECTION_NAMES`) tamamı kümede bulunur.
      p.questionVersion.findMany({ ...byId, select: { id: true, questionId: true, versionNumber: true } }),
      p.answerDraft.findMany({ ...byId, select: { id: true, sessionToken: true, questionId: true } }),
      p.rubric.findMany(byId),
      p.roleDefinition.findMany(byId),
      p.loginEvent.findMany(bySeq),
      p.systemSettings.findMany(byId),
      p.notificationCampaign.findMany(byId),
    ]);

    const data = {
      users: users.map((user) => ({ ...plain(user), password: '' })),
      programs: programs.map(plain),
      terms: terms.map(plain),
      cohorts: cohorts.map(plain),
      courses: courses.map(plain),
      outcomes: outcomes.map(plain),
      contents: contents.map(plain),
      contentProgress: contentProgress.map(plain),
      questions: questions.map(plain),
      blueprints: blueprints.map(plain),
      exams: exams.map(plain),
      // `serverNow`/`remainingMs` saklanmaz; okuma anında hesaplanır.
      sessions: sessions.map((session) => ({
        ...plain(session),
        serverNow: new Date(now).toISOString(),
        remainingMs: Math.max(0, session.expiresAt.getTime() - now),
      })),
      attempts: attempts.map(plain),
      masteryScores: masteryScores.map(plain),
      recommendations: recommendations.map(plain),
      itemAnalyses: itemAnalyses.map(plain),
      savedReports: savedReports.map(plain),
      auditEvents: auditEvents.map(plain),
      notifications: notifications.map(plain),
      questionVersions: questionVersions.map(plain),
      answerDrafts: answerDrafts.map(plain),
      rubrics: rubrics.map(plain),
      roleDefinitions: roleDefinitions.map(plain),
      loginEvents: loginEvents.map(plain),
      systemSettings: systemSettings.map(plain),
      notificationCampaigns: notificationCampaigns.map(plain),
    } as unknown as RequestDbData;

    const rows = Object.values(data).reduce((sum, list) => sum + (list?.length ?? 0), 0);
    this.logger.debug(`Analitik veri kümesi: ${rows} satır, ${Date.now() - started} ms`);
    return requestDb(data);
  }
}

/** Veritabanı satırı → frontend modeli: tarihler ISO metne çevrilir (JSON alanlar zaten nesnedir). */
function plain<T extends object>(row: T): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(row)
      // `seq` yalnızca sıralama içindir; modelde yoktur.
      .filter(([key]) => key !== 'seq')
      .map(([key, value]) => [key, value instanceof Date ? value.toISOString() : value]),
  );
}
