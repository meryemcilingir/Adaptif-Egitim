import { Injectable } from '@nestjs/common';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList } from '../shared/core/api/mock/db/query-engine.js';
import type { PublishState } from '../shared/features/adaptive-learning/models/common.model.js';
import {
  PROGRAM_LIMITS,
  type Program,
} from '../shared/features/adaptive-learning/models/program.model.js';
import { AuditService } from '../audit/audit.service.js';
import { businessRule } from '../common/errors/api-exception.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore, PUBLISHABLE_DATE_FIELDS } from '../common/crud/entity-store.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { CatalogCounters } from './catalog-counters.js';
import { FieldValidator, newId, readText, sameCode } from './field-validation.js';
import { tx } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'program.restored',
  REVIEW: 'program.updated',
  PUBLISHED: 'program.published',
  ARCHIVED: 'program.archived',
};

/** Program uçları — mock `program.handlers.ts`. */
@Injectable()
export class ProgramsService {
  readonly crud: CrudService<Program>;

  constructor(
    private readonly prisma: PrismaService,
    counters: CatalogCounters,
    audit: AuditService,
  ) {
    this.crud = new CrudService<Program>(
      {
        store: new EntityStore<Program>(prisma.program, PUBLISHABLE_DATE_FIELDS),
        entityLabel: tx('server.entities.program', 'Program'),
        auditType: 'Program',

        query: () => ({
          searchable: (program) => [program.code, program.name, program.description],
          filters: {
            state: inList<Program>((program) => program.state),
            coordinatorId: equals<Program>((program) => program.coordinatorId),
          },
          sorters: {
            courseCount: (program) => program.courseCount,
            outcomeCount: (program) => program.outcomeCount,
            studentCount: (program) => program.studentCount,
          },
          defaultSort: { field: 'code', direction: 'asc' },
        }),

        // Programlar kurum genelindedir; okuma izni olan herkes listeyi görebilir.
        scope: () => true,

        labelOf: (program) => `${program.code} · ${program.name}`,

        create: async (body, caller, now) => {
          const coordinatorName = await this.validate(body, null);
          const at = now.toISOString();

          return {
            id: newId('prg'),
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            name: readText(body, 'name'),
            description: readText(body, 'description'),
            state: 'DRAFT',
            coordinatorId: readText(body, 'coordinatorId'),
            coordinatorName,
            courseCount: 0,
            outcomeCount: 0,
            studentCount: 0,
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
          const coordinatorName = await this.validate(body, existing.id);

          return {
            ...existing,
            code: readText(body, 'code').toLocaleUpperCase('tr-TR'),
            name: readText(body, 'name'),
            description: readText(body, 'description'),
            coordinatorId: readText(body, 'coordinatorId'),
            coordinatorName,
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
            { key: 'coordinatorName', label: 'Koordinatör' },
          ]),

        assertDeletable: async (program) => {
          const courseCount = await prisma.course.count({ where: { programId: program.id } });
          if (courseCount > 0) {
            throw businessRule(
              tx(
                'server.errors.programs.hasCourses',
                `Bu programa bağlı ${courseCount} ders var. Programı silmeden önce dersleri başka bir programa taşıyın veya silin.`,
                { courseCount },
              ),
              { courseCount },
            );
          }
        },

        assertPublishable: async (program) => {
          const courseCount = await prisma.course.count({ where: { programId: program.id } });
          if (courseCount === 0) {
            throw businessRule(
              tx(
                'server.errors.programs.noCourses',
                'Ders içermeyen bir program yayınlanamaz. Önce en az bir ders ekleyin.',
              ),
            );
          }
        },

        auditActions: {
          created: 'program.created',
          updated: 'program.updated',
          deleted: 'program.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },

        afterChange: () => counters.programs(),
      },
      audit,
    );
  }

  /** Doğrular; geçerliyse koordinatörün adını döner. */
  private async validate(body: unknown, currentId: string | null): Promise<string> {
    const [programs, coordinator] = await Promise.all([
      this.prisma.program.findMany({ select: { id: true, code: true } }),
      this.prisma.user.findUnique({ where: { id: readText(body, 'coordinatorId') } }),
    ]);

    new FieldValidator(body as Record<string, unknown> | null)
      .text('code', tx('server.fields.programCode', 'Program kodu'), PROGRAM_LIMITS.code)
      .unique('code', tx('server.fields.programCode', 'Program kodu'), (value) =>
        programs.some((program) => program.id !== currentId && sameCode(program.code, value)),
      )
      .text('name', tx('server.fields.programName', 'Program adı'), PROGRAM_LIMITS.name)
      .text(
        'description',
        tx('server.fields.description', 'Açıklama'),
        PROGRAM_LIMITS.description,
        { required: false },
      )
      .reference(
        'coordinatorId',
        tx('server.fields.coordinator', 'Koordinatör'),
        () => coordinator !== null,
      )
      .assert();

    return coordinator?.fullName ?? '';
  }
}
