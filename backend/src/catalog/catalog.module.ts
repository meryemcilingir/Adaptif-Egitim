import { Module } from '@nestjs/common';

import { createCrudController } from '../common/crud/crud.controller.js';
import { CatalogCounters } from './catalog-counters.js';
import { ContentsService } from './contents.service.js';
import { CoursesService } from './courses.service.js';
import { OutcomeGraphController } from './outcome-graph.controller.js';
import { OutcomesService } from './outcomes.service.js';
import { ProgramsService } from './programs.service.js';
import { ReferenceController } from './reference.controller.js';

/**
 * 2. adım — katalog: program, ders, kazanım, içerik ve referans listeleri.
 * İzinler mock handler'larıyla aynıdır.
 */
@Module({
  controllers: [
    // Özgül yollar önce (bkz. OutcomeGraphController).
    OutcomeGraphController,
    createCrudController('programs', { read: 'course:read', write: 'course:write', publish: 'course:publish' }, ProgramsService),
    createCrudController('courses', { read: 'course:read', write: 'course:write', publish: 'course:publish' }, CoursesService),
    createCrudController('outcomes', { read: 'outcome:read', write: 'outcome:write', publish: 'outcome:write' }, OutcomesService),
    createCrudController('contents', { read: 'content:read', write: 'content:write', publish: 'content:write' }, ContentsService),
    ReferenceController,
  ],
  providers: [CatalogCounters, ProgramsService, CoursesService, OutcomesService, ContentsService],
  exports: [ContentsService, OutcomesService],
})
export class CatalogModule {}
