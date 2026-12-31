import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import {
  CONTENT_BULK_ACTIONS,
  defaultProgress,
  type BulkActionResult,
  type ContentBulkAction,
  type ContentDetail,
  type ContentItem,
  type ContentProgress,
  type ContentProgressState,
  type RelatedContent,
} from '../shared/features/adaptive-learning/models/content-item.model.js';
import type { Course } from '../shared/features/adaptive-learning/models/course.model.js';
import type { Exam } from '../shared/features/adaptive-learning/models/exam.model.js';
import type { LearningOutcome } from '../shared/features/adaptive-learning/models/learning-outcome.model.js';
import type { LearningPathOverview } from '../shared/features/adaptive-learning/models/learning-path.model.js';
import type { MasteryScore } from '../shared/features/adaptive-learning/models/mastery.model.js';
import type { Recommendation } from '../shared/features/adaptive-learning/models/recommendation.model.js';
import type { PublishState } from '../shared/features/adaptive-learning/models/common.model.js';
import { evaluateUnlock } from '../shared/features/adaptive-learning/domain/learning-rules.js';
import { byTypeOrder } from '../shared/features/adaptive-learning/domain/recommendation.engine.js';
import {
  buildStudentLearningContext,
  buildStudentPaths,
  buildStudentRecommendations,
} from '../shared/core/api/mock/handlers/learning/learning-context.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import { ContentsService, isContentVisible } from '../catalog/contents.service.js';
import { newId } from '../catalog/field-validation.js';
import { EntityStore, PUBLISHABLE_DATE_FIELDS } from '../common/crud/entity-store.js';
import { HttpError, forbidden, notFound, validation } from '../common/errors/api-exception.js';
import { requestDb } from '../common/request-db.js';
import type {
  ContentProgress as ProgressRow,
  MasteryScore as MasteryRow,
} from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

/**
 * Öğrenme yolu, öneriler, içerik detayı/ilerlemesi ve içerik toplu işlemleri
 * — mock `learning.handlers.ts`.
 *
 * Öğrenme yolu ve öneriler TÜRETİLMİŞ veridir; saklanmaz. Öğrenciye özel
 * girdiler (grup dersleri, içerikler, ilerleme, ustalık, yaklaşan sınavlar)
 * SQL ile yalnızca o öğrenci için çekilir ve frontend'le ortak derleyiciye
 * (`learning-context.ts`) verilir; hesaplama ortak domain fonksiyonlarındadır.
 */
@Injectable()
export class LearningService {
  private readonly courses: EntityStore<Course>;
  private readonly outcomes: EntityStore<LearningOutcome>;
  private readonly contents: EntityStore<ContentItem>;
  private readonly exams: EntityStore<Exam>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly contentsService: ContentsService,
  ) {
    this.courses = new EntityStore<Course>(prisma.course, PUBLISHABLE_DATE_FIELDS);
    this.outcomes = new EntityStore<LearningOutcome>(
      prisma.learningOutcome,
      PUBLISHABLE_DATE_FIELDS,
    );
    this.contents = new EntityStore<ContentItem>(prisma.contentItem, PUBLISHABLE_DATE_FIELDS);
    this.exams = new EntityStore<Exam>(prisma.exam, [
      ...PUBLISHABLE_DATE_FIELDS,
      'opensAt',
      'closesAt',
    ]);
  }

  /** Öğrencinin derslerindeki öğrenme yolları; `courseId` ile daraltılır. */
  async path(
    caller: Caller,
    studentId: string | undefined,
    courseId: string | undefined,
  ): Promise<LearningPathOverview> {
    const learning = await this.learningContext(await this.resolveStudent(caller, studentId));
    const paths = buildStudentPaths(learning).filter(
      (path) => !courseId || path.courseId === courseId,
    );
    return { paths, generatedAt: learning.nowIso };
  }

  async recommendations(
    caller: Caller,
    studentId: string | undefined,
    limit: string | undefined,
  ): Promise<Recommendation[]> {
    const learning = await this.learningContext(await this.resolveStudent(caller, studentId));
    const parsed = Number(limit ?? 8);
    return buildStudentRecommendations(learning, Number.isFinite(parsed) ? parsed : 8);
  }

  /** İçerik detay ekranı: içerik + ders + kazanım + önkoşul + ilerleme + kardeş içerikler. */
  async contentDetail(caller: Caller, id: string): Promise<ContentDetail> {
    const content = await this.contents.findById(id);
    if (!content) throw notFound(tx('server.entities.content', 'İçerik'));
    if (!isContentVisible(caller, content))
      throw forbidden(
        tx('server.errors.learning.contentOutOfScope', 'Bu içerik kapsamınız dışında.'),
      );

    const isStudent = caller.role === 'STUDENT';
    const [outcomes, course, siblings, progressRows, masteryRows] = await Promise.all([
      this.outcomes.all(),
      this.prisma.course.findUnique({
        where: { id: content.courseId },
        select: { code: true, name: true },
      }),
      this.contents.all({
        outcomeId: content.outcomeId,
        state: 'PUBLISHED',
        NOT: { id: content.id },
      }),
      isStudent
        ? this.prisma.contentProgress.findMany({
            where: { studentId: caller.userId },
            orderBy: { seq: 'asc' },
          })
        : [],
      isStudent
        ? this.prisma.masteryScore.findMany({
            where: { studentId: caller.userId },
            orderBy: { seq: 'asc' },
          })
        : [],
    ]);
    const outcomeById = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
    const outcome = outcomeById.get(content.outcomeId);
    const progressByContent = new Map(progressRows.map((row) => [row.contentId, toProgress(row)]));

    // Kilit yalnızca öğrenci için anlamlıdır; eğitmen tüm içeriği görür.
    const unlock = isStudent
      ? evaluateUnlock(
          content.outcomeId,
          new Map(outcomes.map((item) => [item.id, item.prerequisiteIds] as const)),
          new Map(masteryRows.map((score) => [score.outcomeId, score.score] as const)),
        )
      : { unlocked: true, missingOutcomeIds: [] as readonly string[] };

    // Kilit kazanım düzeyindedir: kardeş içerikler bu içerikle aynı kilidi taşır.
    const relatedContents: RelatedContent[] = [...siblings].sort(byTypeOrder).map((item) => ({
      id: item.id,
      title: item.title,
      type: item.type,
      estimatedDurationMinutes: item.estimatedDurationMinutes,
      state: relatedState(progressByContent.get(item.id)?.state, !unlock.unlocked),
      locked: !unlock.unlocked,
    }));

    const ref = (item: LearningOutcome) => ({ id: item.id, code: item.code, title: item.title });

    return {
      content,
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      outcome: outcome ? ref(outcome) : null,
      prerequisiteOutcomes: (outcome?.prerequisiteIds ?? [])
        .map((prerequisiteId) => outcomeById.get(prerequisiteId))
        .filter((item) => item !== undefined)
        .map(ref),
      progress: progressByContent.get(content.id) ?? defaultProgress(content.id, caller.userId),
      locked: !unlock.unlocked,
      lockedByLabel: unlock.unlocked
        ? null
        : unlock.missingOutcomeIds
            .map((missing) => outcomeById.get(missing)?.code ?? missing)
            .join(', '),
      relatedContents,
      // "Sıradaki" yalnızca öğrenci için anlamlıdır.
      nextContent: isStudent
        ? (relatedContents.find((item) => !item.locked && item.state !== 'completed') ?? null)
        : null,
    };
  }

  /**
   * İlerleme kaydı (başlat / güncelle / tamamla). %100 → `completed`.
   *
   * Mock'tan fark: öğrenci yalnızca GÖREBİLDİĞİ (kayıtlı olduğu dersteki)
   * içeriğe ilerleme yazabilir; mock her yayındaki içeriğe izin veriyordu.
   * Süre birikimi veritabanında atomik artırımla yapılır (iki sekme kaybetmez).
   */
  async saveProgress(caller: Caller, id: string, body: unknown): Promise<ContentProgress> {
    if (caller.role !== 'STUDENT')
      throw forbidden(
        tx(
          'server.errors.learning.studentOnly',
          'İlerleme yalnızca öğrenci hesabıyla kaydedilebilir.',
        ),
      );

    const content = await this.contents.findById(id);
    if (!content) throw notFound(tx('server.entities.content', 'İçerik'));
    if (!isContentVisible(caller, content))
      throw forbidden(
        tx('server.errors.learning.contentOutOfScope', 'Bu içerik kapsamınız dışında.'),
      );
    if (content.state !== 'PUBLISHED')
      throw validation(
        tx(
          'server.errors.learning.unpublished',
          'Yayınlanmamış bir içerik için ilerleme kaydedilemez.',
        ),
      );

    const raw = (body ?? {}) as Record<string, unknown>;
    const completionPercent = clamp(Number(raw['completionPercent'] ?? 0), 0, 100);
    const spentMinutes = Math.max(0, Math.round(Number(raw['spentMinutes'] ?? 0)));
    const rawScore = raw['scorePercent'];
    const scorePercent =
      rawScore === null || rawScore === undefined ? null : clamp(Number(rawScore), 0, 100);

    if (
      !Number.isFinite(completionPercent) ||
      !Number.isFinite(spentMinutes) ||
      Number.isNaN(scorePercent ?? 0)
    ) {
      throw validation(
        tx('server.errors.learning.numeric', 'İlerleme değerleri sayısal olmalıdır.'),
      );
    }

    const now = new Date();
    const completed = completionPercent >= 100;
    const key = { contentId_studentId: { contentId: content.id, studentId: caller.userId } };

    for (let attempt = 0; attempt < 2; attempt++) {
      const existing = await this.prisma.contentProgress.findUnique({ where: key });
      if (existing) {
        const row = await this.prisma.contentProgress.update({
          where: key,
          data: {
            state: completed ? 'completed' : 'in_progress',
            completionPercent: completed ? 100 : completionPercent,
            // Süre birikimlidir; istemci her seferinde o oturumun süresini gönderir.
            spentMinutes: { increment: spentMinutes },
            completedAt: completed ? (existing.completedAt ?? now) : null,
            lastAccessedAt: now,
            scorePercent: scorePercent ?? existing.scorePercent,
          },
        });
        return toProgress(row);
      }
      try {
        const row = await this.prisma.contentProgress.create({
          data: {
            id: newId('cpr'),
            contentId: content.id,
            studentId: caller.userId,
            state: completed ? 'completed' : 'in_progress',
            completionPercent: completed ? 100 : completionPercent,
            spentMinutes,
            startedAt: now,
            completedAt: completed ? now : null,
            lastAccessedAt: now,
            scorePercent,
          },
        });
        return toProgress(row);
      } catch (error) {
        // Aynı anda ilk kayıt iki kez geldi: ikinci tur güncelleme yapar.
        if ((error as { code?: string }).code !== 'P2002') throw error;
      }
    }
    throw validation(
      tx('server.errors.learning.saveFailed', 'İlerleme kaydedilemedi; lütfen tekrar deneyin.'),
    );
  }

  /**
   * İçerik toplu işlemleri — kısmi başarı raporlanır.
   *
   * Mock'tan fark: her satır TEKİL işlemle aynı kurallardan geçer (ortak
   * `CrudService`). Mock toplu yayında "kazanımı yayında olmalı" kuralını
   * atlıyor ve denetim kaydı yazmıyordu; artık ikisi de uygulanır.
   */
  async bulk(caller: Caller, body: unknown, request: Request): Promise<BulkActionResult> {
    const raw = body as { ids?: unknown; action?: unknown } | null;
    const ids = Array.isArray(raw?.ids)
      ? raw.ids.filter((id): id is string => typeof id === 'string')
      : [];
    const action = raw?.action as ContentBulkAction;

    if (ids.length === 0)
      throw validation(
        tx('server.errors.learning.bulkNoSelection', 'İşlem uygulanacak içerik seçilmedi.'),
      );
    if (!CONTENT_BULK_ACTIONS.includes(action))
      throw validation(
        tx('server.errors.learning.bulkInvalidAction', 'Geçersiz toplu işlem türü.'),
      );

    const succeeded: string[] = [];
    const failed: { id: string; title: string; reason: string }[] = [];

    for (const id of ids) {
      const content = await this.contents.findById(id);
      if (!content) {
        failed.push({
          id,
          title: id,
          reason: tx('server.errors.learning.contentNotFound', 'İçerik bulunamadı.'),
        });
        continue;
      }
      if (!isContentVisible(caller, content)) {
        failed.push({
          id,
          title: content.title,
          reason: tx('server.errors.learning.contentOutOfScope', 'Bu içerik kapsamınız dışında.'),
        });
        continue;
      }

      try {
        if (action === 'delete') {
          await this.contentsService.crud.remove(caller, id, request);
        } else {
          const target: PublishState =
            action === 'publish' ? 'PUBLISHED' : action === 'archive' ? 'ARCHIVED' : 'DRAFT';
          await this.contentsService.crud.transition(caller, id, { state: target }, request);
        }
        succeeded.push(id);
      } catch (error) {
        if (!(error instanceof HttpError)) throw error;
        failed.push({ id, title: content.title, reason: error.message });
      }
    }

    return { succeeded, failed };
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  /**
   * Öğrenme verisi kimin için? Öğrenci daima kendisi; eğitmen/koordinatör
   * `studentId` ile kapsamındaki bir öğrenciyi inceleyebilir.
   */
  private async resolveStudent(caller: Caller, requested: string | undefined): Promise<string> {
    if (!requested || requested === caller.userId) return caller.userId;
    if (caller.role === 'STUDENT')
      throw forbidden(
        tx(
          'server.errors.learning.otherStudentPath',
          'Başka bir öğrencinin öğrenme yolunu görüntüleyemezsiniz.',
        ),
      );

    const student = await this.prisma.user.findUnique({
      where: { id: requested },
      select: { id: true, cohortIds: true },
    });
    if (!student) throw notFound(tx('server.entities.student', 'Öğrenci'));
    if (!isWithinScope(caller, { ownerId: student.id, cohortIds: student.cohortIds })) {
      throw forbidden(
        tx('server.errors.learning.studentOutOfScope', 'Bu öğrenci kapsamınız dışında.'),
      );
    }
    return student.id;
  }

  /** Öğrenciye özel girdiler — yalnızca o öğrencinin satırları okunur. */
  private async learningContext(studentId: string) {
    const student = await this.prisma.user.findUnique({
      where: { id: studentId },
      select: { id: true, cohortIds: true },
    });
    const cohortIds = student?.cohortIds ?? [];

    const courses = await this.courses.all({ cohortIds: { hasSome: cohortIds } });
    const courseIds = courses.map((course) => course.id);

    const [outcomes, contents, progress, mastery, exams] = await Promise.all([
      this.outcomes.all({ courseId: { in: courseIds } }),
      this.contents.all({ courseId: { in: courseIds } }),
      this.prisma.contentProgress.findMany({ where: { studentId }, orderBy: { seq: 'asc' } }),
      this.prisma.masteryScore.findMany({ where: { studentId }, orderBy: { seq: 'asc' } }),
      this.exams.all({ courseId: { in: courseIds } }),
    ]);

    const db = requestDb({
      users: student ? [{ ...student } as never] : [],
      courses,
      outcomes,
      contents,
      contentProgress: progress.map(toProgress),
      masteryScores: mastery.map(toMastery),
      exams,
    });
    return buildStudentLearningContext(db, studentId, Date.now());
  }
}

function toProgress({ seq: _seq, ...row }: ProgressRow): ContentProgress {
  const iso = (value: Date | null) => (value ? value.toISOString() : null);
  return {
    ...row,
    state: row.state as ContentProgressState,
    startedAt: iso(row.startedAt),
    completedAt: iso(row.completedAt),
    lastAccessedAt: iso(row.lastAccessedAt),
  };
}

function toMastery({ seq: _seq, ...row }: MasteryRow): MasteryScore {
  return {
    ...row,
    band: row.band as MasteryScore['band'],
    inputs: row.inputs as unknown as MasteryScore['inputs'],
    calculatedAt: row.calculatedAt.toISOString(),
  };
}

/** Kilit, kayıtlı ilerlemeyi EZER: açılmamış kazanımın içeriği "kilitli" görünür. */
function relatedState(
  recorded: ContentProgressState | undefined,
  locked: boolean,
): ContentProgressState {
  if (locked) return 'locked';
  return recorded ?? 'not_started';
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, Math.round(value)));
}
