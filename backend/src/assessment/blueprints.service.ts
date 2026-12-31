import { Injectable } from '@nestjs/common';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList } from '../shared/core/api/mock/db/query-engine.js';
import type { PublishState } from '../shared/features/adaptive-learning/models/common.model.js';
import {
  BLUEPRINT_LIMITS,
  type BlueprintDetail,
  type BlueprintOutcomeRow,
  type ExamBlueprint,
} from '../shared/features/adaptive-learning/models/blueprint.model.js';
import {
  alignRows,
  blueprintTotalQuestions,
  summarizeBlueprint,
} from '../shared/features/adaptive-learning/domain/blueprint.rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import {
  FieldValidator,
  newId,
  readNumber,
  readText,
  sameCode,
} from '../catalog/field-validation.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore, PUBLISHABLE_DATE_FIELDS } from '../common/crud/entity-store.js';
import { businessRule, notFound } from '../common/errors/api-exception.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'blueprint.restored',
  REVIEW: 'blueprint.updated',
  PUBLISHED: 'blueprint.published',
  ARCHIVED: 'blueprint.archived',
};

/**
 * Sınav planı (blueprint) — mock `blueprint.handlers.ts`.
 *
 * Yayın kilidi diğer varlıklardan farklıdır: sınavlar otomatik seçim sırasında
 * satırları OKUYUP kendi soru referanslarını saklar; blueprint sonradan değişse
 * de oluşturulmuş sınavlar etkilenmez. Bu yüzden yayındaki plan da düzenlenebilir,
 * yalnızca ARŞİVLENMİŞ plan kilitlidir (`updateGuard`).
 */
@Injectable()
export class BlueprintsService {
  readonly crud: CrudService<ExamBlueprint>;
  private readonly store: EntityStore<ExamBlueprint>;

  constructor(
    private readonly prisma: PrismaService,
    audit: AuditService,
  ) {
    this.store = new EntityStore<ExamBlueprint>(prisma.examBlueprint, PUBLISHABLE_DATE_FIELDS);

    this.crud = new CrudService<ExamBlueprint>(
      {
        store: this.store,
        entityLabel: tx('server.entities.blueprint', 'Blueprint'),
        auditType: 'ExamBlueprint',

        query: () => ({
          searchable: (blueprint) => [blueprint.name, blueprint.description],
          filters: {
            courseId: equals<ExamBlueprint>((blueprint) => blueprint.courseId),
            cohortId: equals<ExamBlueprint>((blueprint) => blueprint.cohortId ?? ''),
            state: inList<ExamBlueprint>((blueprint) => blueprint.state),
            // "Yalnızca gruba özel planlar".
            cohortOnly: (blueprint, value) =>
              value === true || value === 'true' ? blueprint.cohortId !== null : true,
          },
          sorters: {
            totalQuestions: (blueprint) => blueprintTotalQuestions(blueprint.rows),
            targetTotalPoints: (blueprint) => blueprint.targetTotalPoints,
          },
          defaultSort: { field: 'updatedAt', direction: 'desc' },
        }),

        scope: (caller, blueprint) => isWithinScope(caller, { courseId: blueprint.courseId }),

        labelOf: (blueprint) => blueprint.name,

        updateGuard: (caller, existing) => {
          if (!isWithinScope(caller, { courseId: existing.courseId })) {
            throw businessRule(
              tx('server.errors.blueprints.outOfScope', 'Bu blueprint kapsamınız dışında.'),
            );
          }
          if (existing.state === 'ARCHIVED') {
            throw businessRule(
              tx(
                'server.errors.blueprints.archived',
                'Arşivlenmiş bir blueprint düzenlenemez. Önce taslağa alın.',
              ),
            );
          }
        },

        create: async (body, caller, now) => {
          const fields = await this.validatedFields(body, null);
          const at = now.toISOString();

          return {
            id: newId('blp'),
            ...fields,
            state: 'DRAFT',
            publishedAt: null,
            archivedAt: null,
            createdAt: at,
            updatedAt: at,
            version: 1,
            createdBy: caller.userId,
            updatedBy: caller.userId,
          };
        },

        update: async (existing, body, caller, now) => ({
          ...existing,
          ...(await this.validatedFields(body, existing.id)),
          version: existing.version + 1,
          updatedAt: now.toISOString(),
          updatedBy: caller.userId,
        }),

        changesOf: (before, after) =>
          diffFields(before, after, [
            { key: 'name', label: 'Ad' },
            { key: 'description', label: 'Açıklama' },
            { key: 'cohortId', label: 'Grup' },
            { key: 'targetTotalPoints', label: 'Hedef puan' },
            { key: 'targetDurationMinutes', label: 'Hedef süre (dk)' },
          ]),

        assertDeletable: async (blueprint) => {
          const examCount = await prisma.exam.count({ where: { blueprintId: blueprint.id } });
          if (examCount > 0) {
            throw businessRule(
              tx(
                'server.errors.blueprints.inUse',
                `Bu blueprint ${examCount} sınavda kullanılıyor. Silmek yerine arşivleyin.`,
                { examCount },
              ),
              {
                examCount,
              },
            );
          }
        },

        assertPublishable: async (blueprint) => {
          if (blueprintTotalQuestions(blueprint.rows) === 0) {
            throw businessRule(
              tx(
                'server.errors.blueprints.empty',
                'Blueprint hiç soru istemiyor. Yayına almadan önce en az bir kazanıma soru sayısı girin.',
              ),
            );
          }
        },

        auditActions: {
          created: 'blueprint.created',
          updated: 'blueprint.updated',
          deleted: 'blueprint.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },
      },
      audit,
    );
  }

  /** Detay: plan + ders/grup adı + canlı özet + dersin kazanımları. */
  async detail(caller: Caller, id: string): Promise<BlueprintDetail> {
    const blueprint = await this.store.findById(id);
    if (!blueprint) throw notFound('Blueprint');
    if (!isWithinScope(caller, { courseId: blueprint.courseId })) {
      throw businessRule(
        tx('server.errors.blueprints.outOfScope', 'Bu blueprint kapsamınız dışında.'),
      );
    }

    const [course, cohort, outcomes, examCount] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: blueprint.courseId },
        select: { code: true, name: true },
      }),
      blueprint.cohortId
        ? this.prisma.cohort.findUnique({ where: { id: blueprint.cohortId } })
        : null,
      this.prisma.learningOutcome.findMany({
        where: { courseId: blueprint.courseId },
        select: { id: true, code: true, title: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.exam.count({ where: { blueprintId: blueprint.id } }),
    ]);

    const courseOutcomes = [...outcomes].sort((a, b) => a.code.localeCompare(b.code, 'tr-TR'));
    const outcomeIds = courseOutcomes.map((outcome) => outcome.id);

    return {
      blueprint: { ...blueprint, rows: alignRows(blueprint.rows, outcomeIds) },
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      cohortName: cohort?.name ?? null,
      summary: summarizeBlueprint(blueprint, outcomeIds),
      outcomes: courseOutcomes,
      examCount,
    };
  }

  /**
   * Gövdeden okunan alanlar; doğrulanmış hâlde döner.
   *
   * Satır göndermeyen istemciye dersin kazanımlarından SIFIRLI iskelet üretilir:
   * "Yeni plan" boş bir taslak açar ve `rows: []` gönderir; satırların dersin
   * kazanımlarıyla hizalanması zaten gerektiği için iskeleti sunucu kurar.
   */
  private async validatedFields(body: unknown, currentId: string | null) {
    const courseId = readText(body, 'courseId');
    const cohortId = readText(body, 'cohortId');

    const [course, courseOutcomes, siblings] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: courseId } }),
      this.prisma.learningOutcome.findMany({
        where: { courseId },
        select: { id: true },
        orderBy: { id: 'asc' },
      }),
      this.prisma.examBlueprint.findMany({ where: { courseId }, select: { id: true, name: true } }),
    ]);

    const sentRows = readRows(body);
    const rows: BlueprintOutcomeRow[] =
      sentRows.length > 0
        ? sentRows
        : courseOutcomes.map((outcome) => ({ outcomeId: outcome.id, easy: 0, medium: 0, hard: 0 }));

    const foreign = sentRows.length
      ? await this.prisma.learningOutcome.findMany({
          where: { id: { in: sentRows.map((row) => row.outcomeId) } },
          select: { id: true, courseId: true },
        })
      : [];
    const outcomeCourse = new Map(foreign.map((outcome) => [outcome.id, outcome.courseId]));
    const belongs = (outcomeId: string) =>
      sentRows.length === 0 || outcomeCourse.get(outcomeId) === courseId;

    new FieldValidator(body as Record<string, unknown> | null)
      .text('name', tx('server.fields.blueprintName', 'Blueprint adı'), BLUEPRINT_LIMITS.name)
      .unique('name', tx('server.fields.blueprintName', 'Blueprint adı'), (value) =>
        siblings.some((item) => item.id !== currentId && sameCode(item.name, value)),
      )
      .text(
        'description',
        tx('server.fields.description', 'Açıklama'),
        BLUEPRINT_LIMITS.description,
        { required: false },
      )
      .reference('courseId', tx('server.fields.course', 'Ders'), () => course !== null)
      .integer(
        'targetTotalPoints',
        tx('server.fields.targetPoints', 'Hedef puan'),
        BLUEPRINT_LIMITS.targetTotalPoints,
      )
      .integer(
        'targetDurationMinutes',
        tx('server.fields.targetDuration', 'Hedef süre'),
        BLUEPRINT_LIMITS.targetDurationMinutes,
      )
      .custom(
        'rows',
        tx(
          'server.errors.blueprints.noOutcomes',
          'Bu derse tanımlı öğrenme kazanımı yok; plan kurulabilmesi için önce kazanım eklenmelidir.',
        ),
        rows.length >= BLUEPRINT_LIMITS.rowCount.min,
      )
      .custom(
        'rows',
        tx(
          'server.errors.blueprints.outcomeCourse',
          'Seçilen kazanımlardan bazıları bu derse ait değil.',
        ),
        rows.every((row) => belongs(row.outcomeId)),
      )
      // Grup verildiyse dersin gruplarından biri olmalı.
      .custom(
        'cohortId',
        tx('server.errors.blueprints.cohortCourse', 'Seçilen grup bu derse atanmamış.'),
        cohortId.length === 0 || (course?.cohortIds ?? []).includes(cohortId),
      )
      .assert();

    return {
      name: readText(body, 'name'),
      description: readText(body, 'description'),
      courseId,
      cohortId: cohortId || null,
      rows,
      targetTotalPoints: readNumber(body, 'targetTotalPoints', 100),
      targetDurationMinutes: readNumber(body, 'targetDurationMinutes', 60),
    };
  }
}

/** Satırlar okunurken negatif ve ondalıklı değerler kırpılır. */
function readRows(body: unknown): BlueprintOutcomeRow[] {
  const value = (body as Record<string, unknown> | null)?.['rows'];
  if (!Array.isArray(value)) return [];

  return value
    .filter((row): row is Record<string, unknown> => typeof row === 'object' && row !== null)
    .map((row) => ({
      outcomeId: readText(row, 'outcomeId'),
      easy: clampCell(row['easy']),
      medium: clampCell(row['medium']),
      hard: clampCell(row['hard']),
    }))
    .filter((row) => row.outcomeId.length > 0);
}

function clampCell(value: unknown): number {
  const parsed = Math.round(Number(value ?? 0));
  if (!Number.isFinite(parsed)) return 0;
  return Math.min(
    BLUEPRINT_LIMITS.questionsPerCell.max,
    Math.max(BLUEPRINT_LIMITS.questionsPerCell.min, parsed),
  );
}
