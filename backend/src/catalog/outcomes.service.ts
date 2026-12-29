import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId } from '../shared/core/api/mock/db/query-engine.js';
import {
  COGNITIVE_LEVELS,
  DIFFICULTIES,
  type PublishState,
} from '../shared/features/adaptive-learning/models/common.model.js';
import {
  OUTCOME_LIMITS,
  type LearningOutcome,
  type OutcomeGraph,
} from '../shared/features/adaptive-learning/models/learning-outcome.model.js';
import {
  computeDepths,
  detectCycles,
  directDependents,
  findCyclePath,
} from '../shared/features/adaptive-learning/domain/outcome-graph.rules.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore, PUBLISHABLE_DATE_FIELDS } from '../common/crud/entity-store.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogCounters } from './catalog-counters.js';
import {
  FieldValidator,
  newId,
  readNumber,
  readStringArray,
  readText,
  sameCode,
} from './field-validation.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'outcome.restored',
  REVIEW: 'outcome.updated',
  PUBLISHED: 'outcome.published',
  ARCHIVED: 'outcome.archived',
};

type PrerequisiteMap = ReadonlyMap<string, readonly string[]>;

/**
 * Kazanım uçları — mock `outcome.handlers.ts`: CRUD + yayın akışı + önkoşul
 * yönetimi + grafik.
 *
 * Döngü kontrolü (BR-01) frontend'le AYNI saf fonksiyonları kullanır
 * (`domain/outcome-graph.rules.ts`) — iki taraf farklı sonuç veremez.
 */
@Injectable()
export class OutcomesService {
  readonly crud: CrudService<LearningOutcome>;
  private readonly store: EntityStore<LearningOutcome>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly counters: CatalogCounters,
    private readonly audit: AuditService,
  ) {
    this.store = new EntityStore<LearningOutcome>(prisma.learningOutcome, PUBLISHABLE_DATE_FIELDS);

    this.crud = new CrudService<LearningOutcome>(
      {
        store: this.store,
        entityLabel: tx('server.entities.outcome', 'Kazanım'),
        auditType: 'LearningOutcome',

        query: () => ({
          searchable: (outcome) => [
            outcome.code,
            outcome.title,
            outcome.description,
            ...outcome.tags,
          ],
          filters: {
            courseId: equals<LearningOutcome>((outcome) => outcome.courseId),
            level: inList<LearningOutcome>((outcome) => outcome.level),
            difficulty: inList<LearningOutcome>((outcome) => outcome.difficulty),
            state: inList<LearningOutcome>((outcome) => outcome.state),
            tags: includesId<LearningOutcome>((outcome) => outcome.tags),
            hasPrerequisite: (outcome, value) =>
              outcome.prerequisiteIds.length > 0 === (value === 'true' || value === true),
          },
          sorters: {
            estimatedDurationMinutes: (outcome) => outcome.estimatedDurationMinutes,
            prerequisiteCount: (outcome) => outcome.prerequisiteIds.length,
            questionCount: (outcome) => outcome.questionCount,
          },
          defaultSort: { field: 'code', direction: 'asc' },
        }),

        scope: (caller, outcome) => isWithinScope(caller, { courseId: outcome.courseId }),

        labelOf: (outcome) => `${outcome.code} · ${outcome.title}`,

        create: async (body, caller, now) => {
          const id = newId('out');
          await this.validate(body, null);

          const prerequisiteIds = readStringArray(body, 'prerequisiteIds');
          await this.assertNoCycle(id, prerequisiteIds);
          const at = now.toISOString();

          return {
            id,
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            title: readText(body, 'title'),
            description: readText(body, 'description'),
            courseId: readText(body, 'courseId'),
            level: readText(body, 'level') as LearningOutcome['level'],
            difficulty: readText(body, 'difficulty') as LearningOutcome['difficulty'],
            estimatedDurationMinutes: readNumber(body, 'estimatedDurationMinutes'),
            tags: readStringArray(body, 'tags'),
            prerequisiteIds,
            state: 'DRAFT',
            weight: readNumber(body, 'weight', 1),
            questionCount: 0,
            contentCount: 0,
            publishedAt: null,
            archivedAt: null,
            createdAt: at,
            updatedAt: at,
            version: 1,
            createdBy: caller.userId,
            updatedBy: caller.userId,
          };
        },

        update: async (existing, body, caller, now) => {
          await this.validate(body, existing.id);

          const prerequisiteIds = readStringArray(body, 'prerequisiteIds');
          await this.assertNoCycle(existing.id, prerequisiteIds);

          return {
            ...existing,
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            title: readText(body, 'title'),
            description: readText(body, 'description'),
            courseId: readText(body, 'courseId'),
            level: readText(body, 'level') as LearningOutcome['level'],
            difficulty: readText(body, 'difficulty') as LearningOutcome['difficulty'],
            estimatedDurationMinutes: readNumber(body, 'estimatedDurationMinutes'),
            tags: readStringArray(body, 'tags'),
            prerequisiteIds,
            weight: readNumber(body, 'weight', existing.weight),
            version: existing.version + 1,
            updatedAt: now.toISOString(),
            updatedBy: caller.userId,
          };
        },

        changesOf: (before, after) =>
          diffFields(before, after, [
            { key: 'code', label: 'Kod' },
            { key: 'title', label: 'Başlık' },
            { key: 'description', label: 'Açıklama' },
            { key: 'level', label: 'Bilişsel seviye' },
            { key: 'difficulty', label: 'Zorluk' },
            { key: 'estimatedDurationMinutes', label: 'Tahmini süre (dk)' },
            { key: 'weight', label: 'Ağırlık' },
            { key: 'tags', label: 'Etiketler' },
            { key: 'prerequisiteIds', label: 'Önkoşullar' },
          ]),

        assertDeletable: async (outcome) => {
          const outcomes = await this.store.all();
          const dependents = directDependents(toPrerequisiteMap(outcomes), outcome.id);

          if (dependents.length > 0) {
            const codes = dependents
              .map((id) => outcomes.find((item) => item.id === id)?.code ?? id)
              .join(', ');
            throw businessRule(
              tx(
                'server.errors.outcomes.isPrerequisite',
                `Bu kazanım ${dependents.length} kazanımın önkoşulu (${codes}). Silmeden önce bu bağlantıları kaldırın.`,
                { dependentsCount: dependents.length, codes },
              ),
              { dependents },
            );
          }

          // Mock ile aynı: yumuşak silinmiş sorular da sayılır (geçmiş sınavlar onlara bağlı olabilir).
          const questionCount = await prisma.question.count({
            where: { outcomeIds: { has: outcome.id } },
          });
          if (questionCount > 0) {
            throw businessRule(
              tx(
                'server.errors.outcomes.hasQuestions',
                `Bu kazanıma bağlı ${questionCount} soru var. Kazanımı silmeden önce soruları başka bir kazanıma taşıyın.`,
                { questionCount },
              ),
              { questionCount },
            );
          }

          // Mock'ta olmayan ek koruma: içerik bağı (aksi hâlde yabancı anahtar 500 verirdi).
          const contentCount = await prisma.contentItem.count({ where: { outcomeId: outcome.id } });
          if (contentCount > 0) {
            throw businessRule(
              tx(
                'server.errors.outcomes.hasContents',
                `Bu kazanıma bağlı ${contentCount} içerik var. Kazanımı silmeden önce içerikleri başka bir kazanıma taşıyın.`,
                { contentCount },
              ),
              { contentCount },
            );
          }
        },

        assertPublishable: async (outcome) => {
          // Yayınlanmamış bir önkoşula bağlı kazanım yayınlanamaz (BR-01 tamamlayıcısı).
          const prerequisites = await prisma.learningOutcome.findMany({
            where: { id: { in: [...outcome.prerequisiteIds] } },
            select: { id: true, code: true, state: true },
          });
          const unpublished = outcome.prerequisiteIds
            .map((id) => prerequisites.find((item) => item.id === id))
            .filter((item) => item !== undefined && item.state !== 'PUBLISHED');

          if (unpublished.length > 0) {
            throw businessRule(
              tx(
                'server.errors.outcomes.unpublishedPrerequisites',
                `Önkoşulları henüz yayınlanmamış: ${unpublished.map((item) => item!.code).join(', ')}. Önce önkoşul kazanımları yayına alın.`,
                { codes: unpublished.map((item) => item!.code).join(', ') },
              ),
              { unpublished: unpublished.map((item) => item!.id) },
            );
          }
        },

        auditActions: {
          created: 'outcome.created',
          updated: 'outcome.updated',
          deleted: 'outcome.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },

        afterChange: () => counters.afterCourseChange(),
      },
      audit,
    );
  }

  /* ── Grafik ──────────────────────────────────────────────────────────── */

  async graph(caller: Caller, courseId: string | null): Promise<OutcomeGraph> {
    const outcomes = (await this.store.all()).filter(
      (outcome) =>
        (!courseId || outcome.courseId === courseId) &&
        isWithinScope(caller, { courseId: outcome.courseId }),
    );
    const courses = await this.prisma.course.findMany({ select: { id: true, code: true } });
    return buildGraph(outcomes, new Map(courses.map((course) => [course.id, course.code])));
  }

  /**
   * Bir önkoşul adayının döngü oluşturup oluşturmayacağını önceden sorar —
   * form, kullanıcı seçim yaparken anında geri bildirim versin diye.
   */
  async validateGraph(body: unknown) {
    const outcomeId = readText(body, 'outcomeId');
    const candidateIds = readStringArray(body, 'prerequisiteIds');
    const outcomes = await this.store.all();
    const graph = withChange(outcomes, outcomeId, candidateIds);
    const codeOf = codeLookup(outcomes);

    for (const candidate of candidateIds) {
      const path = findCyclePath(graph, outcomeId, candidate);
      if (path) return { valid: false, candidateId: candidate, path: path.map(codeOf) };
    }

    return { valid: true, candidateId: null, path: [] };
  }

  /* ── Önkoşul yönetimi ────────────────────────────────────────────────── */

  async prerequisites(id: string) {
    const outcomes = await this.store.all();
    const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
    const outcome = byId.get(id);
    if (!outcome) throw notFound(tx('server.entities.outcome', 'Kazanım'));

    return {
      prerequisites: outcome.prerequisiteIds
        .map((prerequisiteId) => byId.get(prerequisiteId))
        .filter((item): item is LearningOutcome => item !== undefined),
      dependents: directDependents(toPrerequisiteMap(outcomes), outcome.id)
        .map((dependentId) => byId.get(dependentId))
        .filter((item): item is LearningOutcome => item !== undefined),
    };
  }

  async setPrerequisites(caller: Caller, id: string, body: unknown, request: Request) {
    const outcomes = await this.store.all();
    const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));
    const outcome = byId.get(id);
    if (!outcome) throw notFound(tx('server.entities.outcome', 'Kazanım'));

    const prerequisiteIds = readStringArray(body, 'prerequisiteIds');

    if (prerequisiteIds.length > OUTCOME_LIMITS.prerequisiteCount.max) {
      throw validation(
        tx(
          'server.errors.outcomes.prerequisiteMax',
          `Bir kazanıma en fazla ${OUTCOME_LIMITS.prerequisiteCount.max} önkoşul tanımlanabilir.`,
          { max: OUTCOME_LIMITS.prerequisiteCount.max },
        ),
      );
    }
    if (prerequisiteIds.some((prerequisiteId) => !byId.has(prerequisiteId))) {
      throw validation(
        tx(
          'server.errors.outcomes.prerequisiteMissing',
          'Seçilen önkoşullardan bazıları bulunamadı.',
        ),
      );
    }

    this.assertNoCycleIn(outcomes, outcome.id, prerequisiteIds);

    const updated: LearningOutcome = {
      ...outcome,
      prerequisiteIds,
      version: outcome.version + 1,
      updatedAt: new Date().toISOString(),
      updatedBy: caller.userId,
    };
    if (!(await this.store.replace(updated, outcome.version))) {
      throw conflict(
        tx(
          'server.errors.records.conflict',
          'Bu kayıt siz düzenlerken başka bir yerde değiştirildi. Sayfayı yenileyip değişikliklerinizi tekrar uygulayın.',
        ),
        { actualVersion: outcome.version },
      );
    }

    const codeOf = codeLookup(outcomes);
    await this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action: 'outcome.prerequisites.updated',
      target: {
        type: 'LearningOutcome',
        id: outcome.id,
        label: `${outcome.code} · ${outcome.title}`,
      },
      changes: [
        {
          field: 'prerequisiteIds',
          label: 'Önkoşullar',
          oldValue: outcome.prerequisiteIds.map(codeOf).join(', ') || null,
          newValue: prerequisiteIds.map(codeOf).join(', ') || null,
        },
      ],
      request,
    });

    return (await this.store.findById(id)) ?? updated;
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  private async assertNoCycle(
    outcomeId: string,
    prerequisiteIds: readonly string[],
  ): Promise<void> {
    this.assertNoCycleIn(await this.store.all(), outcomeId, prerequisiteIds);
  }

  /**
   * BR-01: Döngü oluşturacak önkoşul kaydedilmez. Hata mesajı döngü yolunu
   * kazanım KODLARIYLA gösterir.
   */
  private assertNoCycleIn(
    outcomes: readonly LearningOutcome[],
    outcomeId: string,
    prerequisiteIds: readonly string[],
  ): void {
    const graph = withChange(outcomes, outcomeId, prerequisiteIds);
    const codeOf = codeLookup(outcomes);

    for (const candidate of prerequisiteIds) {
      const path = findCyclePath(graph, outcomeId, candidate);
      if (!path) continue;

      throw businessRule(
        tx(
          'server.errors.outcomes.cycle',
          `Önkoşul döngüsü oluşuyor: ${path.map(codeOf).join(' → ')}. Bir kazanım doğrudan veya dolaylı olarak kendi önkoşulu olamaz.`,
          { path: path.map(codeOf).join(' → ') },
        ),
        { cyclePath: path },
      );
    }
  }

  private async validate(body: unknown, currentId: string | null): Promise<void> {
    const [outcomes, course] = await Promise.all([
      this.prisma.learningOutcome.findMany({ select: { id: true, code: true } }),
      this.prisma.course.findUnique({ where: { id: readText(body, 'courseId') } }),
    ]);

    new FieldValidator(body as Record<string, unknown> | null)
      .text('code', tx('server.fields.outcomeCode', 'Kazanım kodu'), OUTCOME_LIMITS.code)
      .unique('code', tx('server.fields.outcomeCode', 'Kazanım kodu'), (value) =>
        outcomes.some((outcome) => outcome.id !== currentId && sameCode(outcome.code, value)),
      )
      .text('title', tx('server.fields.outcomeName', 'Kazanım adı'), OUTCOME_LIMITS.title)
      .text(
        'description',
        tx('server.fields.description', 'Açıklama'),
        OUTCOME_LIMITS.description,
        { required: false },
      )
      .reference('courseId', tx('server.fields.course', 'Ders'), () => course !== null)
      .oneOf('level', tx('server.fields.cognitiveLevel', 'Bilişsel seviye'), COGNITIVE_LEVELS)
      .oneOf('difficulty', tx('server.fields.difficulty', 'Zorluk'), DIFFICULTIES)
      .integer(
        'estimatedDurationMinutes',
        tx('server.fields.estimatedDuration', 'Tahmini süre'),
        OUTCOME_LIMITS.estimatedDurationMinutes,
      )
      .integer('weight', tx('server.fields.weight', 'Ağırlık'), OUTCOME_LIMITS.weight)
      .tags('tags', tx('server.fields.tag', 'Etiket'), {
        max: OUTCOME_LIMITS.tagCount.max,
        itemMax: OUTCOME_LIMITS.tag.max,
      })
      .custom(
        'prerequisiteIds',
        tx(
          'server.errors.outcomes.prerequisiteSelectMax',
          `En fazla ${OUTCOME_LIMITS.prerequisiteCount.max} önkoşul seçilebilir.`,
          { max: OUTCOME_LIMITS.prerequisiteCount.max },
        ),
        readStringArray(body, 'prerequisiteIds').length <= OUTCOME_LIMITS.prerequisiteCount.max,
      )
      .assert();
  }
}

function toPrerequisiteMap(outcomes: readonly LearningOutcome[]): PrerequisiteMap {
  return new Map(outcomes.map((outcome) => [outcome.id, outcome.prerequisiteIds] as const));
}

/** Değişiklik uygulanmış hâliyle grafik — "kaydedilirse ne olur" sorusunun cevabı. */
function withChange(
  outcomes: readonly LearningOutcome[],
  outcomeId: string,
  prerequisiteIds: readonly string[],
): PrerequisiteMap {
  const map = new Map<string, readonly string[]>(toPrerequisiteMap(outcomes));
  map.set(outcomeId, prerequisiteIds);
  return map;
}

function codeLookup(outcomes: readonly LearningOutcome[]): (id: string) => string {
  const codes = new Map(outcomes.map((outcome) => [outcome.id, outcome.code]));
  return (id) => codes.get(id) ?? id;
}

/** Kazanım grafiği; döngüye dâhil kenarlar işaretlenir. */
function buildGraph(
  outcomes: readonly LearningOutcome[],
  courseCodes: ReadonlyMap<string, string>,
): OutcomeGraph {
  const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome] as const));
  const graph = toPrerequisiteMap(outcomes);

  const { cycles } = detectCycles(graph);
  const cycleEdges = new Set(
    cycles.flatMap((cycle) =>
      cycle.map((id, index) => `${cycle[(index + 1) % cycle.length]}->${id}`),
    ),
  );
  const depths = computeDepths(graph);

  return {
    nodes: outcomes.map((outcome) => ({
      id: outcome.id,
      code: outcome.code,
      title: outcome.title,
      level: outcome.level,
      difficulty: outcome.difficulty,
      state: outcome.state,
      courseId: outcome.courseId,
      courseCode: courseCodes.get(outcome.courseId) ?? '',
      depth: depths.get(outcome.id) ?? 0,
      prerequisiteCount: outcome.prerequisiteIds.filter((id) => byId.has(id)).length,
      dependentCount: directDependents(graph, outcome.id).length,
    })),
    edges: outcomes.flatMap((outcome) =>
      outcome.prerequisiteIds
        .filter((prerequisiteId) => byId.has(prerequisiteId))
        .map((prerequisiteId) => ({
          from: prerequisiteId,
          to: outcome.id,
          partOfCycle: cycleEdges.has(`${prerequisiteId}->${outcome.id}`),
        })),
    ),
    cycles,
  };
}
