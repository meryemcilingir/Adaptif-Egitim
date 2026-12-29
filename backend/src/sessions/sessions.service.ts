import { randomBytes } from 'node:crypto';

import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';

import type {
  Attempt,
  AttemptAnswer,
} from '../shared/features/adaptive-learning/models/attempt.model.js';
import {
  CONNECTION_STATES,
  emptyIntegrity,
  isAnswered,
  type AnswerDraft,
  type AnswerValue,
  type ConnectionState,
  type ExamSession,
  type SessionTimelineEvent,
  type SessionView,
  type SubmissionReceipt,
  type WaitingRoomView,
} from '../shared/features/adaptive-learning/models/exam-session.model.js';
import type { Exam } from '../shared/features/adaptive-learning/models/exam.model.js';
import {
  computeTotals,
  nextAttemptState,
} from '../shared/features/adaptive-learning/domain/grading.rules.js';
import { scoreAnswer } from '../shared/features/adaptive-learning/domain/scoring.js';
import {
  acceptsAnswerAt,
  isClosed,
  sessionExpiry,
  waitingPhase,
} from '../shared/features/adaptive-learning/domain/session.rules.js';
import { examRuntimeStatus } from '../shared/features/adaptive-learning/domain/exam-runtime.js';
import {
  appendEvent,
  buildQuestionViews,
  lastSavedAt,
  timelineEvent,
} from '../shared/core/api/mock/handlers/session/session-context.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import { newId } from '../catalog/field-validation.js';
import { EntityStore } from '../common/crud/entity-store.js';
import {
  businessRule,
  conflict,
  forbidden,
  notFound,
  validation,
} from '../common/errors/api-exception.js';
import { requestDb } from '../common/request-db.js';
import type { Prisma } from '../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { questionsForRefs, toAttempt, toDraft, toSession } from './records.js';
import { tx } from '../shared/core/api/server-text.js';

/**
 * Süre dolduktan sonra gelen cevaplar için SUNUCU tarafı eşitleme payı.
 *
 * Mock yalnızca istemcinin bildirdiği `answeredAt`'a bakıyordu (BR-08); istemci
 * saati geriye yazılarak süre bittikten sonra da cevap verilebilirdi. Artık
 * cevabın sunucuya ULAŞTIĞI an da sınırlıdır. Pay, çevrimdışı kalıp bağlantısı
 * geri gelen öğrencinin süre içinde verdiği cevapları gönderebilmesi içindir.
 */
export const OFFLINE_SYNC_GRACE_MS = 2 * 60_000;

/** Süresi dolup terk edilmiş oturumları kapatan süpürücünün aralığı. */
const SWEEP_INTERVAL_MS = 60_000;

const OPEN_STATES = ['IN_PROGRESS', 'PAUSED'];

/**
 * Sınav oturumu — mock `session.handlers.ts`.
 *
 * Zamanla ilgili HER karar sunucu saatiyle verilir (BR-07); `serverNow` her
 * yanıtta döner. Kural fonksiyonları (`domain/session.rules.ts`) ve öğrenciye
 * giden soru görünümü (doğru cevap ayıklama, BR-47) frontend'le ortaktır.
 */
@Injectable()
export class SessionsService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger('SessionsService');
  private readonly exams: EntityStore<Exam>;
  private sweeper: NodeJS.Timeout | null = null;

  constructor(private readonly prisma: PrismaService) {
    this.exams = new EntityStore<Exam>(prisma.exam, [
      'createdAt',
      'updatedAt',
      'publishedAt',
      'archivedAt',
      'opensAt',
      'closesAt',
    ]);
  }

  /**
   * Süpürücü: öğrenci sekmeyi kapatıp hiç geri dönmezse oturum açık kalır ve
   * deneme kaydı hiç oluşmazdı (mock ancak oturuma dokunulunca kapatıyordu).
   */
  onModuleInit(): void {
    this.sweeper = setInterval(() => void this.sweepExpired(), SWEEP_INTERVAL_MS);
    this.sweeper.unref();
  }

  onModuleDestroy(): void {
    if (this.sweeper) clearInterval(this.sweeper);
  }

  /* ── Bekleme odası ve başlatma ──────────────────────────────────────── */

  async waitingRoom(caller: Caller, examId: string): Promise<WaitingRoomView> {
    const now = Date.now();
    const exam = await this.findExam(examId, now);
    assertEnrolled(caller, exam);

    const [course, used, resumable] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: exam.courseId },
        select: { code: true, name: true },
      }),
      this.usedAttempts(exam.id, caller.userId),
      this.resumable(exam.id, caller.userId),
    ]);

    return {
      examId: exam.id,
      examTitle: exam.title,
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      durationMinutes: exam.durationMinutes,
      questionCount: exam.questions.length,
      totalPoints: exam.totalPoints,
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      serverNow: new Date(now).toISOString(),
      phase: waitingPhase(exam, now, used, resumable !== null),
      instructions: exam.instructions,
      rules: examRules(exam),
      maxAttempts: exam.rules.maxAttempts,
      usedAttempts: used,
      resumableToken: resumable?.token ?? null,
    };
  }

  /**
   * Oturum başlatır ya da yarım kalanı döndürür (BR-06: ikinci AKTİF oturum
   * açılmaz). `created` false ise mevcut oturum döndü (mock: 200, yeni: 201).
   */
  async start(caller: Caller, examId: string): Promise<{ created: boolean; view: SessionView }> {
    const now = Date.now();
    const exam = await this.findExam(examId, now);
    assertEnrolled(caller, exam);

    const existing = await this.resumable(exam.id, caller.userId);
    if (existing) return { created: false, view: await this.view(existing, exam, now) };

    const used = await this.usedAttempts(exam.id, caller.userId);
    const phase = waitingPhase(exam, now, used, false);

    if (phase === 'too_early')
      throw businessRule(
        tx(
          'server.errors.sessions.tooEarly',
          'Sınav henüz başlamadı; başlama saatinden önce giriş yapılamaz.',
        ),
      );
    if (phase === 'closed')
      throw businessRule(
        tx('server.errors.sessions.closed', 'Sınav süresi doldu; bu sınava artık giriş yapılamaz.'),
      );
    if (phase === 'used') {
      throw conflict(
        tx('server.errors.sessions.noAttemptsLeft', 'Bu sınav için deneme hakkınız doldu.'),
        { maxAttempts: exam.rules.maxAttempts },
      );
    }
    if (exam.questions.length === 0)
      throw businessRule(
        tx('server.errors.sessions.noQuestions', 'Bu sınavda soru yok; oturum başlatılamaz.'),
      );

    const startedAt = new Date(now);
    const row = await this.prisma.examSession.create({
      data: {
        id: newId('ses'),
        // Tahmin edilemez anahtar (mock: kullanıcı kimliği + zaman damgası).
        token: `ses-${randomBytes(18).toString('base64url')}`,
        examId: exam.id,
        studentId: caller.userId,
        state: 'IN_PROGRESS',
        startedAt,
        expiresAt: new Date(sessionExpiry(exam, now)),
        connection: 'online',
        lastHeartbeatAt: startedAt,
        flaggedQuestionIds: [],
        visitedQuestionIds: [],
        currentQuestionIndex: 0,
        timeline: json([timelineEvent('started', now, null, 'Oturum açıldı')]),
        integrity: json(emptyIntegrity()),
        createdAt: startedAt,
        updatedAt: startedAt,
      },
    });

    return { created: true, view: await this.view(toSession(row, now), exam, now) };
  }

  /* ── Oturum içi uçlar ────────────────────────────────────────────────── */

  /** Yeniden bağlanma bu uçtan beslenir; süresi dolmuşsa önce kapatılır. */
  async get(caller: Caller, token: string): Promise<SessionView> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const current = (await this.autoExpire(session, now)) ?? session;
    return this.view(current, exam, now);
  }

  /**
   * Cevap kaydı (autosave).
   * · BR-08 — süre dolduktan sonra gelen cevap kabul edilmez (istemci + sunucu saati).
   * · BR-09 — sunucudaki sürüm daha yeniyse cevap sessizce ezilmez; iki taraf döner.
   */
  async saveAnswer(caller: Caller, token: string, body: unknown): Promise<AnswerDraft> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const request = readAnswer(body);

    if (isClosed(session.state))
      throw businessRule(
        tx('server.errors.sessions.sessionClosedAnswer', 'Oturum kapandı; cevap kaydedilemez.'),
      );

    const expiresAtMs = Date.parse(session.expiresAt);
    if (now > expiresAtMs + OFFLINE_SYNC_GRACE_MS) {
      await this.autoExpire(session, now);
      throw businessRule(
        tx('server.errors.sessions.timeUp', 'Süre dolduğu için bu cevap kaydedilemedi.'),
        { questionId: request.questionId },
      );
    }
    if (!acceptsAnswerAt(session.state, session.expiresAt, Date.parse(request.answeredAt))) {
      throw businessRule(
        tx('server.errors.sessions.timeUp', 'Süre dolduğu için bu cevap kaydedilemedi.'),
        { questionId: request.questionId },
      );
    }

    const order = exam.questions.findIndex((ref) => ref.questionId === request.questionId) + 1;
    if (order === 0) throw notFound('Soru');

    const existing = await this.prisma.answerDraft.findUnique({
      where: { sessionToken_questionId: { sessionToken: token, questionId: request.questionId } },
    });

    const draftConflict = (current: { version: number; value: unknown; updatedAt: Date }) =>
      conflict(tx('server.errors.sessions.otherTab', 'Bu soru başka bir sekmede güncellenmiş.'), {
        questionId: request.questionId,
        localVersion: request.version,
        serverVersion: current.version,
        serverValue: current.value,
        serverUpdatedAt: current.updatedAt.toISOString(),
      });

    if (existing && existing.version > request.version) throw draftConflict(existing);

    const savedAt = new Date(now);
    let saved;
    if (existing) {
      const { count } = await this.prisma.answerDraft.updateMany({
        where: { id: existing.id, version: existing.version },
        data: {
          value: json(request.value),
          version: existing.version + 1,
          syncState: 'SYNCED',
          updatedAt: savedAt,
          savedAt,
        },
      });
      const latest = await this.prisma.answerDraft.findUniqueOrThrow({
        where: { id: existing.id },
      });
      // İki sekme aynı anda yazdıysa: kaybeden çakışmayı görür, değer ezilmez.
      if (count === 0) throw draftConflict(latest);
      saved = latest;
    } else {
      try {
        saved = await this.prisma.answerDraft.create({
          data: {
            id: newId('dft'),
            sessionToken: token,
            questionId: request.questionId,
            value: json(request.value),
            version: 1,
            syncState: 'SYNCED',
            updatedAt: savedAt,
            savedAt,
          },
        });
      } catch (error) {
        if ((error as { code?: string }).code !== 'P2002') throw error;
        throw draftConflict(
          await this.prisma.answerDraft.findUniqueOrThrow({
            where: {
              sessionToken_questionId: { sessionToken: token, questionId: request.questionId },
            },
          }),
        );
      }
    }

    await this.touch(token, now, (current) => ({
      visitedQuestionIds: unique([...current.visitedQuestionIds, request.questionId]),
      timeline: appendEvent(
        current.timeline,
        timelineEvent(existing ? 'updated' : 'answered', now, request.questionId, `${order}. soru`),
      ),
    }));

    return toDraft(saved);
  }

  /** Soru işaretleme — aynı uç işareti kaldırmak için de kullanılır. */
  async flag(caller: Caller, token: string, body: unknown): Promise<SessionView> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const { questionId, flagged } = (body ?? {}) as { questionId?: unknown; flagged?: unknown };

    if (isClosed(session.state))
      throw businessRule(tx('server.errors.sessions.sessionClosed', 'Oturum kapandı.'));

    const order = exam.questions.findIndex((ref) => ref.questionId === questionId) + 1;
    if (order === 0 || typeof questionId !== 'string') throw notFound('Soru');
    const isFlagged = flagged === true;

    const updated = await this.touch(token, now, (current) => ({
      flaggedQuestionIds: isFlagged
        ? unique([...current.flaggedQuestionIds, questionId])
        : current.flaggedQuestionIds.filter((id) => id !== questionId),
      timeline: appendEvent(
        current.timeline,
        timelineEvent(isFlagged ? 'flagged' : 'unflagged', now, questionId, `${order}. soru`),
      ),
    }));

    return this.view(updated, exam, now);
  }

  /**
   * Kalp atışı: bağlantı durumu ve bütünlük sayaçları. Bağlantı durumu
   * DEĞİŞTİĞİNDE çizelgeye kayıt düşülür.
   */
  async heartbeat(caller: Caller, token: string, body: unknown): Promise<SessionView> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const request = readHeartbeat(body);

    const expired = await this.autoExpire(session, now);
    if (expired) return this.view(expired, exam, now);

    const wasOffline = session.connection === 'offline';
    const isOffline = request.connection === 'offline';
    const changed = session.connection !== request.connection;

    const updated = await this.touch(token, now, (current) => ({
      connection: request.connection,
      lastHeartbeatAt: new Date(now),
      integrity: json({
        ...current.integrity,
        connection: request.connection,
        fullscreen: request.fullscreen,
        tabSwitchCount: request.tabSwitchCount,
        offlineCount: current.integrity.offlineCount + (!wasOffline && isOffline ? 1 : 0),
      }),
      timeline: changed
        ? appendEvent(
            current.timeline,
            timelineEvent(
              isOffline ? 'offline' : 'reconnected',
              now,
              null,
              isOffline ? 'Bağlantı kesildi' : 'Bağlantı geri geldi',
            ),
          )
        : current.timeline,
    }));

    return this.view(updated, exam, now);
  }

  /** Bulunulan soru — yeniden bağlanınca aynı sorudan devam edilir. */
  async position(caller: Caller, token: string, body: unknown): Promise<SessionView> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const index = Number((body as { index?: unknown } | null)?.index);

    if (isClosed(session.state))
      throw businessRule(tx('server.errors.sessions.sessionClosed', 'Oturum kapandı.'));
    if (!Number.isFinite(index))
      throw validation(tx('server.errors.sessions.invalidOrder', 'Soru sırası geçersiz.'));

    const bounded = Math.max(0, Math.min(exam.questions.length - 1, Math.trunc(index)));
    const questionId = exam.questions[bounded]?.questionId;

    const updated = await this.touch(token, now, (current) => ({
      currentQuestionIndex: bounded,
      visitedQuestionIds: questionId
        ? unique([...current.visitedQuestionIds, questionId])
        : current.visitedQuestionIds,
    }));

    return this.view(updated, exam, now);
  }

  /**
   * Teslim. Objektif cevaplar otomatik puanlanır (BR-11), deneme kaydı oluşur.
   * Puan öğrenciye DÖNMEZ (BR-49): yalnızca makbuz.
   */
  async submit(caller: Caller, token: string, body: unknown): Promise<SubmissionReceipt> {
    const now = Date.now();
    const { session, exam } = await this.requireSession(caller, token, now);
    const autoSubmitted = (body as { autoSubmitted?: unknown } | null)?.autoSubmitted === true;

    // BR-48: kapanmış oturum ikinci kez teslim edilemez.
    if (isClosed(session.state))
      throw conflict(
        tx('server.errors.sessions.alreadySubmitted', 'Bu oturum zaten teslim edilmiş.'),
        { state: session.state },
      );

    const attempt = await this.finalize(token, autoSubmitted, now);
    // Aynı anda gelen ikinci teslim: koşullu güncelleme yalnızca birine izin verir.
    if (!attempt)
      throw conflict(
        tx('server.errors.sessions.alreadySubmitted', 'Bu oturum zaten teslim edilmiş.'),
        { state: 'SUBMITTED' },
      );

    const course = await this.prisma.course.findUnique({
      where: { id: exam.courseId },
      select: { code: true },
    });
    return {
      attemptId: attempt.id,
      examTitle: exam.title,
      courseCode: course?.code ?? '',
      submittedAt: attempt.submittedAt,
      durationSeconds: attempt.durationSeconds,
      answered: attempt.answers.filter((answer) => isAnswered(answer.value)).length,
      totalQuestions: attempt.answers.length,
      autoSubmitted,
    };
  }

  /** Öğrencinin kendi denemeleri. Sonuç açıklanmadıysa puan gösterilmez (BR-49). */
  async history(caller: Caller) {
    const attempts = await this.prisma.attempt.findMany({
      where: { studentId: caller.userId },
      orderBy: [{ submittedAt: 'desc' }, { id: 'asc' }],
    });
    const courses = await this.prisma.course.findMany({
      where: { id: { in: [...new Set(attempts.map((attempt) => attempt.courseId))] } },
      select: { id: true, code: true },
    });
    const codeOf = new Map(courses.map((course) => [course.id, course.code]));

    return attempts.map((attempt) => ({
      attemptId: attempt.id,
      examId: attempt.examId,
      examTitle: attempt.examTitle,
      courseCode: codeOf.get(attempt.courseId) ?? '',
      startedAt: attempt.startedAt.toISOString(),
      submittedAt: attempt.submittedAt.toISOString(),
      durationSeconds: attempt.durationSeconds,
      state: attempt.state,
      scorePercent: attempt.state === 'RELEASED' ? attempt.scorePercent : null,
      passed: attempt.state === 'RELEASED' ? attempt.passed : null,
    }));
  }

  /* ── İç yardımcılar ─────────────────────────────────────────────────── */

  private async findExam(examId: string, now: number): Promise<Exam> {
    const exam = await this.exams.findById(examId);
    if (!exam) throw notFound(tx('server.entities.exam', 'Sınav'));
    if (examRuntimeStatus(exam, now) === 'not_ready')
      throw businessRule(
        tx('server.errors.sessions.notPublished', 'Bu sınav henüz yayında değil.'),
      );
    return exam;
  }

  /** Oturum kişiye özeldir: başkasının anahtarıyla sınava girilemez. */
  private async requireSession(caller: Caller, token: string, now: number) {
    const row = await this.prisma.examSession.findUnique({ where: { token } });
    if (!row) throw notFound('Oturum');
    if (row.studentId !== caller.userId)
      throw businessRule(tx('server.errors.sessions.notYours', 'Bu oturum size ait değil.'));

    const exam = await this.exams.findById(row.examId);
    if (!exam) throw notFound(tx('server.entities.exam', 'Sınav'));
    return { session: toSession(row, now), exam };
  }

  private usedAttempts(examId: string, studentId: string): Promise<number> {
    return this.prisma.attempt.count({ where: { examId, studentId } });
  }

  private async resumable(examId: string, studentId: string): Promise<ExamSession | null> {
    const row = await this.prisma.examSession.findFirst({
      where: { examId, studentId, state: { in: OPEN_STATES } },
      orderBy: { id: 'asc' },
    });
    return row ? toSession(row, Date.now()) : null;
  }

  /**
   * Oturuma kısmi güncelleme. Oturum satırı JSON alanlar (çizelge, bütünlük)
   * taşıdığı için eşzamanlı iki istek (autosave + kalp atışı) birbirinin
   * değişikliğini ezebilirdi; sürüm kontrolüyle yeniden denenir.
   */
  private async touch(
    token: string,
    now: number,
    patch: (current: ExamSession) => Record<string, unknown>,
  ): Promise<ExamSession> {
    for (let attempt = 0; attempt < 5; attempt++) {
      const row = await this.prisma.examSession.findUnique({ where: { token } });
      if (!row) throw notFound('Oturum');
      const current = toSession(row, now);
      const data = patch(current);

      const { count } = await this.prisma.examSession.updateMany({
        where: { id: row.id, version: row.version },
        data: {
          ...data,
          ...(Array.isArray(data['timeline']) ? { timeline: json(data['timeline']) } : {}),
          version: row.version + 1,
          updatedAt: new Date(now),
        },
      });
      if (count === 1)
        return toSession(
          await this.prisma.examSession.findUniqueOrThrow({ where: { token } }),
          now,
        );
    }
    throw conflict(
      tx(
        'server.errors.sessions.concurrent',
        'Oturum aynı anda başka bir istekle güncellendi; lütfen tekrar deneyin.',
      ),
    );
  }

  /** Süresi dolmuş açık oturumu otomatik teslim eder; değişmediyse `null`. */
  private async autoExpire(session: ExamSession, now: number): Promise<ExamSession | null> {
    if (isClosed(session.state) || now < Date.parse(session.expiresAt)) return null;
    await this.finalize(session.token, true, now);
    const row = await this.prisma.examSession.findUnique({ where: { token: session.token } });
    return row ? toSession(row, now) : null;
  }

  /**
   * Oturumu kapatıp deneme kaydı üretir. Teslim ve otomatik teslim AYNI yoldan geçer.
   *
   * Tek işlem (transaction) içinde ve koşullu güncellemeyle: oturum ancak hâlâ
   * açıksa kapanır. Aynı anda gelen iki teslim (çift tıklama, iki sekme,
   * süpürücü) en fazla BİR deneme oluşturur (BR-48). Kapatamazsa `null` döner.
   */
  private async finalize(
    token: string,
    autoSubmitted: boolean,
    now: number,
  ): Promise<Attempt | null> {
    const row = await this.prisma.examSession.findUnique({ where: { token } });
    if (!row || !OPEN_STATES.includes(row.state)) return null;
    const session = toSession(row, now);

    const exam = await this.exams.findById(session.examId);
    if (!exam) throw notFound(tx('server.entities.exam', 'Sınav'));

    const [drafts, questions, student] = await Promise.all([
      this.prisma.answerDraft.findMany({ where: { sessionToken: token } }),
      questionsForRefs(this.prisma, exam.questions),
      this.prisma.user.findUnique({
        where: { id: session.studentId },
        select: { fullName: true, cohortIds: true },
      }),
    ]);
    const draftByQuestion = new Map(drafts.map((draft) => [draft.questionId, toDraft(draft)]));
    const questionById = new Map(questions.map((question) => [question.id, question]));

    const answers: AttemptAnswer[] = exam.questions.map((ref) => {
      const question = questionById.get(ref.questionId);
      const draft = draftByQuestion.get(ref.questionId);
      const value: AnswerValue = draft?.value ?? { kind: 'text', value: '' };
      const score = question
        ? scoreAnswer(question, draft ? draft.value : null)
        : { awardedPoints: 0, correct: null, graded: false, partial: false };

      return {
        questionId: ref.questionId,
        questionVersionId: ref.questionVersionId,
        value,
        maxPoints: ref.points,
        awardedPoints: score.graded ? score.awardedPoints : 0,
        autoGraded: score.graded,
        correct: score.correct,
        gradedBy: null,
        feedback: '',
        rubricScores: [],
        timeSpentSeconds: 0,
      };
    });

    const totals = computeTotals(answers, exam.rules.passingScore);
    const submittedAtMs = Math.min(now, Date.parse(session.expiresAt));
    const submittedAt = new Date(submittedAtMs);
    // Öğrencinin bu sınava atanmış grubu (mock: ilk grubu).
    const cohortId =
      student?.cohortIds.find((id) => exam.cohortIds.includes(id)) ??
      student?.cohortIds[0] ??
      exam.cohortIds[0] ??
      '';

    const timeline: SessionTimelineEvent[] = appendEvent(
      session.timeline,
      timelineEvent(
        autoSubmitted ? 'expired' : 'submitted',
        submittedAtMs,
        null,
        autoSubmitted ? 'Süre doldu, sınav otomatik teslim edildi' : 'Sınav teslim edildi',
      ),
    );

    const created = await this.prisma.$transaction(async (tx) => {
      const { count } = await tx.examSession.updateMany({
        where: { token, state: { in: OPEN_STATES } },
        data: {
          state: autoSubmitted ? 'EXPIRED' : 'SUBMITTED',
          submittedAt,
          autoSubmitted,
          timeline: json(timeline),
          updatedAt: submittedAt,
          version: { increment: 1 },
        },
      });
      if (count === 0) return null;

      const attemptNumber =
        (await tx.attempt.count({ where: { examId: exam.id, studentId: session.studentId } })) + 1;
      const attempt = await tx.attempt.create({
        data: {
          id: newId('att'),
          examId: exam.id,
          examTitle: exam.title,
          courseId: exam.courseId,
          studentId: session.studentId,
          studentName: student?.fullName ?? '',
          cohortId,
          sessionToken: token,
          attemptNumber,
          state: nextAttemptState(answers, 'AUTO_GRADED'),
          answers: json(answers),
          totalScore: totals.totalScore,
          maxScore: totals.maxScore,
          scorePercent: totals.scorePercent,
          passed: totals.passed,
          startedAt: new Date(session.startedAt),
          submittedAt,
          durationSeconds: Math.max(
            0,
            Math.round((submittedAtMs - Date.parse(session.startedAt)) / 1000),
          ),
          scoreHistory: [],
          createdAt: submittedAt,
          updatedAt: submittedAt,
        },
      });

      // Listelerde gösterilen deneme sayacı teslimle birlikte artar.
      await tx.exam.update({ where: { id: exam.id }, data: { attemptCount: { increment: 1 } } });
      return attempt;
    });

    return created ? toAttempt(created) : null;
  }

  private async view(session: ExamSession, exam: Exam, now: number): Promise<SessionView> {
    const [draftRows, questions, course] = await Promise.all([
      this.prisma.answerDraft.findMany({
        where: { sessionToken: session.token },
        orderBy: { id: 'desc' },
      }),
      questionsForRefs(this.prisma, exam.questions),
      this.prisma.course.findUnique({ where: { id: exam.courseId }, select: { code: true } }),
    ]);
    const drafts = draftRows.map(toDraft);

    return {
      session: {
        ...session,
        serverNow: new Date(now).toISOString(),
        remainingMs: Math.max(0, Date.parse(session.expiresAt) - now),
      },
      examTitle: exam.title,
      courseCode: course?.code ?? '',
      instructions: exam.instructions,
      totalPoints: exam.totalPoints,
      // Doğru cevap bilgisi ortak derleyicide ayıklanır (BR-47).
      questions: buildQuestionViews(requestDb({ questions }), exam, session.token),
      answers: drafts,
      integrity: session.integrity,
      timeline: session.timeline,
      lastSavedAt: lastSavedAt(drafts),
    };
  }

  private async sweepExpired(): Promise<void> {
    try {
      const expired = await this.prisma.examSession.findMany({
        where: {
          state: { in: OPEN_STATES },
          expiresAt: { lt: new Date(Date.now() - OFFLINE_SYNC_GRACE_MS) },
        },
        select: { token: true },
        take: 100,
      });
      for (const { token } of expired) await this.finalize(token, true, Date.now());
      if (expired.length > 0)
        this.logger.log(`${expired.length} süresi dolmuş oturum otomatik teslim edildi.`);
    } catch (error) {
      this.logger.error(error instanceof Error ? error.stack : String(error));
    }
  }
}

/**
 * Sınava kayıt kontrolü. Mock yalnızca `exam:read` istiyordu: her öğrenci
 * yayındaki HER sınava girebilirdi. Öğrenci sınavın gruplarından birinde
 * olmalıdır; diğer roller (önizleme) normal veri kapsamına tabidir.
 */
function assertEnrolled(caller: Caller, exam: Exam): void {
  const enrolled =
    caller.role === 'STUDENT'
      ? exam.cohortIds.some((cohortId) => caller.cohortIds.includes(cohortId))
      : isWithinScope(caller, { courseId: exam.courseId, cohortIds: exam.cohortIds });
  if (!enrolled)
    throw forbidden(tx('server.errors.sessions.notEnrolled', 'Bu sınava kayıtlı değilsiniz.'));
}

function readAnswer(body: unknown) {
  const raw = (body ?? {}) as Record<string, unknown>;
  const value = raw['value'] as { kind?: unknown } | undefined;
  const kinds = ['choice', 'boolean', 'numeric', 'text', 'pairs', 'sequence'];

  if (typeof raw['questionId'] !== 'string' || !value || !kinds.includes(String(value.kind))) {
    throw validation(tx('server.errors.sessions.invalidAnswer', 'Cevap biçimi geçersiz.'));
  }
  return {
    questionId: raw['questionId'],
    value: value as AnswerValue,
    version: Number.isFinite(Number(raw['version'])) ? Number(raw['version']) : 0,
    answeredAt:
      typeof raw['answeredAt'] === 'string' ? raw['answeredAt'] : new Date().toISOString(),
  };
}

function readHeartbeat(body: unknown): {
  connection: ConnectionState;
  fullscreen: boolean;
  tabSwitchCount: number;
} {
  const raw = (body ?? {}) as Record<string, unknown>;
  const connection = (CONNECTION_STATES as readonly string[]).includes(String(raw['connection']))
    ? (raw['connection'] as ConnectionState)
    : 'online';
  const tabs = Number(raw['tabSwitchCount']);
  return {
    connection,
    fullscreen: raw['fullscreen'] === true,
    tabSwitchCount: Number.isFinite(tabs) && tabs >= 0 ? Math.trunc(tabs) : 0,
  };
}

/** Bekleme odasında gösterilen kural listesi — sınav ayarlarından türetilir. */
function examRules(exam: Exam): string[] {
  const rules = [
    tx(
      'server.session.rules.tabs',
      'Sınav süresince sekme değiştirmemeniz önerilir; sekme değişimleri kayıt altına alınır.',
    ),
    tx(
      'server.session.rules.autosave',
      'Cevaplarınız her değişiklikte otomatik kaydedilir; ayrıca kaydetmeniz gerekmez.',
    ),
    tx(
      'server.session.rules.offline',
      'Bağlantınız kesilirse cevaplarınız cihazınızda saklanır ve bağlantı gelince gönderilir.',
    ),
    tx(
      'server.session.rules.autoSubmit',
      `Süre dolduğunda sınav otomatik olarak teslim edilir (${exam.durationMinutes} dakika).`,
      { durationMinutes: exam.durationMinutes },
    ),
    tx(
      'server.session.rules.fullscreen',
      'Tam ekran modunda çalışmanız, dikkat dağıtıcı öğeleri azaltır.',
    ),
  ];
  rules.push(
    exam.rules.allowBackNavigation
      ? tx(
          'server.session.rules.backNavigation',
          'Sorular arasında ileri geri geçiş yapabilirsiniz.',
        )
      : tx(
          'server.session.rules.noBackNavigation',
          'Bir sonraki soruya geçtikten sonra geri dönemezsiniz.',
        ),
  );
  if (exam.rules.shuffleQuestions)
    rules.push(
      tx('server.session.rules.shuffled', 'Sorular her öğrenciye farklı sırada gösterilir.'),
    );
  rules.push(
    exam.rules.showResultImmediately
      ? tx('server.session.rules.resultImmediate', 'Sonucunuz teslimden hemen sonra açıklanır.')
      : tx(
          'server.session.rules.resultLater',
          'Sonucunuz değerlendirme süreci tamamlandıktan sonra açıklanacaktır.',
        ),
  );
  return rules;
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function json(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
