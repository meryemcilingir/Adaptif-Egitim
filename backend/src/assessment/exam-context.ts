import { Injectable } from '@nestjs/common';

import {
  COGNITIVE_LEVEL_LABELS,
  DIFFICULTY_LABELS,
  type CognitiveLevel,
  type Difficulty,
} from '../shared/features/adaptive-learning/models/common.model.js';
import type { BlueprintOutcomeRow } from '../shared/features/adaptive-learning/models/blueprint.model.js';
import type {
  Exam,
  ExamQuestionRef,
  ExamQuestionView,
} from '../shared/features/adaptive-learning/models/exam.model.js';
import { QUESTION_TYPE_META, type Question } from '../shared/features/adaptive-learning/models/question.model.js';
import type {
  ExamQuestionFacts,
  ExamValidationInput,
} from '../shared/features/adaptive-learning/domain/exam-validation.js';
import { toPlainText } from '../common/html/rich-text.js';
import { PrismaService } from '../prisma/prisma.service.js';

type ExamShape = Pick<
  Exam,
  'id' | 'title' | 'courseId' | 'blueprintId' | 'cohortIds' | 'durationMinutes' | 'opensAt' | 'closesAt' | 'questions'
>;

interface QuestionFacts {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly stem: string;
  readonly type: string;
  readonly difficulty: string;
  readonly level: string;
  readonly outcomeIds: string[];
  readonly estimatedSolveTimeSeconds: number;
  readonly points: number;
  readonly state: string;
  readonly deletedAt: Date | null;
  readonly publishedVersion: number | null;
  readonly versionNumber: number;
}

const QUESTION_FIELDS = {
  id: true,
  code: true,
  title: true,
  stem: true,
  type: true,
  difficulty: true,
  level: true,
  outcomeIds: true,
  estimatedSolveTimeSeconds: true,
  points: true,
  state: true,
  deletedAt: true,
  publishedVersion: true,
  versionNumber: true,
} as const;

/**
 * Sınav doğrulaması, soru görünümleri ve seçim havuzu — mock `exam-context.ts`.
 *
 * Doğrulama ucu, yayına alma kontrolü ve detay ekranı aynı girdiyi buradan
 * alır; üçü farklı sonuç veremez. Mock tüm koleksiyonları tarardı; burada
 * yalnızca sınavın sorduğu satırlar okunur.
 */
@Injectable()
export class ExamContext {
  constructor(private readonly prisma: PrismaService) {}

  async validationInput(exam: ExamShape): Promise<ExamValidationInput> {
    const questionIds = exam.questions.map((ref) => ref.questionId);
    const [questions, versions, blueprint, siblings] = await Promise.all([
      this.questionsById(questionIds),
      this.versionsById(exam.questions.map((ref) => ref.questionVersionId)),
      exam.blueprintId ? this.prisma.examBlueprint.findUnique({ where: { id: exam.blueprintId } }) : null,
      this.prisma.exam.findMany({
        where: { courseId: exam.courseId, NOT: { id: exam.id } },
        select: { title: true },
        orderBy: { id: 'asc' },
      }),
    ]);

    const facts: ExamQuestionFacts[] = exam.questions.map((ref) => {
      const question = questions.get(ref.questionId);
      const version = versions.get(ref.questionVersionId);

      return {
        questionId: ref.questionId,
        points: ref.points,
        difficulty: (question?.difficulty ?? 'medium') as Difficulty,
        outcomeIds: question?.outcomeIds ?? [],
        estimatedSolveTimeSeconds: question?.estimatedSolveTimeSeconds ?? 60,
        isPublished: question?.state === 'PUBLISHED' && question.deletedAt === null,
        // Sınav, sorunun güncel yayın versiyonuna mı bağlı?
        isLatestVersion:
          question !== undefined &&
          version !== undefined &&
          version.versionNumber === (question.publishedVersion ?? version.versionNumber),
      };
    });

    return {
      title: exam.title,
      durationMinutes: exam.durationMinutes,
      opensAt: exam.opensAt,
      closesAt: exam.closesAt,
      cohortIds: exam.cohortIds,
      questions: facts,
      blueprintRows: ((blueprint?.rows ?? []) as unknown) as readonly BlueprintOutcomeRow[],
      hasBlueprint: blueprint !== null,
      isBlueprintPublished: blueprint?.state === 'PUBLISHED',
      targetTotalPoints: blueprint?.targetTotalPoints ?? exam.questions.reduce((sum, ref) => sum + ref.points, 0),
      siblingTitles: siblings.map((item) => item.title),
    };
  }

  /** Soru listesini ekranda gösterilebilir hâle getirir (kod, başlık, kazanım…). */
  async questionViews(refs: readonly ExamQuestionRef[]): Promise<ExamQuestionView[]> {
    const [questions, versions] = await Promise.all([
      this.questionsById(refs.map((ref) => ref.questionId)),
      this.versionsById(refs.map((ref) => ref.questionVersionId)),
    ]);
    const outcomes = await this.prisma.learningOutcome.findMany({
      where: { id: { in: [...new Set([...questions.values()].flatMap((question) => question.outcomeIds))] } },
      select: { id: true, code: true },
    });
    const outcomeCode = new Map(outcomes.map((outcome) => [outcome.id, outcome.code]));

    return [...refs]
      .sort((a, b) => a.order - b.order)
      .flatMap((ref) => {
        const question = questions.get(ref.questionId);
        if (!question) return [];
        const type = question.type as Question['type'];
        const difficulty = question.difficulty as Difficulty;

        return [
          {
            ...ref,
            code: question.code,
            title: question.title,
            stem: toPlainText(question.stem).slice(0, 200),
            type,
            typeLabel: QUESTION_TYPE_META[type].label,
            difficulty,
            difficultyLabel: DIFFICULTY_LABELS[difficulty],
            level: COGNITIVE_LEVEL_LABELS[question.level as CognitiveLevel],
            outcomeIds: question.outcomeIds,
            outcomeCodes: question.outcomeIds
              .map((id) => outcomeCode.get(id))
              .filter((code): code is string => code !== undefined),
            estimatedSolveTimeSeconds: question.estimatedSolveTimeSeconds,
            isPublished: question.state === 'PUBLISHED' && question.deletedAt === null,
            isLatestVersion:
              versions.get(ref.questionVersionId)?.versionNumber === (question.publishedVersion ?? ref.versionNumber),
          } satisfies ExamQuestionView,
        ];
      });
  }

  /**
   * Otomatik seçim havuzu: dersin yayındaki, silinmemiş ve snapshot'ı olan soruları.
   * Seçici yalnızca puan, zorluk, kazanım gibi alanları okur.
   */
  async selectionPool(courseId: string): Promise<{
    questions: Question[];
    versionIdByQuestion: Map<string, { id: string; versionNumber: number }>;
  }> {
    const rows = await this.prisma.question.findMany({
      where: { courseId, state: 'PUBLISHED', deletedAt: null },
      orderBy: { id: 'asc' },
    });
    const versions = await this.prisma.questionVersion.findMany({
      where: { questionId: { in: rows.map((row) => row.id) } },
      select: { id: true, questionId: true, versionNumber: true },
      orderBy: { id: 'asc' },
    });

    const versionIdByQuestion = new Map<string, { id: string; versionNumber: number }>();
    for (const question of rows) {
      const target = question.publishedVersion ?? question.versionNumber;
      const own = versions.filter((version) => version.questionId === question.id);
      const snapshot = own.find((version) => version.versionNumber === target) ?? own[0];
      if (snapshot) versionIdByQuestion.set(question.id, { id: snapshot.id, versionNumber: snapshot.versionNumber });
    }

    return { questions: rows as unknown as Question[], versionIdByQuestion };
  }

  private async questionsById(ids: readonly string[]): Promise<Map<string, QuestionFacts>> {
    const rows = await this.prisma.question.findMany({ where: { id: { in: [...new Set(ids)] } }, select: QUESTION_FIELDS });
    return new Map(rows.map((row) => [row.id, row]));
  }

  private async versionsById(ids: readonly string[]): Promise<Map<string, { versionNumber: number }>> {
    const rows = await this.prisma.questionVersion.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, versionNumber: true },
    });
    return new Map(rows.map((row) => [row.id, row]));
  }
}
