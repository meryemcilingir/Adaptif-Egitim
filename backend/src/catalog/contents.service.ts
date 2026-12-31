import { Injectable } from '@nestjs/common';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId } from '../shared/core/api/mock/db/query-engine.js';
import {
  COGNITIVE_LEVELS,
  DIFFICULTIES,
  type PublishState,
} from '../shared/features/adaptive-learning/models/common.model.js';
import {
  CONTENT_LIMITS,
  CONTENT_TYPES,
  type ContentItem,
} from '../shared/features/adaptive-learning/models/content-item.model.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope, scopeOf } from '../auth/scope.js';
import { businessRule } from '../common/errors/api-exception.js';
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
} from './field-validation.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'content.restored',
  REVIEW: 'content.updated',
  PUBLISHED: 'content.published',
  ARCHIVED: 'content.archived',
};

/**
 * İçerik kapsam kuralı — liste, detay ve (6. adımda) öğrenme uçlarının ORTAK yüklemi.
 *
 *  · Öğrenci: kayıtlı olduğu derslerin YALNIZCA yayındaki içerikleri.
 *  · Eğitmen: sorumlu olduğu derslerin içerikleri + kendi yazdıkları.
 *  · Program/global kapsam: tümü.
 */
export function isContentVisible(caller: Caller, content: ContentItem): boolean {
  if (scopeOf(caller) === 'own' && content.state !== 'PUBLISHED') return false;

  return (
    isWithinScope(caller, { courseId: content.courseId }) ||
    isWithinScope(caller, { ownerId: content.authorId })
  );
}

/** İçerik uçları — mock `content.handlers.ts`. */
@Injectable()
export class ContentsService {
  readonly crud: CrudService<ContentItem>;

  constructor(
    private readonly prisma: PrismaService,
    counters: CatalogCounters,
    audit: AuditService,
  ) {
    this.crud = new CrudService<ContentItem>(
      {
        store: new EntityStore<ContentItem>(prisma.contentItem, PUBLISHABLE_DATE_FIELDS),
        entityLabel: tx('server.entities.content', 'İçerik'),
        auditType: 'ContentItem',

        query: () => ({
          searchable: (content) => [
            content.title,
            content.description,
            content.authorName,
            ...content.tags,
          ],
          filters: {
            courseId: equals<ContentItem>((content) => content.courseId),
            outcomeId: equals<ContentItem>((content) => content.outcomeId),
            type: inList<ContentItem>((content) => content.type),
            difficulty: inList<ContentItem>((content) => content.difficulty),
            level: inList<ContentItem>((content) => content.level),
            state: inList<ContentItem>((content) => content.state),
            authorId: equals<ContentItem>((content) => content.authorId),
            tags: includesId<ContentItem>((content) => content.tags),
          },
          sorters: {
            estimatedDurationMinutes: (content) => content.estimatedDurationMinutes,
            type: (content) => content.type,
            difficulty: (content) => content.difficulty,
          },
          defaultSort: { field: 'updatedAt', direction: 'desc' },
        }),

        scope: isContentVisible,

        labelOf: (content) => content.title,

        create: async (body, caller, now) => {
          await this.validate(body);
          const author = await prisma.user.findUnique({ where: { id: caller.userId } });
          const at = now.toISOString();

          return {
            id: newId('cnt'),
            ...writableFields(body),
            state: 'DRAFT',
            authorId: caller.userId,
            authorName: author?.fullName ?? 'Bilinmiyor',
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
          await this.validate(body);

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
            { key: 'title', label: 'Başlık' },
            { key: 'description', label: 'Açıklama' },
            { key: 'type', label: 'İçerik türü' },
            { key: 'courseId', label: 'Ders' },
            { key: 'outcomeId', label: 'Kazanım' },
            { key: 'difficulty', label: 'Zorluk' },
            { key: 'level', label: 'Bilişsel seviye' },
            { key: 'estimatedDurationMinutes', label: 'Tahmini süre (dk)' },
            { key: 'tags', label: 'Etiketler' },
            { key: 'resourceUrl', label: 'Kaynak adresi' },
            { key: 'thumbnailUrl', label: 'Kapak görseli' },
          ]),

        // Öğrenci ilerlemesi olan içerik silinmez; geçmiş veri kopmasın diye arşivlenir.
        assertDeletable: async (content) => {
          const progressCount = await prisma.contentProgress.count({
            where: { contentId: content.id },
          });
          if (progressCount > 0) {
            throw businessRule(
              tx(
                'server.errors.contents.hasProgress',
                `Bu içerikte ${progressCount} öğrenci ilerlemesi var. Silmek yerine arşivleyin.`,
                { progressCount },
              ),
              {
                progressCount,
              },
            );
          }
        },

        assertPublishable: async (content) => {
          const outcome = await prisma.learningOutcome.findUnique({
            where: { id: content.outcomeId },
          });

          if (!outcome) {
            throw businessRule(
              tx(
                'server.errors.contents.outcomeMissing',
                'İçeriğin bağlı olduğu kazanım bulunamadı. Önce kazanımı seçin.',
              ),
            );
          }
          if (outcome.state !== 'PUBLISHED') {
            throw businessRule(
              tx(
                'server.errors.contents.outcomeUnpublished',
                `"${outcome.code}" kazanımı henüz yayınlanmadı. Önce kazanımı yayına alın.`,
                { code: outcome.code },
              ),
              { outcomeId: outcome.id, outcomeState: outcome.state },
            );
          }
        },

        auditActions: {
          created: 'content.created',
          updated: 'content.updated',
          deleted: 'content.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },

        afterChange: () => counters.afterContentChange(),
      },
      audit,
    );
  }

  private async validate(body: unknown): Promise<void> {
    const courseId = readText(body, 'courseId');
    const [course, outcome] = await Promise.all([
      this.prisma.course.findUnique({ where: { id: courseId } }),
      this.prisma.learningOutcome.findUnique({ where: { id: readText(body, 'outcomeId') } }),
    ]);

    new FieldValidator(body as Record<string, unknown> | null)
      .text('title', tx('server.fields.contentTitle', 'İçerik başlığı'), CONTENT_LIMITS.title)
      .text(
        'description',
        tx('server.fields.description', 'Açıklama'),
        CONTENT_LIMITS.description,
        { required: false },
      )
      .oneOf('type', tx('server.fields.contentType', 'İçerik türü'), CONTENT_TYPES)
      .reference('courseId', tx('server.fields.course', 'Ders'), () => course !== null)
      .reference('outcomeId', tx('server.fields.outcome', 'Kazanım'), () => outcome !== null)
      // Kazanım ile ders tutarlı olmalı; aksi hâlde öğrenme yolu kopar.
      .custom(
        'outcomeId',
        tx('server.errors.contents.outcomeCourse', 'Seçilen kazanım, seçilen derse ait değil.'),
        outcome?.courseId === courseId,
      )
      .oneOf('difficulty', tx('server.fields.difficulty', 'Zorluk'), DIFFICULTIES)
      .oneOf('level', tx('server.fields.cognitiveLevel', 'Bilişsel seviye'), COGNITIVE_LEVELS)
      .integer(
        'estimatedDurationMinutes',
        tx('server.fields.estimatedDuration', 'Tahmini süre'),
        CONTENT_LIMITS.estimatedDurationMinutes,
      )
      .tags('tags', tx('server.fields.tag', 'Etiket'), {
        max: CONTENT_LIMITS.tagCount.max,
        itemMax: CONTENT_LIMITS.tag.max,
      })
      .url(
        'thumbnailUrl',
        tx('server.fields.coverImageUrl', 'Kapak görseli adresi'),
        CONTENT_LIMITS.url,
      )
      .url('resourceUrl', tx('server.fields.resourceUrl', 'Kaynak adresi'), CONTENT_LIMITS.url, {
        required: readText(body, 'type') === 'external_link',
      })
      .assert();
  }
}

/** Gövdeden okunan, kullanıcının düzenleyebildiği alanlar (create/update ortak). */
function writableFields(body: unknown) {
  return {
    title: readText(body, 'title'),
    description: readText(body, 'description'),
    thumbnailUrl: readText(body, 'thumbnailUrl') || null,
    type: readText(body, 'type') as ContentItem['type'],
    courseId: readText(body, 'courseId'),
    outcomeId: readText(body, 'outcomeId'),
    difficulty: readText(body, 'difficulty') as ContentItem['difficulty'],
    level: readText(body, 'level') as ContentItem['level'],
    estimatedDurationMinutes: readNumber(body, 'estimatedDurationMinutes'),
    tags: readStringArray(body, 'tags'),
    resourceUrl: readText(body, 'resourceUrl') || null,
  };
}
