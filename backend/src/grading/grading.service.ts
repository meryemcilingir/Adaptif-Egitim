import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, filterValues, inList, runQuery } from '../shared/core/api/mock/db/query-engine.js';
import type { PageRequest, PageResponse } from '../shared/core/api/page-request.js';
import {
  GRADING_LIMITS,
  type Attempt,
  type AttemptAnswer,
  type AttemptDetail,
  type GradeAttemptRequest,
  type GradingAnswerView,
  type GradingQueueItem,
  type RegradeRequest,
  type ResolveConflictRequest,
  type ScoreChange,
} from '../shared/features/adaptive-learning/models/attempt.model.js';
import { emptyIntegrity } from '../shared/features/adaptive-learning/models/exam-session.model.js';
import type { Question } from '../shared/features/adaptive-learning/models/question.model.js';
import {
  computeTotals,
  nextAttemptState,
  validateGrading,
} from '../shared/features/adaptive-learning/domain/grading.rules.js';
import {
  evaluateRubric,
  normalizeScores,
} from '../shared/features/adaptive-learning/domain/rubric.calculator.js';
import {
  CONFLICT_PREFIX,
  REGRADE_PREFIX,
  buildAnswerViews,
  conflictsOf,
  manualAnswers,
  regradesOf,
} from '../shared/core/api/mock/handlers/grading/grading-context.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { assertWithinScope, isWithinScope, scopeOf } from '../auth/scope.js';
import { newId } from '../catalog/field-validation.js';
import { businessRule, conflict, notFound } from '../common/errors/api-exception.js';
import { requestDb } from '../common/request-db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { toAttempt, toQuestion, toRubric, toSession } from '../sessions/records.js';
import { tx } from '../shared/core/api/server-text.js';

type ScopeTarget = { ownerId: string; courseId: string; cohortId: string };
const targetOf = (attempt: Attempt): ScopeTarget => ({
  ownerId: attempt.studentId,
  courseId: attempt.courseId,
  cohortId: attempt.cohortId,
});

/**
 * Denemeler ve değerlendirme — mock `grading.handlers.ts` + `assessment.handlers.ts`.
 *
 * Puan İSTEMCİDEN ALINMAZ: rubrik puanı seçilen seviyelerden, toplam da
 * cevaplardan yeniden hesaplanır (BR-13). Her puan değişikliği gerekçesiyle
 * `scoreHistory`'ye ve denetim kaydına yazılır (BR-12, BR-18).
 *
 * Mock'tan farklar (güvenlik):
 *  · `regrade`, `resolve-conflict`, `release` artık veri kapsamı denetler.
 *  · Öğrenci, sonucu AÇIKLANMAMIŞ denemesinde puan, doğru/yanlış, doğru cevap,
 *    değerlendirici notu ve puan geçmişi ALMAZ (BR-49) — mock bunları gönderip
 *    yalnızca ekranda gizliyordu; doğru cevaplar ise hiç gizlenmiyordu.
 *  · Sorular, denemenin bağlı olduğu SÜRÜMÜN kopyasından gösterilir (BR-03).
 */
@Injectable()
export class GradingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /* ── Denemeler ──────────────────────────────────────────────────────── */

  async list(caller: Caller, page: PageRequest): Promise<PageResponse<Attempt>> {
    const attempts = (await this.scopedAttempts(caller)).map((attempt) =>
      redactAttempt(caller, attempt),
    );
    return runQuery(attempts, page, {
      searchable: (attempt: Attempt) => [attempt.studentName, attempt.examTitle],
      filters: {
        examId: equals<Attempt>((attempt) => attempt.examId),
        courseId: equals<Attempt>((attempt) => attempt.courseId),
        cohortId: equals<Attempt>((attempt) => attempt.cohortId),
        studentId: equals<Attempt>((attempt) => attempt.studentId),
        state: inList<Attempt>((attempt) => attempt.state),
      },
      defaultSort: { field: 'submittedAt', direction: 'desc' },
    });
  }

  async get(caller: Caller, id: string): Promise<Attempt> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));
    return redactAttempt(caller, attempt);
  }

  /** Detay: cevaplar, rubrikler, çakışmalar, çizelge, bütünlük. */
  async detail(caller: Caller, id: string): Promise<AttemptDetail> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));

    const [questions, student, cohort, course, sessionRow] = await Promise.all([
      this.questionsOf([attempt]),
      this.prisma.user.findUnique({ where: { id: attempt.studentId }, select: { email: true } }),
      this.prisma.cohort.findUnique({ where: { id: attempt.cohortId }, select: { name: true } }),
      this.prisma.course.findUnique({
        where: { id: attempt.courseId },
        select: { code: true, name: true },
      }),
      this.prisma.examSession.findUnique({ where: { token: attempt.sessionToken } }),
    ]);
    const db = requestDb({ questions: questions(attempt) });
    const session = sessionRow ? toSession(sessionRow, Date.now()) : null;

    const answers = buildAnswerViews(db, attempt);
    const rubricIds = [
      ...new Set(
        answers.map((answer) => answer.rubricId).filter((value): value is string => value !== null),
      ),
    ];
    const rubrics = (
      await this.prisma.rubric.findMany({
        where: { id: { in: rubricIds } },
        orderBy: { id: 'asc' },
      })
    ).map(toRubric);

    const detail: AttemptDetail = {
      attempt,
      studentEmail: student?.email ?? '',
      cohortName: cohort?.name ?? '',
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      answers,
      rubrics,
      timeline: session?.timeline ?? [],
      integrity: session?.integrity ?? emptyIntegrity(),
      conflicts: conflictsOf(db, attempt),
      regrades: regradesOf(attempt),
      pendingManualCount: pendingCount(db, attempt),
      isGradable: attempt.state !== 'RELEASED',
    };

    return mustRedact(caller, attempt) ? redactDetail(detail) : detail;
  }

  /* ── Kuyruklar ──────────────────────────────────────────────────────── */

  /** Elle puanlama, çakışma ya da itiraz bekleyen denemeler. */
  async queue(caller: Caller, page: PageRequest) {
    const items = (await this.queueItems(caller)).filter(
      (item) => item.pendingManualCount > 0 || item.conflictCount > 0 || item.openRegradeCount > 0,
    );
    return paginate(items, page, 'waitingHours');
  }

  /**
   * Hakemlik bekleyen denemeler — puanlama kuyruğundan AYRI ve `attempt:override`
   * ister: çakışmayı çözen kişi puanlamaz, karar verir.
   */
  async conflicts(caller: Caller, page: PageRequest) {
    const items = (await this.queueItems(caller)).filter((item) => item.conflictCount > 0);
    return paginate(items, page, 'waitingHours');
  }

  /* ── Puanlama ───────────────────────────────────────────────────────── */

  /** Tüm cevaplar birlikte puanlanır; toplam tek seferde tutarlı olur. */
  async grade(caller: Caller, id: string, body: unknown, request: Request): Promise<Attempt> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));
    const input = readGradeRequest(body);

    if (input.expectedVersion !== attempt.version) {
      throw conflict(
        tx(
          'server.errors.grading.conflict',
          'Bu deneme başka bir değerlendirici tarafından güncellendi.',
        ),
        {
          expectedVersion: input.expectedVersion,
          actualVersion: attempt.version,
        },
      );
    }

    const { answers, changes } = await this.applyGrades(caller, attempt, input);
    return this.persist(caller, attempt, answers, changes, request);
  }

  /**
   * İtiraz üzerine yeniden değerlendirme: gerekçe `İTİRAZ:` önekiyle yazılır,
   * deneme `UNDER_REVIEW` olur; açıklanmış sonuç da yeniden ele alınabilir.
   */
  async regrade(caller: Caller, id: string, body: unknown, request: Request): Promise<Attempt> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));
    const input = (body ?? {}) as Partial<RegradeRequest>;

    const reason = String(input.reason ?? '').trim();
    if (reason.length < 10)
      throw businessRule(
        tx(
          'server.errors.grading.regradeReasonMin',
          'İtiraz gerekçesi en az 10 karakter olmalıdır.',
        ),
      );
    if (reason.length > GRADING_LIMITS.regradeReason.max) {
      throw businessRule(
        tx(
          'server.errors.grading.regradeReasonMax',
          `İtiraz gerekçesi en fazla ${GRADING_LIMITS.regradeReason.max} karakter olabilir.`,
          { max: GRADING_LIMITS.regradeReason.max },
        ),
      );
    }

    const questionId = typeof input.questionId === 'string' ? input.questionId : null;
    const answer = questionId
      ? attempt.answers.find((item) => item.questionId === questionId)
      : undefined;
    if (questionId && !answer) throw notFound('Cevap');

    const newScore =
      typeof input.newScore === 'number' && Number.isFinite(input.newScore) ? input.newScore : null;
    const previous = answer ? answer.awardedPoints : attempt.totalScore;
    const userName = await this.userName(caller.userId);

    let answers: readonly AttemptAnswer[] = attempt.answers;
    let change: ScoreChange;
    if (answer && newScore !== null) {
      if (newScore < 0 || newScore > answer.maxPoints) {
        throw businessRule(
          tx(
            'server.errors.grading.pointsRange',
            `Puan 0 ile ${answer.maxPoints} arasında olmalıdır.`,
            { maxPoints: answer.maxPoints },
          ),
        );
      }
      answers = attempt.answers.map((item) =>
        item.questionId === answer.questionId
          ? { ...item, awardedPoints: newScore, gradedBy: caller.userId }
          : item,
      );
      change = scoreChange(
        caller,
        userName,
        answer.questionId,
        previous,
        newScore,
        `${REGRADE_PREFIX} ${reason}`,
      );
    } else {
      // Yeni puan verilmediyse yalnızca inceleme açılır.
      change = scoreChange(
        caller,
        userName,
        questionId,
        previous,
        previous,
        `${REGRADE_PREFIX} ${reason}`,
      );
    }

    const totals = computeTotals(answers, await this.passingScore(attempt.examId));
    const now = new Date();
    const updated = await this.save(attempt, {
      answers: json(answers),
      ...totals,
      state: 'UNDER_REVIEW',
      scoreHistory: json([...attempt.scoreHistory, change]),
      gradedAt: now,
      updatedAt: now,
    });

    await this.writeAudit(caller, request, 'attempt.score.overridden', updated, reason);
    return updated;
  }

  /** İki uzman anlaşamadığında nihai karar; `ÇAKIŞMA:` önekiyle geçmişe yazılır. */
  async resolveConflict(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<Attempt> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));
    const input = (body ?? {}) as Partial<ResolveConflictRequest>;

    const answer = attempt.answers.find((item) => item.questionId === input.questionId);
    if (!answer) throw notFound('Cevap');

    const reason = String(input.reason ?? '').trim();
    const points = Number(input.points);
    if (reason.length < 10)
      throw businessRule(
        tx(
          'server.errors.grading.decisionReasonMin',
          'Karar gerekçesi en az 10 karakter olmalıdır.',
        ),
      );
    if (!Number.isFinite(points) || points < 0 || points > answer.maxPoints) {
      throw businessRule(
        tx(
          'server.errors.grading.pointsRange',
          `Puan 0 ile ${answer.maxPoints} arasında olmalıdır.`,
          { maxPoints: answer.maxPoints },
        ),
      );
    }

    const answers = attempt.answers.map((item) =>
      item.questionId === answer.questionId
        ? { ...item, awardedPoints: points, gradedBy: caller.userId }
        : item,
    );
    const change = scoreChange(
      caller,
      await this.userName(caller.userId),
      answer.questionId,
      answer.awardedPoints,
      points,
      `${CONFLICT_PREFIX} ${reason}`,
    );

    return this.persist(caller, attempt, answers, [change], request);
  }

  /** Sonucu öğrenciye açar — puanın görünür olması AYRI bir karardır (BR-49). */
  async release(caller: Caller, id: string, request: Request): Promise<Attempt> {
    const attempt = await this.find(id);
    assertWithinScope(caller, targetOf(attempt));

    if (attempt.state !== 'GRADED') {
      throw businessRule(
        tx(
          'server.errors.grading.releaseGradedOnly',
          'Yalnızca değerlendirmesi tamamlanmış denemenin sonucu açıklanabilir.',
        ),
      );
    }

    const db = requestDb({ questions: (await this.questionsOf([attempt]))(attempt) });
    if (pendingCount(db, attempt) > 0) {
      throw businessRule(
        tx(
          'server.errors.grading.releasePendingManual',
          'Elle puanlanmayı bekleyen cevaplar var; sonuç açıklanamaz.',
        ),
      );
    }

    // Çözülmemiş çakışma varken sonuç açıklanamaz: açıklanınca deneme kilitlenir, hata kalıcılaşır.
    const openConflicts = conflictsOf(db, attempt).filter(
      (item) => item.resolvedPoints === null,
    ).length;
    if (openConflicts > 0) {
      throw businessRule(
        tx(
          'server.errors.grading.releaseConflicts',
          `Değerlendiriciler arasında karara bağlanmamış ${openConflicts} soru var; sonuç açıklanamaz. Önce çakışmalar sonuçlandırılmalıdır.`,
          { openConflicts },
        ),
        { openConflicts },
      );
    }

    const now = new Date();
    const updated = await this.save(attempt, {
      state: 'RELEASED',
      releasedAt: now,
      updatedAt: now,
    });
    await this.writeAudit(caller, request, 'attempt.released', updated, 'Sonuç öğrenciye açıldı');
    return updated;
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async find(id: string): Promise<Attempt> {
    const row = await this.prisma.attempt.findUnique({ where: { id } });
    if (!row) throw notFound('Deneme');
    return toAttempt(row);
  }

  /**
   * Kapsamdaki denemeler. Kapsam SQL'de uygulanır (`isWithinScope` ile aynı
   * kurallar): öğrenci yalnızca kendi satırlarını, eğitmen yalnızca kendi
   * derslerini çeker — deneme tablosu katalogdan çok daha büyüktür.
   */
  private async scopedAttempts(caller: Caller): Promise<Attempt[]> {
    const where: Prisma.AttemptWhereInput = (() => {
      switch (scopeOf(caller)) {
        case 'global':
        case 'program':
          return {};
        case 'course':
          return {
            OR: [{ courseId: { in: [...caller.courseIds] } }, { studentId: caller.userId }],
          };
        case 'cohort':
          return { cohortId: { in: [...caller.cohortIds] } };
        case 'own':
          return { studentId: caller.userId };
      }
    })();

    const rows = await this.prisma.attempt.findMany({ where, orderBy: { id: 'asc' } });
    return rows.map(toAttempt).filter((attempt) => isWithinScope(caller, targetOf(attempt)));
  }

  /**
   * Denemelerin bağlı olduğu soru sürümleri. Aynı soru farklı denemelerde
   * farklı sürümde olabilir; bu yüzden deneme başına çözülür.
   */
  private async questionsOf(
    attempts: readonly Attempt[],
  ): Promise<(attempt: Attempt) => Question[]> {
    const answers = attempts.flatMap((attempt) => attempt.answers);
    const [versions, current] = await Promise.all([
      this.prisma.questionVersion.findMany({
        where: { id: { in: [...new Set(answers.map((answer) => answer.questionVersionId))] } },
        select: { id: true, questionId: true, snapshot: true },
      }),
      this.prisma.question.findMany({
        where: { id: { in: [...new Set(answers.map((answer) => answer.questionId))] } },
      }),
    ]);
    const byVersion = new Map(versions.map((version) => [version.id, version]));
    const live = new Map(current.map((row) => [row.id, toQuestion(this.prisma, row)]));

    return (attempt) =>
      attempt.answers.flatMap((answer) => {
        const version = byVersion.get(answer.questionVersionId);
        const now = live.get(answer.questionId);
        if (version && version.questionId === answer.questionId) {
          return [
            {
              ...(version.snapshot as unknown as Omit<Question, 'usageCount' | 'favoritedBy'>),
              usageCount: now?.usageCount ?? 0,
              favoritedBy: [],
            },
          ];
        }
        return now ? [now] : [];
      });
  }

  private async queueItems(caller: Caller): Promise<GradingQueueItem[]> {
    const attempts = await this.scopedAttempts(caller);
    const [questionsFor, courses, cohorts] = await Promise.all([
      this.questionsOf(attempts),
      this.prisma.course.findMany({ select: { id: true, code: true } }),
      this.prisma.cohort.findMany({ select: { id: true, name: true } }),
    ]);
    const courseCode = new Map(courses.map((course) => [course.id, course.code]));
    const cohortName = new Map(cohorts.map((cohort) => [cohort.id, cohort.name]));
    const now = Date.now();

    return attempts.map((attempt) => {
      const db = requestDb({ questions: questionsFor(attempt) });
      return {
        id: attempt.id,
        examTitle: attempt.examTitle,
        courseCode: courseCode.get(attempt.courseId) ?? '',
        studentName: attempt.studentName,
        cohortName: cohortName.get(attempt.cohortId) ?? '',
        submittedAt: attempt.submittedAt,
        state: attempt.state,
        pendingManualCount: pendingCount(db, attempt),
        conflictCount: conflictsOf(db, attempt).filter((item) => item.resolvedPoints === null)
          .length,
        openRegradeCount: attempt.state === 'UNDER_REVIEW' ? 1 : 0,
        totalScore: attempt.totalScore,
        maxScore: attempt.maxScore,
        waitingHours: Math.max(0, Math.round((now - Date.parse(attempt.submittedAt)) / 3_600_000)),
      };
    });
  }

  /**
   * Puan girdilerini uygular. Rubrikli cevapta puan İSTEMCİDEN alınmaz; seçilen
   * seviyelerden yeniden hesaplanır (BR-13).
   */
  private async applyGrades(caller: Caller, attempt: Attempt, input: GradeAttemptRequest) {
    const questions = (await this.questionsOf([attempt]))(attempt);
    const questionById = new Map(questions.map((question) => [question.id, question]));
    const rubricIds = [
      ...new Set(questions.map((question) => question.rubricId).filter((id): id is string => !!id)),
    ];
    const rubrics = new Map(
      (await this.prisma.rubric.findMany({ where: { id: { in: rubricIds } } })).map((row) => [
        row.id,
        toRubric(row),
      ]),
    );
    const inputByQuestion = new Map(input.answers.map((item) => [item.questionId, item]));

    const issues = validateGrading(
      input.answers.map((item) => {
        const existing = attempt.answers.find((answer) => answer.questionId === item.questionId);
        return {
          questionId: item.questionId,
          awardedPoints: item.awardedPoints,
          feedback: item.feedback,
          maxPoints: existing?.maxPoints ?? 0,
          previousPoints: existing?.awardedPoints ?? 0,
          // Otomatik ya da bir uzman tarafından puanlanmışsa "önceden puanlı".
          previouslyGraded: (existing?.autoGraded ?? false) || existing?.gradedBy !== null,
        };
      }),
      input.reason ?? '',
      attempt.state,
    );
    if (issues.length > 0) throw businessRule(issues[0]!.message, { issues });

    const userName = await this.userName(caller.userId);
    const changes: ScoreChange[] = [];
    const answers = attempt.answers.map((answer) => {
      const grade = inputByQuestion.get(answer.questionId);
      if (!grade) return answer;

      const question = questionById.get(answer.questionId);
      const rubric = question?.rubricId ? rubrics.get(question.rubricId) : undefined;
      const rubricScores = rubric ? normalizeScores(rubric, grade.rubricScores ?? []) : [];
      const points = rubric
        ? evaluateRubric(rubric, rubricScores, answer.maxPoints).scaledPoints
        : grade.awardedPoints;

      if (points !== answer.awardedPoints) {
        changes.push(
          scoreChange(
            caller,
            userName,
            answer.questionId,
            answer.awardedPoints,
            points,
            input.reason || 'İlk değerlendirme',
          ),
        );
      }

      return {
        ...answer,
        awardedPoints: points,
        feedback: grade.feedback,
        rubricScores,
        gradedBy: caller.userId,
        autoGraded: false,
      };
    });

    return { answers, changes };
  }

  private async persist(
    caller: Caller,
    attempt: Attempt,
    answers: readonly AttemptAnswer[],
    changes: readonly ScoreChange[],
    request: Request,
  ): Promise<Attempt> {
    const totals = computeTotals(answers, await this.passingScore(attempt.examId));
    const now = new Date();
    const updated = await this.save(attempt, {
      answers: json(answers),
      ...totals,
      state: nextAttemptState(answers, attempt.state),
      scoreHistory: json([...attempt.scoreHistory, ...changes]),
      gradedAt: now,
      updatedAt: now,
    });

    if (changes.length > 0) {
      await this.writeAudit(
        caller,
        request,
        'attempt.graded',
        updated,
        changes[changes.length - 1]!.reason,
      );
    }
    return updated;
  }

  /** Sürüm kontrollü yazım: iki değerlendirici birbirinin puanını ezemez. */
  private async save(
    attempt: Attempt,
    data: Prisma.AttemptUpdateManyMutationInput,
  ): Promise<Attempt> {
    const { count } = await this.prisma.attempt.updateMany({
      where: { id: attempt.id, version: attempt.version },
      data: { ...data, version: attempt.version + 1 },
    });
    if (count === 0) {
      throw conflict(
        tx(
          'server.errors.grading.conflict',
          'Bu deneme başka bir değerlendirici tarafından güncellendi.',
        ),
        {
          expectedVersion: attempt.version,
        },
      );
    }
    return this.find(attempt.id);
  }

  private async passingScore(examId: string): Promise<number> {
    const exam = await this.prisma.exam.findUnique({
      where: { id: examId },
      select: { rules: true },
    });
    return (exam?.rules as { passingScore?: number } | undefined)?.passingScore ?? 0;
  }

  private async userName(userId: string): Promise<string> {
    return (
      (await this.prisma.user.findUnique({ where: { id: userId }, select: { fullName: true } }))
        ?.fullName ?? ''
    );
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    attempt: Attempt,
    reason: string,
  ) {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: {
        type: 'Attempt',
        id: attempt.id,
        label: `${attempt.studentName} · ${attempt.examTitle}`,
      },
      reason,
      request,
    });
  }
}

/* ── Saf yardımcılar ─────────────────────────────────────────────────────── */

function pendingCount(db: ReturnType<typeof requestDb>, attempt: Attempt): number {
  return manualAnswers(db, attempt.answers).filter((answer) => answer.gradedBy === null).length;
}

function scoreChange(
  caller: Caller,
  userName: string,
  questionId: string | null,
  previousScore: number,
  newScore: number,
  reason: string,
): ScoreChange {
  return {
    id: newId('chg'),
    questionId,
    previousScore,
    newScore,
    reason,
    changedBy: caller.userId,
    changedByName: userName,
    changedAt: new Date().toISOString(),
  };
}

function readGradeRequest(body: unknown): GradeAttemptRequest {
  const raw = (body ?? {}) as Partial<GradeAttemptRequest>;
  return {
    answers: Array.isArray(raw.answers)
      ? raw.answers
          .filter((item) => item && typeof item.questionId === 'string')
          .map((item) => ({
            questionId: item.questionId,
            awardedPoints: Number(item.awardedPoints),
            feedback: typeof item.feedback === 'string' ? item.feedback : '',
            rubricScores: Array.isArray(item.rubricScores) ? item.rubricScores : [],
          }))
      : [],
    reason: typeof raw.reason === 'string' ? raw.reason : '',
    expectedVersion: Number(raw.expectedVersion),
  };
}

/** Öğrenci + sonuç açıklanmamış → puanla ilgili hiçbir bilgi gitmez (BR-49). */
function mustRedact(caller: Caller, attempt: Attempt): boolean {
  return caller.role === 'STUDENT' && attempt.state !== 'RELEASED';
}

function redactAttempt(caller: Caller, attempt: Attempt): Attempt {
  if (!mustRedact(caller, attempt)) return attempt;
  return {
    ...attempt,
    totalScore: 0,
    scorePercent: 0,
    passed: false,
    scoreHistory: [],
    answers: attempt.answers.map((answer) => ({
      ...answer,
      awardedPoints: 0,
      correct: null,
      feedback: '',
      rubricScores: [],
      gradedBy: null,
    })),
  };
}

function redactDetail(detail: AttemptDetail): AttemptDetail {
  const attempt = redactAttempt({ role: 'STUDENT' } as Caller, detail.attempt);
  return {
    ...detail,
    attempt,
    answers: detail.answers.map((answer): GradingAnswerView => ({
      ...answer,
      expectedAnswer: '',
      awardedPoints: 0,
      correct: null,
      feedback: '',
      rubricScores: [],
      graderScores: [],
    })),
    rubrics: [],
    conflicts: [],
    regrades: [],
  };
}

/** Kuyruk türetilmiş satırlardan oluşur; arama/filtre/sıralama burada (mock `paginate`). */
function paginate(items: readonly GradingQueueItem[], page: PageRequest, defaultField: string) {
  let rows = [...items];

  if (page.search) {
    const needle = page.search.toLocaleLowerCase('tr-TR');
    rows = rows.filter((item) =>
      [item.studentName, item.examTitle, item.courseCode]
        .join(' ')
        .toLocaleLowerCase('tr-TR')
        .includes(needle),
    );
  }

  const courseCode = page.filters['courseCode'];
  if (typeof courseCode === 'string' && courseCode)
    rows = rows.filter((item) => item.courseCode === courseCode);

  const states = filterValues(page.filters['state'] ?? null);
  if (states.length > 0) rows = rows.filter((item) => states.includes(item.state));

  const field = page.sort?.field ?? defaultField;
  const direction = page.sort?.direction === 'asc' ? 1 : -1;
  rows.sort((a, b) => compare(a, b, field) * direction);

  const start = (page.page - 1) * page.size;
  return {
    items: rows.slice(start, start + page.size),
    total: rows.length,
    page: page.page,
    size: page.size,
  };
}

function compare(a: GradingQueueItem, b: GradingQueueItem, field: string): number {
  switch (field) {
    case 'studentName':
      return a.studentName.localeCompare(b.studentName, 'tr-TR');
    case 'examTitle':
      return a.examTitle.localeCompare(b.examTitle, 'tr-TR');
    case 'submittedAt':
      return a.submittedAt.localeCompare(b.submittedAt);
    case 'pendingManualCount':
      return a.pendingManualCount - b.pendingManualCount;
    // "İşlem yapılabilirlik": açıklanmış (kilitli) deneme sona; eşitlikte en uzun bekleyen.
    case 'state': {
      const rank = (item: GradingQueueItem) => (item.state === 'RELEASED' ? 0 : 1);
      const byRank = rank(a) - rank(b);
      return byRank !== 0 ? byRank : a.waitingHours - b.waitingHours;
    }
    default:
      return a.waitingHours - b.waitingHours;
  }
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
