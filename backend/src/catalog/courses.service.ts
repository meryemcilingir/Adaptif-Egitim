import { Injectable } from '@nestjs/common';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId } from '../shared/core/api/mock/db/query-engine.js';
import type { PublishState } from '../shared/features/adaptive-learning/models/common.model.js';
import {
  COURSE_CATEGORIES,
  COURSE_LEVELS,
  COURSE_LIMITS,
  type Course,
} from '../shared/features/adaptive-learning/models/course.model.js';
import { AuditService } from '../audit/audit.service.js';
import { isWithinScope } from '../auth/scope.js';
import { businessRule } from '../common/errors/api-exception.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore, PUBLISHABLE_DATE_FIELDS } from '../common/crud/entity-store.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogCounters } from './catalog-counters.js';
import { FieldValidator, newId, readNumber, readText, sameCode } from './field-validation.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'course.restored',
  REVIEW: 'course.updated',
  PUBLISHED: 'course.published',
  ARCHIVED: 'course.archived',
};

/** Yeni derse atanan varsayılan kart rengi paleti. */
const COURSE_COLORS = ['#4F46E5', '#0EA5E9', '#10B981', '#F59E0B', '#F43F5E', '#8B5CF6'];

/** Ders uçları — mock `course.handlers.ts`. */
@Injectable()
export class CoursesService {
  readonly crud: CrudService<Course>;

  constructor(
    private readonly prisma: PrismaService,
    counters: CatalogCounters,
    audit: AuditService,
  ) {
    this.crud = new CrudService<Course>(
      {
        store: new EntityStore<Course>(prisma.course, PUBLISHABLE_DATE_FIELDS),
        entityLabel: tx('server.entities.course', 'Ders'),
        auditType: 'Course',

        query: () => ({
          searchable: (course) => [
            course.code,
            course.name,
            course.description,
            course.instructorName,
          ],
          filters: {
            state: inList<Course>((course) => course.state),
            programId: equals<Course>((course) => course.programId),
            termId: equals<Course>((course) => course.termId),
            instructorId: equals<Course>((course) => course.instructorId),
            category: inList<Course>((course) => course.category),
            level: inList<Course>((course) => course.level),
            cohortId: includesId<Course>((course) => course.cohortIds),
          },
          sorters: {
            outcomeCount: (course) => course.outcomeCount,
            enrolledCount: (course) => course.enrolledCount,
            estimatedDurationHours: (course) => course.estimatedDurationHours,
          },
          defaultSort: { field: 'code', direction: 'asc' },
        }),

        scope: (caller, course) =>
          isWithinScope(caller, { courseId: course.id, cohortIds: course.cohortIds }) ||
          caller.courseIds.includes(course.id),

        labelOf: (course) => `${course.code} · ${course.name}`,

        create: async (body, caller, now) => {
          const instructorName = await this.validate(body, null);
          const at = now.toISOString();
          const courseCount = await prisma.course.count();

          return {
            id: newId('crs'),
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            name: readText(body, 'name'),
            description: readText(body, 'description'),
            programId: readText(body, 'programId'),
            termId: readText(body, 'termId'),
            instructorId: readText(body, 'instructorId'),
            instructorName,
            cohortIds: [],
            category: readText(body, 'category') as Course['category'],
            level: readText(body, 'level') as Course['level'],
            estimatedDurationHours: readNumber(body, 'estimatedDurationHours'),
            state: 'DRAFT',
            outcomeCount: 0,
            contentCount: 0,
            enrolledCount: 0,
            publishedAt: null,
            archivedAt: null,
            color: COURSE_COLORS[courseCount % COURSE_COLORS.length]!,
            createdAt: at,
            updatedAt: at,
            version: 1,
            createdBy: caller.userId,
            updatedBy: caller.userId,
          };
        },

        update: async (existing, body, caller, now) => {
          const instructorName = await this.validate(body, existing.id);

          return {
            ...existing,
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            name: readText(body, 'name'),
            description: readText(body, 'description'),
            programId: readText(body, 'programId'),
            termId: readText(body, 'termId'),
            instructorId: readText(body, 'instructorId'),
            instructorName,
            category: readText(body, 'category') as Course['category'],
            level: readText(body, 'level') as Course['level'],
            estimatedDurationHours: readNumber(body, 'estimatedDurationHours'),
            version: existing.version + 1,
            updatedAt: now.toISOString(),
            updatedBy: caller.userId,
          };
        },

        changesOf: (before, after) =>
          diffFields(before, after, [
            { key: 'code', label: 'Kod' },
            { key: 'name', label: 'Ad' },
            { key: 'description', label: 'Açıklama' },
            { key: 'instructorName', label: 'Eğitmen' },
            { key: 'category', label: 'Kategori' },
            { key: 'level', label: 'Seviye' },
            { key: 'estimatedDurationHours', label: 'Tahmini süre (saat)' },
            { key: 'programId', label: 'Program' },
          ]),

        assertDeletable: async (course) => {
          const outcomeCount = await prisma.learningOutcome.count({
            where: { courseId: course.id },
          });
          if (outcomeCount > 0) {
            throw businessRule(
              tx(
                'server.errors.courses.hasOutcomes',
                `Bu derse bağlı ${outcomeCount} kazanım var. Dersi silmeden önce kazanımları kaldırın.`,
                { outcomeCount },
              ),
              { outcomeCount },
            );
          }
          /*
           * Mock'ta olmayan ek koruma: kazanımı olmayan ama içeriği olan bir ders
           * silinirse içerikler sahipsiz kalırdı (mock bunu fark etmiyordu;
           * veritabanının yabancı anahtarı ise silmeyi 500 ile reddederdi).
           */
          const contentCount = await prisma.contentItem.count({ where: { courseId: course.id } });
          if (contentCount > 0) {
            throw businessRule(
              tx(
                'server.errors.courses.hasContents',
                `Bu derse bağlı ${contentCount} içerik var. Dersi silmeden önce içerikleri kaldırın.`,
                { contentCount },
              ),
              { contentCount },
            );
          }
        },

        assertPublishable: async (course) => {
          const published = await prisma.learningOutcome.count({
            where: { courseId: course.id, state: 'PUBLISHED' },
          });
          if (published === 0) {
            throw businessRule(
              tx(
                'server.errors.courses.noPublishedOutcome',
                'Yayınlanmış kazanımı olmayan bir ders yayınlanamaz. Önce en az bir kazanımı yayına alın.',
              ),
            );
          }
        },

        auditActions: {
          created: 'course.created',
          updated: 'course.updated',
          deleted: 'course.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },

        afterChange: () => counters.afterCourseChange(),
      },
      audit,
    );
  }

  /** Doğrular; geçerliyse eğitmenin adını döner. */
  private async validate(body: unknown, currentId: string | null): Promise<string> {
    const [courses, program, term, instructor] = await Promise.all([
      this.prisma.course.findMany({ select: { id: true, code: true } }),
      this.prisma.program.findUnique({ where: { id: readText(body, 'programId') } }),
      this.prisma.term.findUnique({ where: { id: readText(body, 'termId') } }),
      this.prisma.user.findUnique({ where: { id: readText(body, 'instructorId') } }),
    ]);

    new FieldValidator(body as Record<string, unknown> | null)
      .text('code', tx('server.fields.courseCode', 'Ders kodu'), COURSE_LIMITS.code)
      .unique('code', tx('server.fields.courseCode', 'Ders kodu'), (value) =>
        courses.some((course) => course.id !== currentId && sameCode(course.code, value)),
      )
      .text('name', tx('server.fields.courseName', 'Ders adı'), COURSE_LIMITS.name)
      .text('description', tx('server.fields.description', 'Açıklama'), COURSE_LIMITS.description, {
        required: false,
      })
      .reference('programId', tx('server.fields.program', 'Program'), () => program !== null)
      .reference('termId', tx('server.fields.term', 'Dönem'), () => term !== null)
      .reference(
        'instructorId',
        tx('server.fields.instructor', 'Eğitmen'),
        () => instructor?.roles.includes('INSTRUCTOR') ?? false,
      )
      .oneOf('category', tx('server.fields.category', 'Kategori'), COURSE_CATEGORIES)
      .oneOf('level', tx('server.fields.level', 'Seviye'), COURSE_LEVELS)
      .integer(
        'estimatedDurationHours',
        tx('server.fields.estimatedDuration', 'Tahmini süre'),
        COURSE_LIMITS.estimatedDurationHours,
      )
      .assert();

    return instructor?.fullName ?? '';
  }
}
