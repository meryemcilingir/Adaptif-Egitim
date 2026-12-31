import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import { AUDIT_ACTION_LABELS, type AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId } from '../shared/core/api/mock/db/query-engine.js';
import type { PublishState } from '../shared/features/adaptive-learning/models/common.model.js';
import type { BlueprintOutcomeRow } from '../shared/features/adaptive-learning/models/blueprint.model.js';
import {
  DEFAULT_EXAM_RULES,
  EXAM_LIMITS,
  type Exam,
  type ExamDetail,
  type ExamPublishEvent,
  type ExamQuestionRef,
  type ExamRules,
  type ExamStatistics,
} from '../shared/features/adaptive-learning/models/exam.model.js';
import { summarizeBlueprint } from '../shared/features/adaptive-learning/domain/blueprint.rules.js';
import { buildConstraintSnapshot } from '../shared/features/adaptive-learning/domain/exam-validation.js';
import { examRuntimeStatus } from '../shared/features/adaptive-learning/domain/exam-runtime.js';
import { isEditable } from '../shared/features/adaptive-learning/domain/publish-workflow.js';
import {
  renumber,
  selectQuestions,
  totalPointsOf,
} from '../shared/features/adaptive-learning/domain/question-selector.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import {
  FieldValidator,
  newId,
  readNumber,
  readStringArray,
  readText,
  sameCode,
} from '../catalog/field-validation.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore } from '../common/crud/entity-store.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ExamContext } from './exam-context.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'exam.restored',
  REVIEW: 'exam.review_requested',
  PUBLISHED: 'exam.published',
  ARCHIVED: 'exam.archived',
};

const EXAM_DATE_FIELDS = [
  'createdAt',
  'updatedAt',
  'publishedAt',
  'archivedAt',
  'opensAt',
  'closesAt',
] as const;

/**
 * Sınav — mock `exam.handlers.ts`.
 *
 * Ortak CRUD + yayın akışı; otomatik soru seçimi (BR-05), canlı doğrulama,
 * soru listesi düzenleme, kopyalama ve zengin detay. Doğrulama motoru ve seçici
 * frontend'le ortaktır (`domain/exam-validation.ts`, `domain/question-selector.ts`).
 */
@Injectable()
export class ExamsService {
  readonly crud: CrudService<Exam>;
  private readonly store: EntityStore<Exam>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly context: ExamContext,
    private readonly audit: AuditService,
  ) {
    this.store = new EntityStore<Exam>(prisma.exam, EXAM_DATE_FIELDS);

    this.crud = new CrudService<Exam>(
      {
        store: this.store,
        entityLabel: tx('server.entities.exam', 'Sınav'),
        auditType: 'Exam',

        query: () => ({
          searchable: (exam) => [exam.title, exam.description],
          filters: {
            courseId: equals<Exam>((exam) => exam.courseId),
            blueprintId: equals<Exam>((exam) => exam.blueprintId ?? ''),
            state: inList<Exam>((exam) => exam.state),
            cohortId: includesId<Exam>((exam) => exam.cohortIds),
          },
          sorters: {
            totalPoints: (exam) => exam.totalPoints,
            durationMinutes: (exam) => exam.durationMinutes,
            questionCount: (exam) => exam.questions.length,
            opensAt: (exam) => Date.parse(exam.opensAt),
          },
          defaultSort: { field: 'updatedAt', direction: 'desc' },
        }),

        scope: (caller, exam) =>
          isWithinScope(caller, { courseId: exam.courseId, cohortIds: exam.cohortIds }),

        labelOf: (exam) => exam.title,

        create: async (body, caller, now) => {
          await this.validate(body, null);
          const at = now.toISOString();

          return {
            id: newId('exm'),
            ...writableFields(body),
            questions: [],
            totalPoints: 0,
            state: 'DRAFT',
            publishedAt: null,
            archivedAt: null,
            attemptCount: 0,
            createdAt: at,
            updatedAt: at,
            version: 1,
            createdBy: caller.userId,
            updatedBy: caller.userId,
          };
        },

        update: async (existing, body, caller, now) => {
          await this.validate(body, existing.id);
          return {
            ...existing,
            ...writableFields(body),
            version: existing.version + 1,
            updatedAt: now.toISOString(),
            updatedBy: caller.userId,
          };
        },

        changesOf: (before, after) =>
          diffFields(before, after, [
            { key: 'title', label: 'Ad' },
            { key: 'description', label: 'Açıklama' },
            { key: 'blueprintId', label: 'Blueprint' },
            { key: 'durationMinutes', label: 'Süre (dk)' },
            { key: 'opensAt', label: 'Açılış' },
            { key: 'closesAt', label: 'Kapanış' },
            { key: 'cohortIds', label: 'Gruplar' },
            { key: 'totalPoints', label: 'Toplam puan' },
          ]),

        assertDeletable: async (exam) => {
          if (exam.attemptCount > 0) {
            throw businessRule(
              tx(
                'server.errors.exams.hasAttempts',
                `Bu sınava ${exam.attemptCount} deneme yapılmış. Silmek yerine arşivleyin.`,
                { attemptCount: exam.attemptCount },
              ),
              {
                attemptCount: exam.attemptCount,
              },
            );
          }
        },

        // Yayına almadan önce doğrulama motoru bir kez daha çalışır (BR-04).
        assertPublishable: async (exam) => {
          const result = buildConstraintSnapshot(
            await this.context.validationInput(exam),
          ).validation;
          if (!result.publishReady) {
            const first = result.issues.find((issue) => issue.severity === 'error');
            throw businessRule(
              tx(
                'server.errors.exams.cannotPublish',
                `Sınav yayına alınamaz: ${first?.message ?? 'doğrulama kuralları sağlanmıyor.'}`,
                { first: first?.message ?? 'doğrulama kuralları sağlanmıyor.' },
              ),
              {
                issues: result.issues,
              },
            );
          }
        },

        auditActions: {
          created: 'exam.created',
          updated: 'exam.updated',
          deleted: 'exam.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },
      },
      audit,
    );
  }

  /** Detay: sınav + sorular + kısıtlar + yayın geçmişi + istatistik + çalışma durumu. */
  async detail(caller: Caller, id: string): Promise<ExamDetail> {
    const exam = await this.findAccessible(caller, id);

    const [
      course,
      cohorts,
      blueprint,
      courseOutcomes,
      questions,
      constraints,
      publishHistory,
      statistics,
    ] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: exam.courseId },
        select: { code: true, name: true },
      }),
      this.prisma.cohort.findMany({
        where: { id: { in: [...exam.cohortIds] } },
        select: { id: true, name: true },
      }),
      exam.blueprintId
        ? this.prisma.examBlueprint.findUnique({ where: { id: exam.blueprintId } })
        : null,
      this.prisma.learningOutcome.findMany({
        where: { courseId: exam.courseId },
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
      this.context.questionViews(exam.questions),
      this.context.validationInput(exam).then(buildConstraintSnapshot),
      this.publishHistory(exam.id),
      this.statistics(exam.id),
    ]);

    const cohortName = new Map(cohorts.map((cohort) => [cohort.id, cohort.name]));
    const usedOutcomeIds = [...new Set(questions.flatMap((question) => question.outcomeIds))];
    const usedOutcomes = await this.prisma.learningOutcome.findMany({
      where: { id: { in: usedOutcomeIds } },
      select: { id: true, code: true, title: true },
    });
    const outcomeById = new Map(usedOutcomes.map((outcome) => [outcome.id, outcome]));
    const outcomeIds = courseOutcomes.map((outcome) => outcome.id);
    const summary = blueprint
      ? summarizeBlueprint(
          {
            rows: blueprint.rows as unknown as BlueprintOutcomeRow[],
            targetTotalPoints: blueprint.targetTotalPoints,
            targetDurationMinutes: blueprint.targetDurationMinutes,
          },
          outcomeIds,
        )
      : null;

    return {
      exam,
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      cohortNames: exam.cohortIds
        .map((cohortId) => cohortName.get(cohortId))
        .filter((name): name is string => name !== undefined),
      blueprintName: blueprint?.name ?? null,
      blueprintSummary:
        blueprint && summary
          ? {
              totalQuestions: summary.totalQuestions,
              targetTotalPoints: blueprint.targetTotalPoints,
              coveragePercent: summary.coveragePercent,
            }
          : null,
      questions,
      outcomes: usedOutcomeIds.flatMap((outcomeId) => {
        const outcome = outcomeById.get(outcomeId);
        return outcome ? [outcome] : [];
      }),
      constraints,
      publishHistory,
      statistics,
      runtimeStatus: examRuntimeStatus(exam, Date.now()),
      isEditable: isEditable(exam.state),
    };
  }

  /** Kaydedilmiş hâlin doğrulaması (yenile/paylaş sonrası tutarlılık için). */
  async constraints(caller: Caller, id: string) {
    const exam = await this.findAccessible(caller, id);
    return buildConstraintSnapshot(await this.context.validationInput(exam));
  }

  /**
   * Blueprint'e göre otomatik soru seçimi (BR-05). `replace=true` mevcut seçimi
   * sıfırlar; aksi hâlde eldeki sorular korunur, yalnızca eksik hücreler tamamlanır.
   */
  async autoSelect(caller: Caller, id: string, body: unknown) {
    const exam = await this.findAccessible(caller, id);
    assertQuestionsEditable(exam);

    if (!exam.blueprintId)
      throw businessRule(
        tx(
          'server.errors.exams.autoNeedsBlueprint',
          'Otomatik seçim için önce bir blueprint seçmelisiniz.',
        ),
      );
    const blueprint = await this.prisma.examBlueprint.findUnique({
      where: { id: exam.blueprintId },
    });
    if (!blueprint)
      throw businessRule(
        tx('server.errors.exams.blueprintMissing', 'Sınava bağlı blueprint bulunamadı.'),
      );

    const replace = (body as { replace?: unknown } | null)?.replace === true;
    const pool = await this.context.selectionPool(exam.courseId);

    const result = selectQuestions({
      rows: blueprint.rows as unknown as BlueprintOutcomeRow[],
      questions: pool.questions,
      existing: replace ? [] : exam.questions,
      versionIdByQuestion: pool.versionIdByQuestion,
    });

    const updated = await this.saveQuestions(exam, result.questions, caller.userId);
    const [questions, constraints] = await Promise.all([
      this.context.questionViews(updated.questions),
      this.context.validationInput(updated).then(buildConstraintSnapshot),
    ]);

    return {
      exam: updated,
      questions,
      shortfalls: result.shortfalls,
      addedCount: result.addedCount,
      constraints,
    };
  }

  /** Soru listesini elle günceller (ekleme, çıkarma, sıralama). */
  async setQuestions(caller: Caller, id: string, body: unknown) {
    const exam = await this.findAccessible(caller, id);
    assertQuestionsEditable(exam);

    const questionIds = readStringArray(body, 'questionIds');
    if (questionIds.length > EXAM_LIMITS.questionCount.max) {
      throw validation(
        tx(
          'server.errors.exams.questionMax',
          `Bir sınavda en fazla ${EXAM_LIMITS.questionCount.max} soru olabilir.`,
          { max: EXAM_LIMITS.questionCount.max },
        ),
      );
    }

    const pool = await this.context.selectionPool(exam.courseId);
    const byId = new Map(pool.questions.map((question) => [question.id, question] as const));

    // Havuz dışındaki (yayında olmayan, başka derse ait, snapshot'ı olmayan) soru sessizce düşer.
    const refs: ExamQuestionRef[] = questionIds.flatMap((questionId, index) => {
      const question = byId.get(questionId);
      const version = pool.versionIdByQuestion.get(questionId);
      if (!question || !version) return [];
      return [
        {
          questionId,
          questionVersionId: version.id,
          versionNumber: version.versionNumber,
          order: index + 1,
          points: question.points,
        },
      ];
    });

    const updated = await this.saveQuestions(exam, refs, caller.userId);
    const [questions, constraints] = await Promise.all([
      this.context.questionViews(updated.questions),
      this.context.validationInput(updated).then(buildConstraintSnapshot),
    ]);
    return { exam: updated, questions, constraints };
  }

  /**
   * Kopyalama. `mode=clone` sorularıyla (aynı plan başka bir gruba),
   * `mode=duplicate` yalnızca iskeleti kopyalar.
   */
  async duplicate(caller: Caller, id: string, body: unknown, request: Request): Promise<Exam> {
    const source = await this.findAccessible(caller, id);

    const raw = body as { mode?: unknown; cohortIds?: unknown } | null;
    const withQuestions = String(raw?.mode ?? 'clone') === 'clone';
    const cohortIds = Array.isArray(raw?.cohortIds)
      ? raw.cohortIds.filter((cohortId): cohortId is string => typeof cohortId === 'string')
      : source.cohortIds;

    const at = new Date().toISOString();
    const questions = withQuestions ? renumber(source.questions) : [];

    const copy: Exam = {
      ...source,
      id: newId('exm'),
      title: await this.uniqueTitle(source.courseId, source.title),
      cohortIds,
      questions,
      totalPoints: totalPointsOf(questions),
      state: 'DRAFT',
      publishedAt: null,
      archivedAt: null,
      attemptCount: 0,
      createdAt: at,
      updatedAt: at,
      version: 1,
      createdBy: caller.userId,
      updatedBy: caller.userId,
    };

    await this.store.insert(copy);
    await this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action: 'exam.duplicated',
      target: { type: 'Exam', id: copy.id, label: copy.title },
      reason: `Kaynak: ${source.title}`,
      request,
    });
    return (await this.store.findById(copy.id)) ?? copy;
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async findAccessible(caller: Caller, id: string): Promise<Exam> {
    const exam = await this.store.findById(id);
    if (!exam) throw notFound(tx('server.entities.exam', 'Sınav'));
    if (!isWithinScope(caller, { courseId: exam.courseId, cohortIds: exam.cohortIds })) {
      throw businessRule(tx('server.errors.exams.outOfScope', 'Bu sınav kapsamınız dışında.'));
    }
    return exam;
  }

  /** Soru listesini kaydeder, toplam puanı yeniden hesaplar (iyimser kilitle). */
  private async saveQuestions(
    exam: Exam,
    refs: readonly ExamQuestionRef[],
    userId: string,
  ): Promise<Exam> {
    const ordered = renumber(refs);
    const { count } = await this.prisma.exam.updateMany({
      where: { id: exam.id, version: exam.version },
      data: {
        questions: ordered.map((ref) => ({ ...ref })),
        totalPoints: totalPointsOf(ordered),
        version: exam.version + 1,
        updatedAt: new Date(),
        updatedBy: userId,
      },
    });
    if (count === 0) {
      throw conflict(
        tx(
          'server.errors.exams.conflict',
          'Bu sınav siz düzenlerken başka bir yerde değiştirildi. Sayfayı yenileyip tekrar deneyin.',
        ),
        { actualVersion: exam.version },
      );
    }
    return (await this.store.findById(exam.id))!;
  }

  /** Yayın geçmişi denetim kaydından okunur — ayrı tablo tutulmaz. */
  private async publishHistory(examId: string): Promise<ExamPublishEvent[]> {
    const events = await this.prisma.auditEvent.findMany({
      where: { targetId: examId, targetType: 'Exam' },
      orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      take: 12,
    });
    return events.map((event) => ({
      id: event.id,
      action: event.action as AuditAction,
      actionLabel: AUDIT_ACTION_LABELS[event.action as AuditAction] ?? event.action,
      actorName: event.actorName,
      reason: event.reason,
      at: event.createdAt.toISOString(),
    }));
  }

  /** Sınav istatistikleri — deneme kayıtlarından (5. adımda deneme uçları taşınır). */
  private async statistics(examId: string): Promise<ExamStatistics> {
    const attempts = await this.prisma.attempt.findMany({
      where: { examId },
      select: { scorePercent: true, passed: true, durationSeconds: true },
    });
    if (attempts.length === 0) {
      return {
        attemptCount: 0,
        averageScorePercent: null,
        passRatePercent: null,
        averageDurationMinutes: null,
      };
    }

    const average = (values: readonly number[]) =>
      Math.round(values.reduce((sum, value) => sum + value, 0) / values.length);

    return {
      attemptCount: attempts.length,
      averageScorePercent: average(attempts.map((attempt) => attempt.scorePercent)),
      passRatePercent: Math.round(
        (attempts.filter((attempt) => attempt.passed).length / attempts.length) * 100,
      ),
      averageDurationMinutes: average(
        attempts.map((attempt) => Math.round(attempt.durationSeconds / 60)),
      ),
    };
  }

  private async uniqueTitle(courseId: string, baseTitle: string): Promise<string> {
    const taken = new Set(
      (await this.prisma.exam.findMany({ where: { courseId }, select: { title: true } })).map(
        (exam) => exam.title.toLocaleLowerCase('tr-TR'),
      ),
    );
    for (let suffix = 1; suffix < 50; suffix++) {
      const candidate = `${baseTitle} (kopya ${suffix})`.slice(0, EXAM_LIMITS.title.max);
      if (!taken.has(candidate.toLocaleLowerCase('tr-TR'))) return candidate;
    }
    return `${baseTitle} (${Date.now().toString(36)})`.slice(0, EXAM_LIMITS.title.max);
  }

  private async validate(body: unknown, currentId: string | null): Promise<void> {
    const courseId = readText(body, 'courseId');
    const cohortIds = readStringArray(body, 'cohortIds');
    const blueprintId = readText(body, 'blueprintId');

    const [course, siblings, blueprint] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: courseId } }),
      this.prisma.exam.findMany({ where: { courseId }, select: { id: true, title: true } }),
      blueprintId
        ? this.prisma.examBlueprint.findUnique({
            where: { id: blueprintId },
            select: { courseId: true },
          })
        : null,
    ]);

    new FieldValidator(body as Record<string, unknown> | null)
      .text('title', tx('server.fields.examName', 'Sınav adı'), EXAM_LIMITS.title)
      .unique('title', tx('server.fields.examName', 'Sınav adı'), (value) =>
        siblings.some((exam) => exam.id !== currentId && sameCode(exam.title, value)),
      )
      .text('description', tx('server.fields.description', 'Açıklama'), EXAM_LIMITS.description, {
        required: false,
      })
      .text('instructions', tx('server.fields.instructions', 'Yönerge'), EXAM_LIMITS.instructions, {
        required: false,
      })
      .reference('courseId', tx('server.fields.course', 'Ders'), () => course !== null)
      .integer(
        'durationMinutes',
        tx('server.fields.examDuration', 'Sınav süresi'),
        EXAM_LIMITS.durationMinutes,
      )
      /*
       * "En az bir gruba atanmalı" burada zorunlu DEĞİL: sınav boş bir taslakla
       * başlar; kural yayın öncesi doğrulama motorunda (BR-04) uygulanır.
       */
      .custom(
        'cohortIds',
        tx('server.errors.exams.cohortsCourse', 'Seçilen gruplardan bazıları bu derse atanmamış.'),
        cohortIds.every((cohortId) => (course?.cohortIds ?? []).includes(cohortId)),
      )
      .custom(
        'blueprintId',
        tx('server.errors.exams.blueprintCourse', 'Seçilen blueprint bu derse ait değil.'),
        !blueprintId || blueprint?.courseId === courseId,
      )
      .custom(
        'opensAt',
        tx('server.errors.exams.opensRequired', 'Açılış tarihi zorunludur.'),
        readText(body, 'opensAt').length > 0,
      )
      .custom(
        'closesAt',
        tx(
          'server.errors.exams.closesAfterOpens',
          'Kapanış tarihi açılış tarihinden sonra olmalıdır.',
        ),
        isWindowValid(readText(body, 'opensAt'), readText(body, 'closesAt')),
      )
      .assert();
  }
}

/** Yayındaki/arşivdeki sınavın soruları değiştirilemez (BR-21). */
function assertQuestionsEditable(exam: Exam): void {
  if (!isEditable(exam.state)) {
    throw businessRule(
      tx(
        'server.errors.exams.publishedQuestions',
        'Yayındaki bir sınavın soruları değiştirilemez. Önce taslağa geri alın veya kopyalayın.',
      ),
      {
        state: exam.state,
      },
    );
  }
}

function writableFields(body: unknown) {
  return {
    title: readText(body, 'title'),
    description: readText(body, 'description'),
    instructions: readText(body, 'instructions'),
    courseId: readText(body, 'courseId'),
    blueprintId: readText(body, 'blueprintId') || null,
    cohortIds: readStringArray(body, 'cohortIds'),
    durationMinutes: readNumber(body, 'durationMinutes', 60),
    opensAt: readText(body, 'opensAt'),
    closesAt: readText(body, 'closesAt'),
    rules: readRules(body),
  };
}

function readRules(body: unknown): ExamRules {
  const raw = (body as Record<string, unknown> | null)?.['rules'];
  if (typeof raw !== 'object' || raw === null) return DEFAULT_EXAM_RULES;

  const rules = raw as Record<string, unknown>;
  return {
    shuffleQuestions: rules['shuffleQuestions'] === true,
    shuffleOptions: rules['shuffleOptions'] === true,
    allowBackNavigation: rules['allowBackNavigation'] !== false,
    showResultImmediately: rules['showResultImmediately'] === true,
    passingScore: clamp(
      Number(rules['passingScore'] ?? DEFAULT_EXAM_RULES.passingScore),
      EXAM_LIMITS.passingScore.min,
      EXAM_LIMITS.passingScore.max,
    ),
    maxAttempts: clamp(
      Number(rules['maxAttempts'] ?? DEFAULT_EXAM_RULES.maxAttempts),
      EXAM_LIMITS.maxAttempts.min,
      EXAM_LIMITS.maxAttempts.max,
    ),
    autoSubmit: rules['autoSubmit'] !== false,
  };
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isWindowValid(opensAt: string, closesAt: string): boolean {
  const opens = Date.parse(opensAt);
  const closes = Date.parse(closesAt);
  if (Number.isNaN(opens) || Number.isNaN(closes)) return false;
  return closes > opens;
}
