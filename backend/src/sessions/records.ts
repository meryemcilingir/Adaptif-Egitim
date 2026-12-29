import type {
  Attempt as AttemptRow,
  AnswerDraft as AnswerDraftRow,
  ExamSession as ExamSessionRow,
  Question as QuestionRow,
  Rubric as RubricRow,
} from '../generated/prisma/client.js';
import type { Attempt } from '../shared/features/adaptive-learning/models/attempt.model.js';
import type {
  AnswerDraft,
  ExamSession,
  IntegritySignals,
  SessionTimelineEvent,
} from '../shared/features/adaptive-learning/models/exam-session.model.js';
import type { Question } from '../shared/features/adaptive-learning/models/question.model.js';
import type { Rubric } from '../shared/features/adaptive-learning/models/rubric.model.js';
import { EntityStore } from '../common/crud/entity-store.js';
import { PrismaService } from '../prisma/prisma.service.js';

/**
 * Oturum ve değerlendirme modüllerinin ortak satır ↔ model çevirileri.
 * Tarihler veritabanında `timestamp`, frontend modelinde ISO metindir.
 */

const iso = (value: Date | null): string | null => (value ? value.toISOString() : null);

export function toAttempt(row: AttemptRow): Attempt {
  return {
    ...row,
    state: row.state as Attempt['state'],
    answers: row.answers as unknown as Attempt['answers'],
    scoreHistory: row.scoreHistory as unknown as Attempt['scoreHistory'],
    startedAt: row.startedAt.toISOString(),
    submittedAt: row.submittedAt.toISOString(),
    gradedAt: iso(row.gradedAt),
    releasedAt: iso(row.releasedAt),
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** `serverNow` ve `remainingMs` saklanmaz; her okumada sunucu saatinden hesaplanır (BR-07). */
export function toSession(row: ExamSessionRow, nowMs: number): ExamSession {
  return {
    ...row,
    state: row.state as ExamSession['state'],
    connection: row.connection as ExamSession['connection'],
    startedAt: row.startedAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    serverNow: new Date(nowMs).toISOString(),
    remainingMs: Math.max(0, row.expiresAt.getTime() - nowMs),
    lastHeartbeatAt: iso(row.lastHeartbeatAt),
    submittedAt: iso(row.submittedAt),
    timeline: row.timeline as unknown as SessionTimelineEvent[],
    integrity: row.integrity as unknown as IntegritySignals,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export function toDraft(row: AnswerDraftRow): AnswerDraft {
  return {
    ...row,
    value: row.value as unknown as AnswerDraft['value'],
    syncState: row.syncState as AnswerDraft['syncState'],
    updatedAt: row.updatedAt.toISOString(),
    savedAt: iso(row.savedAt),
  };
}

export function toRubric(row: RubricRow): Rubric {
  return {
    ...row,
    criteria: row.criteria as unknown as Rubric['criteria'],
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

const questionStore = (prisma: PrismaService) =>
  new EntityStore<Question>(prisma.question, ['createdAt', 'updatedAt', 'publishedAt', 'archivedAt', 'deletedAt']);

export function toQuestion(prisma: PrismaService, row: QuestionRow): Question {
  return questionStore(prisma).toEntity(row);
}

/**
 * Sınavdaki soruların, sınavın BAĞLI OLDUĞU sürümdeki içeriği (BR-03).
 *
 * Sınav, soruyu `questionVersionId` ile sabitler. Öğrenciye gösterilen metin ve
 * otomatik puanlamada kullanılan cevap anahtarı o sürümün değişmez kopyasından
 * (snapshot) gelir. Mock sorunun GÜNCEL hâlini kullanıyordu: yayındaki soruda
 * yeni sürüm açılıp düzenlenince canlı sınavdaki öğrenci taslağı görür ve yeni
 * anahtara göre puanlanırdı. Kopya bulunamazsa (eski veri) güncel hâle düşülür.
 */
export async function questionsForRefs(
  prisma: PrismaService,
  refs: readonly { readonly questionId: string; readonly questionVersionId: string }[],
): Promise<Question[]> {
  const [versions, current] = await Promise.all([
    prisma.questionVersion.findMany({
      where: { id: { in: refs.map((ref) => ref.questionVersionId) } },
      select: { id: true, questionId: true, snapshot: true },
    }),
    prisma.question.findMany({ where: { id: { in: refs.map((ref) => ref.questionId) } } }),
  ]);

  const snapshotById = new Map(versions.map((version) => [version.id, version]));
  const currentById = new Map(current.map((row) => [row.id, toQuestion(prisma, row)]));

  const result = new Map<string, Question>();
  for (const ref of refs) {
    if (result.has(ref.questionId)) continue;
    const version = snapshotById.get(ref.questionVersionId);
    const live = currentById.get(ref.questionId);

    if (version && version.questionId === ref.questionId) {
      result.set(ref.questionId, {
        ...(version.snapshot as unknown as Omit<Question, 'usageCount' | 'favoritedBy'>),
        usageCount: live?.usageCount ?? 0,
        favoritedBy: [],
      });
    } else if (live) {
      result.set(ref.questionId, live);
    }
  }
  return [...result.values()];
}
