import { Module } from '@nestjs/common';

import { createCrudController } from '../common/crud/crud.controller.js';
import { BlueprintsController, ExamsController } from './assessment.controllers.js';
import { BlueprintsService } from './blueprints.service.js';
import { ExamContext } from './exam-context.js';
import { ExamsService } from './exams.service.js';

/** 4. adım — sınav planı (blueprint) ve sınav. */
@Module({
  controllers: [
    // Özgül yollar önce.
    BlueprintsController,
    ExamsController,
    createCrudController(
      'blueprints',
      // Mock: blueprint'in durum geçişi de `blueprint:write` ister.
      { read: 'blueprint:read', write: 'blueprint:write', publish: 'blueprint:write' },
      BlueprintsService,
    ),
    createCrudController('exams', { read: 'exam:read', write: 'exam:write', publish: 'exam:publish' }, ExamsService),
  ],
  providers: [BlueprintsService, ExamsService, ExamContext],
  exports: [ExamsService, ExamContext],
})
export class AssessmentModule {}
