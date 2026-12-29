import { Module } from '@nestjs/common';

import { createCrudController } from '../common/crud/crud.controller.js';
import { QuestionsController } from './questions.controller.js';
import { QuestionsService } from './questions.service.js';

/** 3. adım — soru bankası ve inceleme akışı. */
@Module({
  controllers: [
    // Özgül yollar önce (bkz. QuestionsController).
    QuestionsController,
    createCrudController(
      'questions',
      { read: 'question:read', write: 'question:write', publish: 'question:publish' },
      QuestionsService,
    ),
  ],
  providers: [QuestionsService],
  exports: [QuestionsService],
})
export class QuestionsModule {}
