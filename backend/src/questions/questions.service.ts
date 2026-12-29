import { Injectable } from '@nestjs/common';
import type { Request } from 'express';

import type { AuditAction } from '../shared/core/observability/audit.model.js';
import { equals, inList, includesId } from '../shared/core/api/mock/db/query-engine.js';
import {
  COGNITIVE_LEVELS,
  DIFFICULTIES,
  type PublishState,
} from '../shared/features/adaptive-learning/models/common.model.js';
import { ITEM_FLAG_LABELS } from '../shared/features/adaptive-learning/models/item-analysis.model.js';
import {
  QUESTION_LIMITS,
  QUESTION_TYPES,
  QUESTION_TYPE_META,
  type Question,
  type QuestionAttachment,
  type QuestionComment,
  type QuestionCommentAction,
  type QuestionDetail,
  type QuestionMatchPair,
  type QuestionOption,
  type QuestionSequenceItem,
  type QuestionStatistics,
  type QuestionUsage,
  type QuestionVersion,
} from '../shared/features/adaptive-learning/models/question.model.js';
import {
  canCreateNewVersion,
  canDecideReview,
  canPublishQuestion,
  canResubmitForReview,
  canSubmitForReview,
  isQuestionEditable,
  questionEditBlockedReason,
  validateAnswerShape,
} from '../shared/features/adaptive-learning/domain/question.rules.js';
import { label as stateLabel } from '../shared/features/adaptive-learning/domain/publish-workflow.js';
import { AuditService } from '../audit/audit.service.js';
import type { Caller } from '../auth/caller.js';
import { isWithinScope } from '../auth/scope.js';
import {
  FieldValidator,
  newId,
  readNumber,
  readStringArray,
  readText,
  sameCode,
} from '../catalog/field-validation.js';
import { CrudService, diffFields } from '../common/crud/crud.service.js';
import { EntityStore } from '../common/crud/entity-store.js';
import { businessRule, conflict, notFound, validation } from '../common/errors/api-exception.js';
import { richTextLength, sanitizeRichText } from '../common/html/rich-text.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { tx, txEnum } from '../shared/core/api/server-text.js';

const TRANSITION_ACTIONS: Readonly<Record<PublishState, AuditAction>> = {
  DRAFT: 'question.restored',
  REVIEW: 'question.updated',
  PUBLISHED: 'question.published',
  ARCHIVED: 'question.archived',
};

const QUESTION_DATE_FIELDS = [
  'createdAt',
  'updatedAt',
  'publishedAt',
  'archivedAt',
  'deletedAt',
] as const;

const BULK_ACTIONS = ['publish', 'archive', 'restore', 'delete'] as const;
type BulkAction = (typeof BULK_ACTIONS)[number];

/**
 * Soru bankası — mock `question.handlers.ts` + `question-detail.ts`.
 *
 * Ortak CRUD + yayın akışı `CrudService`'ten gelir; versiyonlama, inceleme
 * akışı (Taslak → İncelemede → Revizyon → Onaylandı → Yayında), yorum, favori,
 * yumuşak silme ve toplu işlemler burada. Cevap yapısı ve düzenlenebilirlik
 * kuralları frontend'le ortak (`domain/question.rules.ts`).
 */
@Injectable()
export class QuestionsService {
  readonly crud: CrudService<Question>;
  private readonly store: EntityStore<Question>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {
    this.store = new EntityStore<Question>(prisma.question, QUESTION_DATE_FIELDS);

    this.crud = new CrudService<Question>(
      {
        store: this.store,
        entityLabel: tx('server.entities.question', 'Soru'),
        auditType: 'Question',

        query: async (caller) => {
          const flagged = new Set(
            (
              await prisma.itemAnalysis.findMany({
                where: { NOT: { flags: { isEmpty: true } } },
                select: { questionId: true },
              })
            ).map((analysis) => analysis.questionId),
          );

          return {
            searchable: (question) => [
              question.code,
              question.title,
              question.stem,
              ...question.tags,
            ],
            filters: {
              courseId: equals<Question>((question) => question.courseId),
              outcomeId: includesId<Question>((question) => question.outcomeIds),
              type: inList<Question>((question) => question.type),
              difficulty: inList<Question>((question) => question.difficulty),
              level: inList<Question>((question) => question.level),
              state: inList<Question>((question) => question.state),
              reviewStatus: inList<Question>((question) => question.reviewStatus),
              tags: includesId<Question>((question) => question.tags),
              favoriteOnly: (question, value) =>
                isTrue(value) ? question.favoritedBy.includes(caller.userId) : true,
              flaggedOnly: (question, value) => (isTrue(value) ? flagged.has(question.id) : true),
            },
            sorters: {
              points: (question) => question.points,
              estimatedSolveTimeSeconds: (question) => question.estimatedSolveTimeSeconds,
              usageCount: (question) => question.usageCount,
              versionNumber: (question) => question.versionNumber,
            },
            defaultSort: { field: 'updatedAt', direction: 'desc' },
          };
        },

        // Yumuşak silinmiş sorular hiçbir listede görünmez.
        scope: (caller, question) =>
          question.deletedAt === null && isWithinScope(caller, { courseId: question.courseId }),

        labelOf: (question) => `${question.code} · ${question.title}`,

        create: async (body, caller, now) => {
          await this.validate(body, null);
          const at = now.toISOString();

          return {
            id: newId('qst'),
            ...writableFields(body),
            state: 'DRAFT',
            reviewStatus: 'NONE',
            rubricId: null,
            versionNumber: 1,
            pendingChangeNote: null,
            publishedVersion: null,
            usageCount: 0,
            favoritedBy: [],
            archivedAt: null,
            deletedAt: null,
            publishedAt: null,
            createdAt: at,
            updatedAt: at,
            version: 1,
            createdBy: caller.userId,
            updatedBy: caller.userId,
          } as Question;
        },

        update: async (existing, body, caller, now) => {
          /*
           * Ortak servis yalnızca genel `isEditable` (Taslak/İncelemede) kontrolünü
           * yapar; soruya özgü kural (BR-02: yalnızca taslak ve revizyon istenen
           * düzenlenebilir) burada uygulanır.
           */
          if (!isQuestionEditable(existing.state, existing.reviewStatus)) {
            throw businessRule(questionEditBlockedReason(existing.state, existing.reviewStatus));
          }
          await this.validate(body, existing.id);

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
            { key: 'code', label: 'Kod' },
            { key: 'title', label: 'Başlık' },
            { key: 'stem', label: 'Soru gövdesi' },
            { key: 'type', label: 'Soru türü' },
            { key: 'difficulty', label: 'Zorluk' },
            { key: 'level', label: 'Bloom seviyesi' },
            { key: 'points', label: 'Puan' },
            { key: 'estimatedSolveTimeSeconds', label: 'Tahmini süre (sn)' },
            { key: 'explanation', label: 'Açıklama' },
            { key: 'tags', label: 'Etiketler' },
            { key: 'outcomeIds', label: 'Kazanımlar' },
          ]),

        assertDeletable: async (question) => {
          if (question.usageCount > 0) {
            throw businessRule(
              tx(
                'server.errors.questions.usedInExams',
                `Bu soru ${question.usageCount} sınavda kullanılmış. Silmek yerine arşivleyin.`,
                { usageCount: question.usageCount },
              ),
              { usageCount: question.usageCount },
            );
          }
        },

        assertPublishable: async (question) => {
          // Ölçme uzmanı onayı ŞARTTIR (Onaylandı → Yayında).
          if (!canPublishQuestion(question.state, question.reviewStatus)) {
            throw businessRule(
              tx(
                'server.errors.questions.needsApproval',
                'Soru yayına alınmadan önce ölçme uzmanı tarafından onaylanmalıdır.',
              ),
            );
          }

          const issues = validateAnswerShape(question);
          if (issues.length > 0) {
            throw businessRule(
              tx(
                'server.errors.questions.cannotPublish',
                `Soru yayına alınamaz: ${issues[0]!.message}`,
                { message: issues[0]!.message },
              ),
              { issues },
            );
          }

          const found = await prisma.learningOutcome.count({
            where: { id: { in: [...question.outcomeIds] } },
          });
          if (question.outcomeIds.length === 0 || found !== new Set(question.outcomeIds).size) {
            throw businessRule(
              tx(
                'server.errors.questions.needsOutcome',
                'Soru en az bir geçerli kazanıma bağlı olmalıdır.',
              ),
            );
          }
        },

        auditActions: {
          created: 'question.created',
          updated: 'question.updated',
          deleted: 'question.deleted',
          transition: (target) => TRANSITION_ACTIONS[target],
        },

        afterChange: async () => {
          // Yayına alınan her soru için değişmez bir snapshot yazılır (BR-03).
          await this.snapshotNewlyPublished();
          // İncelemeden çıkan sorunun inceleme alt durumu anlamsızdır — sıfırlanır.
          await prisma.question.updateMany({
            where: { NOT: [{ state: 'REVIEW' }, { reviewStatus: 'NONE' }] },
            data: { reviewStatus: 'NONE' },
          });
        },
      },
      audit,
    );
  }

  /* ── Detay, versiyonlar ──────────────────────────────────────────────── */

  /** Detay ekranı: soru + kazanımlar + versiyonlar + istatistik + kullanım + yorumlar. */
  async detail(caller: Caller, id: string): Promise<QuestionDetail> {
    const question = await this.findAccessible(caller, id);

    const [course, outcomes, versions, statistics, usage, names, comments] = await Promise.all([
      this.prisma.course.findUnique({
        where: { id: question.courseId },
        select: { code: true, name: true },
      }),
      this.prisma.learningOutcome.findMany({
        where: { id: { in: [...question.outcomeIds] } },
        select: { id: true, code: true, title: true },
      }),
      this.versionsOf(question.id),
      this.statisticsOf(question.id),
      this.usageOf(question.id),
      this.userNames([question.createdBy, question.updatedBy]),
      this.commentsOf(question.id),
    ]);
    const byId = new Map(outcomes.map((outcome) => [outcome.id, outcome]));

    return {
      question,
      courseCode: course?.code ?? '',
      courseName: course?.name ?? '',
      outcomes: question.outcomeIds
        .map((outcomeId) => byId.get(outcomeId))
        .filter((outcome) => outcome !== undefined),
      versions,
      statistics,
      usage,
      createdByName: names(question.createdBy),
      updatedByName: names(question.updatedBy),
      isFavorite: question.favoritedBy.includes(caller.userId),
      isEditable: isQuestionEditable(question.state, question.reviewStatus),
      comments,
    };
  }

  async versions(caller: Caller, id: string): Promise<QuestionVersion[]> {
    const question = await this.findAccessible(caller, id);
    return this.versionsOf(question.id);
  }

  async compareVersions(caller: Caller, id: string, from: number, to: number) {
    const question = await this.findAccessible(caller, id);
    const versions = await this.versionsOf(question.id);
    const fromVersion = versions.find((item) => item.versionNumber === from);
    const toVersion = versions.find((item) => item.versionNumber === to);

    if (!fromVersion || !toVersion) {
      throw validation(
        tx(
          'server.errors.questions.versionMissing',
          'Karşılaştırılacak versiyonlardan biri bulunamadı.',
        ),
      );
    }
    return { from: fromVersion, to: toVersion };
  }

  /**
   * Yeni versiyon (BR-02): yayındaki hâl snapshot olarak korunur, soru taslağa
   * döner ve versiyon numarası artar. Geçmiş sınavlar eski snapshot'ı kullanır (BR-03).
   */
  async createVersion(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<Question> {
    const question = await this.findAccessible(caller, id);

    if (!canCreateNewVersion(question.state)) {
      throw businessRule(
        tx(
          'server.errors.questions.newVersionPublishedOnly',
          'Yeni versiyon yalnızca yayındaki bir soru için oluşturulabilir. Taslak sorular doğrudan düzenlenir.',
        ),
        { state: question.state },
      );
    }

    const changeNote = readText(body, 'changeNote');
    new FieldValidator(body as Record<string, unknown> | null)
      .text(
        'changeNote',
        tx('server.fields.changeNote', 'Değişiklik notu'),
        QUESTION_LIMITS.changeNote,
      )
      .assert();

    // Yayına alma sırasında snapshot zaten yazıldıysa ikinci kez yazılmaz.
    const captured = await this.prisma.questionVersion.count({
      where: { questionId: question.id, versionNumber: question.versionNumber },
    });
    if (captured === 0) {
      await this.writeSnapshot(question, question.versionNumber, changeNote, caller.userId);
    }

    const updated = await this.patch(question, caller, {
      state: 'DRAFT',
      versionNumber: question.versionNumber + 1,
      pendingChangeNote: changeNote,
    });

    await this.writeAudit(caller, request, 'question.versioned', updated, changeNote);
    return updated;
  }

  /* ── Kopyala, favori, yumuşak silme ──────────────────────────────────── */

  /** Kopya daima taslak ve favorisiz başlar. */
  async duplicate(caller: Caller, id: string, request: Request): Promise<Question> {
    const source = await this.findAccessible(caller, id);
    const at = new Date().toISOString();

    const copy: Question = {
      ...source,
      id: newId('qst'),
      code: await this.uniqueCode(source.code),
      title: `${source.title} (kopya)`,
      state: 'DRAFT',
      reviewStatus: 'NONE',
      versionNumber: 1,
      pendingChangeNote: null,
      publishedVersion: null,
      usageCount: 0,
      favoritedBy: [],
      archivedAt: null,
      deletedAt: null,
      createdAt: at,
      updatedAt: at,
      version: 1,
      createdBy: caller.userId,
      updatedBy: caller.userId,
    };

    await this.store.insert(copy);
    await this.writeAudit(caller, request, 'question.duplicated', copy, `Kaynak: ${source.code}`);
    return (await this.store.findById(copy.id)) ?? copy;
  }

  /** Favori kullanıcıya özeldir; sürüm değişmez (içerik değişikliği değildir). */
  async setFavorite(caller: Caller, id: string, body: unknown): Promise<Question> {
    const question = await this.findAccessible(caller, id);
    const favorite = (body as { favorite?: unknown } | null)?.favorite === true;
    const others = question.favoritedBy.filter((userId) => userId !== caller.userId);

    await this.prisma.question.update({
      where: { id: question.id },
      data: { favoritedBy: favorite ? [...others, caller.userId] : others },
    });
    return (await this.store.findById(question.id))!;
  }

  /** Yumuşak silme (BR-36): kayıt korunur, listelerden düşer. */
  async softDelete(caller: Caller, id: string, request: Request): Promise<Question> {
    const question = await this.findAccessible(caller, id);
    if (question.state === 'PUBLISHED') {
      throw businessRule(
        tx('server.errors.questions.deletePublished', 'Yayındaki soru silinemez; önce arşivleyin.'),
      );
    }

    const updated = await this.patch(
      question,
      caller,
      { deletedAt: new Date() },
      { bumpVersion: false },
    );
    await this.writeAudit(caller, request, 'question.deleted', updated, null);
    return updated;
  }

  async restore(caller: Caller, id: string, request: Request): Promise<Question> {
    const question = await this.store.findById(id);
    if (!question) throw notFound('Soru');
    assertQuestionScope(caller, question);

    if (question.deletedAt === null)
      throw businessRule(tx('server.errors.questions.notDeleted', 'Bu soru zaten silinmemiş.'));

    const updated = await this.patch(
      question,
      caller,
      { deletedAt: null, state: 'DRAFT', reviewStatus: 'NONE', archivedAt: null },
      { bumpVersion: false },
    );
    await this.writeAudit(caller, request, 'question.restored', updated, null);
    return updated;
  }

  /* ── İnceleme akışı ──────────────────────────────────────────────────── */

  /**
   * Eğitmen taslağı incelemeye gönderir. Genel `/transition` ucu BİLEREK
   * kullanılmaz: o uç `question:publish` ister; kendi taslağını göndermek
   * yayınlama değildir, `question:write` yeterlidir.
   */
  async submitReview(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<Question> {
    const question = await this.findAccessible(caller, id);
    if (!canSubmitForReview(question.state)) {
      throw businessRule(
        tx(
          'server.errors.questions.submitDraftOnly',
          'Yalnızca taslak durumdaki bir soru incelemeye gönderilebilir.',
        ),
        {
          state: question.state,
        },
      );
    }

    const updated = await this.patch(question, caller, {
      state: 'REVIEW',
      reviewStatus: 'UNDER_REVIEW',
    });
    await this.writeComment(caller, updated, 'submitted', readText(body, 'message'));
    await this.writeAudit(caller, request, 'question.submitted_review', updated, null);
    return updated;
  }

  async resubmitReview(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<Question> {
    const question = await this.findAccessible(caller, id);
    if (!canResubmitForReview(question.state, question.reviewStatus)) {
      throw businessRule(
        tx(
          'server.errors.questions.resubmitRevisionOnly',
          'Yalnızca revizyon istenen bir soru yeniden incelemeye gönderilebilir.',
        ),
        {
          state: question.state,
          reviewStatus: question.reviewStatus,
        },
      );
    }

    const updated = await this.patch(question, caller, {
      state: 'REVIEW',
      reviewStatus: 'UNDER_REVIEW',
    });
    await this.writeComment(caller, updated, 'resubmitted', readText(body, 'message'));
    await this.writeAudit(caller, request, 'question.resubmitted', updated, null);
    return updated;
  }

  /** Ölçme uzmanı onaylar — yayına almak ayrı bir adımdır. */
  async approve(caller: Caller, id: string, body: unknown, request: Request): Promise<Question> {
    const question = await this.findDecidable(
      caller,
      id,
      tx(
        'server.errors.questions.approveInReviewOnly',
        'Yalnızca incelemedeki bir soru onaylanabilir.',
      ),
    );
    const updated = await this.patch(question, caller, { reviewStatus: 'APPROVED' });
    await this.writeComment(caller, updated, 'approved', readText(body, 'message'));
    await this.writeAudit(caller, request, 'question.approved', updated, null);
    return updated;
  }

  /** Düzeltme ister — gerekçe ZORUNLU; eğitmen ne yapacağını bilmelidir. */
  async requestRevision(
    caller: Caller,
    id: string,
    body: unknown,
    request: Request,
  ): Promise<Question> {
    const question = await this.findDecidable(
      caller,
      id,
      tx(
        'server.errors.questions.reviseInReviewOnly',
        'Yalnızca incelemedeki bir soru için revizyon istenebilir.',
      ),
    );
    const message = requiredMessage(body, tx('server.fields.revisionReason', 'Revizyon gerekçesi'));
    const updated = await this.patch(question, caller, { reviewStatus: 'REVISION_REQUESTED' });
    await this.writeComment(caller, updated, 'revision_requested', message);
    await this.writeAudit(caller, request, 'question.revision_requested', updated, message);
    return updated;
  }

  /**
   * Reddet. Sonuç durumu "revizyon istendi" ile aynıdır (ayrı bir "Reddedildi"
   * durumu yok); fark yorum akışındaki eylem etiketindedir.
   */
  async reject(caller: Caller, id: string, body: unknown, request: Request): Promise<Question> {
    const question = await this.findDecidable(
      caller,
      id,
      tx(
        'server.errors.questions.rejectInReviewOnly',
        'Yalnızca incelemedeki bir soru reddedilebilir.',
      ),
    );
    const message = requiredMessage(body, tx('server.fields.rejectionReason', 'Red gerekçesi'));
    const updated = await this.patch(question, caller, { reviewStatus: 'REVISION_REQUESTED' });
    await this.writeComment(caller, updated, 'rejected', message);
    await this.writeAudit(caller, request, 'question.rejected', updated, message);
    return updated;
  }

  async addComment(caller: Caller, id: string, body: unknown): Promise<QuestionComment> {
    const question = await this.findAccessible(caller, id);
    return this.writeComment(caller, question, 'comment', requiredMessage(body, 'Yorum'));
  }

  /* ── Toplu işlemler, dışa/içe aktarma ────────────────────────────────── */

  /**
   * Toplu işlem — kısmi başarı raporlanır (`succeeded` / `failed`).
   *
   * Mock'tan fark (güvenlik): yayınlama, arşivleme ve taslağa alma yayın yetkisi
   * (`question:publish`) ister. Mock bu ucu yalnızca `question:write` ile açıyordu;
   * bu da eğitmenin, ölçme uzmanına ait yayın kararını toplu işlemle vermesine
   * izin veriyordu. Yetkisiz satırlar 403 yerine gerekçesiyle `failed` listesine
   * girer — arayüzün kısmi sonuç gösterimi aynen çalışır.
   */
  async bulk(caller: Caller, body: unknown, request: Request) {
    const raw = body as { ids?: unknown; action?: unknown } | null;
    const ids = Array.isArray(raw?.ids)
      ? raw.ids.filter((id): id is string => typeof id === 'string')
      : [];
    const action = String(raw?.action ?? '');

    if (ids.length === 0)
      throw validation(
        tx('server.errors.questions.bulkNoSelection', 'İşlem uygulanacak soru seçilmedi.'),
      );
    if (!(BULK_ACTIONS as readonly string[]).includes(action))
      throw validation(
        tx('server.errors.questions.bulkInvalidAction', 'Geçersiz toplu işlem türü.'),
      );

    const succeeded: string[] = [];
    const failed: { id: string; title: string; reason: string }[] = [];
    const questions = new Map(
      (await this.store.all({ id: { in: ids } })).map((question) => [question.id, question]),
    );

    for (const id of ids) {
      const question = questions.get(id);
      if (!question || question.deletedAt !== null) {
        failed.push({
          id,
          title: id,
          reason: tx('server.errors.questions.notFound', 'Soru bulunamadı.'),
        });
        continue;
      }
      if (!isWithinScope(caller, { courseId: question.courseId })) {
        failed.push({
          id,
          title: question.title,
          reason: tx('server.errors.questions.outOfScope', 'Bu soru kapsamınız dışında.'),
        });
        continue;
      }

      const reason = await this.applyBulk(caller, question, action as BulkAction, request);
      if (reason) failed.push({ id, title: question.title, reason });
      else succeeded.push(id);
    }

    return { succeeded, failed };
  }

  /** Dışa aktarma — seçili (ya da kapsamdaki tüm) sorular taşınabilir biçimde. */
  async export(caller: Caller, body: unknown) {
    const ids = readStringArray(body, 'ids');
    const questions = (
      await this.store.all({ deletedAt: null, ...(ids.length ? { id: { in: ids } } : {}) })
    ).filter((question) => isWithinScope(caller, { courseId: question.courseId }));

    return {
      exportedAt: new Date().toISOString(),
      count: questions.length,
      questions: questions.map(toExportRow),
    };
  }

  /** İçe aktarma ÖNİZLEMESİ — kayıt yazmaz; satır satır neyin geçerli olduğunu döner. */
  async importPreview(body: unknown) {
    const rows = Array.isArray((body as { rows?: unknown } | null)?.rows)
      ? ((body as { rows: unknown[] }).rows as Record<string, unknown>[])
      : [];
    if (rows.length === 0)
      throw validation(
        tx('server.errors.questions.importEmpty', 'İçe aktarılacak satır bulunamadı.'),
      );

    const existingCodes = new Set(
      (await this.prisma.question.findMany({ select: { code: true } })).map((question) =>
        question.code.toLowerCase(),
      ),
    );

    const preview = rows.map((row, index) => {
      const code = readText(row, 'code');
      const title = readText(row, 'title');
      const type = readText(row, 'type');
      const message = !code
        ? tx('server.questions.import.codeEmpty', 'Soru kodu boş olamaz.')
        : existingCodes.has(code.toLowerCase())
          ? tx('server.questions.import.codeTaken', 'Bu kod zaten kullanılıyor.')
          : title.length < QUESTION_LIMITS.title.min
            ? tx(
                'server.questions.import.titleMin',
                `Başlık en az ${QUESTION_LIMITS.title.min} karakter olmalıdır.`,
                { min: QUESTION_LIMITS.title.min },
              )
            : !(QUESTION_TYPES as readonly string[]).includes(type)
              ? tx('server.questions.import.typeUnknown', 'Soru türü tanınmadı.')
              : tx('server.questions.import.ready', 'İçe aktarılmaya hazır.');

      return {
        line: index + 1,
        code,
        title,
        type,
        valid: message === tx('server.questions.import.ready', 'İçe aktarılmaya hazır.'),
        message,
      };
    });

    return {
      total: preview.length,
      valid: preview.filter((row) => row.valid).length,
      rows: preview,
    };
  }

  /* ── Yardımcılar ─────────────────────────────────────────────────────── */

  /** Silinmemiş ve kapsam içindeki soru; değilse 404 / 422 (mock ile aynı kodlar). */
  private async findAccessible(caller: Caller, id: string): Promise<Question> {
    const question = await this.store.findById(id);
    if (!question || question.deletedAt !== null) throw notFound('Soru');
    assertQuestionScope(caller, question);
    return question;
  }

  private async findDecidable(caller: Caller, id: string, message: string): Promise<Question> {
    const question = await this.findAccessible(caller, id);
    if (!canDecideReview(question.state, question.reviewStatus)) {
      throw businessRule(message, { state: question.state, reviewStatus: question.reviewStatus });
    }
    return question;
  }

  /**
   * Kısmi güncelleme. Okuma ile yazma arasında başkası soruyu değiştirdiyse
   * (sürüm uyuşmazsa) hiçbir şey yazılmaz ve 409 döner — örneğin iki ölçme
   * uzmanı aynı soruya aynı anda karar veremez.
   */
  private async patch(
    question: Question,
    caller: Caller,
    data: Record<string, unknown>,
    options: { bumpVersion?: boolean } = {},
  ): Promise<Question> {
    const bump = options.bumpVersion ?? true;
    const { count } = await this.prisma.question.updateMany({
      where: { id: question.id, version: question.version },
      data: {
        ...data,
        ...(bump ? { version: question.version + 1 } : {}),
        updatedAt: new Date(),
        updatedBy: caller.userId,
      },
    });
    if (count === 0) {
      throw conflict(
        tx(
          'server.errors.questions.conflict',
          'Bu soru siz işlem yaparken başka bir yerde değiştirildi. Sayfayı yenileyip tekrar deneyin.',
        ),
        { actualVersion: question.version },
      );
    }
    return (await this.store.findById(question.id))!;
  }

  /** Toplu işlemin tek satırı; başarısızlıkta gerekçeyi döner (fırlatmaz). */
  private async applyBulk(
    caller: Caller,
    question: Question,
    action: BulkAction,
    request: Request,
  ): Promise<string | null> {
    if (action === 'delete') {
      if (question.state === 'PUBLISHED')
        return tx(
          'server.errors.questions.deletePublished',
          'Yayındaki soru silinemez; önce arşivleyin.',
        );
      const deleted = await this.patch(
        question,
        caller,
        { deletedAt: new Date() },
        { bumpVersion: false },
      );
      await this.writeAudit(caller, request, 'question.deleted', deleted, 'Toplu silme.');
      return null;
    }

    if (!caller.can('question:publish'))
      return tx(
        'server.errors.questions.noPublishPermission',
        'Bu işlem için yayın yetkiniz bulunmuyor.',
      );

    const target: PublishState =
      action === 'publish' ? 'PUBLISHED' : action === 'archive' ? 'ARCHIVED' : 'DRAFT';

    if (question.state === target)
      return tx(
        'server.errors.questions.alreadyInState',
        `Soru zaten "${stateLabel(target)}" durumunda.`,
        { stateLabel: txEnum('enums.publishState', target, stateLabel(target)) },
      );
    if (target === 'PUBLISHED') {
      if (question.state === 'ARCHIVED')
        return tx(
          'server.errors.questions.archivedToPublished',
          'Arşivdeki soru doğrudan yayına alınamaz; önce taslağa alın.',
        );
      if (!canPublishQuestion(question.state, question.reviewStatus)) {
        return tx(
          'server.errors.questions.needsApproval',
          'Soru yayına alınmadan önce ölçme uzmanı tarafından onaylanmalıdır.',
        );
      }
      const issues = validateAnswerShape(question);
      if (issues.length > 0) return issues[0]!.message;
      if (question.outcomeIds.length === 0)
        return tx('server.errors.questions.noOutcome', 'Soru bir kazanıma bağlı değil.');
    }

    const now = new Date();
    const updated = await this.patch(question, caller, {
      state: target,
      // Toplu işlem soruyu daima incelemenin dışına çıkarır; alt durum sıfırlanır.
      reviewStatus: 'NONE',
      publishedVersion: target === 'PUBLISHED' ? question.versionNumber : question.publishedVersion,
      ...(target === 'PUBLISHED' ? { publishedAt: now } : {}),
      archivedAt: target === 'ARCHIVED' ? now : null,
    });

    if (target === 'PUBLISHED') {
      const captured = await this.prisma.questionVersion.count({
        where: { questionId: updated.id, versionNumber: updated.versionNumber },
      });
      if (captured === 0) {
        await this.writeSnapshot(updated, updated.versionNumber, 'Toplu yayınlama.', caller.userId);
      }
    }
    await this.writeAudit(caller, request, TRANSITION_ACTIONS[target], updated, null);
    return null;
  }

  /** Yayında olup snapshot'ı olmayan soruları tamamlar (tekil `/transition` sonrası). */
  private async snapshotNewlyPublished(): Promise<void> {
    const published = await this.store.all({ state: 'PUBLISHED' });
    if (published.length === 0) return;

    const captured = new Set(
      (
        await this.prisma.questionVersion.findMany({
          where: { questionId: { in: published.map((question) => question.id) } },
          select: { questionId: true, versionNumber: true },
        })
      ).map((version) => `${version.questionId}#${version.versionNumber}`),
    );

    for (const question of published) {
      if (captured.has(`${question.id}#${question.versionNumber}`)) continue;

      // Kullanıcının "yeni versiyon" adımında girdiği gerekçe burada kullanılır.
      await this.writeSnapshot(
        question,
        question.versionNumber,
        question.pendingChangeNote ?? 'Yayına alındı.',
        question.updatedBy,
      );
      await this.prisma.question.update({
        where: { id: question.id },
        data: { publishedVersion: question.versionNumber, pendingChangeNote: null },
      });
    }
  }

  private async writeSnapshot(
    question: Question,
    versionNumber: number,
    changeNote: string,
    publishedBy: string,
  ): Promise<void> {
    const { usageCount: _usage, favoritedBy: _favorites, ...snapshot } = question;
    const names = await this.userNames([publishedBy]);

    await this.prisma.questionVersion.create({
      data: {
        id: newId('qvr'),
        questionId: question.id,
        versionNumber,
        snapshot: { ...snapshot, versionNumber } as object,
        changeNote: changeNote || 'Değişiklik notu girilmedi.',
        publishedBy,
        publishedByName: names(publishedBy),
        publishedAt: new Date(),
      },
    });
  }

  private async writeComment(
    caller: Caller,
    question: Question,
    action: QuestionCommentAction,
    message: string,
  ): Promise<QuestionComment> {
    const names = await this.userNames([caller.userId]);
    const row = await this.prisma.questionComment.create({
      data: {
        id: newId('qcm'),
        questionId: question.id,
        action,
        message,
        authorId: caller.userId,
        authorName: names(caller.userId),
        authorRole: caller.role,
      },
    });
    return {
      ...row,
      action: row.action as QuestionCommentAction,
      createdAt: row.createdAt.toISOString(),
    };
  }

  private writeAudit(
    caller: Caller,
    request: Request,
    action: AuditAction,
    question: Question,
    reason: string | null,
  ): Promise<void> {
    return this.audit.write({
      actor: { userId: caller.userId, role: caller.role },
      action,
      target: { type: 'Question', id: question.id, label: `${question.code} · ${question.title}` },
      reason,
      request,
    });
  }

  private async versionsOf(questionId: string): Promise<QuestionVersion[]> {
    const rows = await this.prisma.questionVersion.findMany({
      where: { questionId },
      orderBy: [{ versionNumber: 'desc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      ...row,
      snapshot: row.snapshot as unknown as QuestionVersion['snapshot'],
      publishedAt: row.publishedAt.toISOString(),
    }));
  }

  /** Yorumlar ve eylem geçmişi — eskiden yeniye. */
  private async commentsOf(questionId: string): Promise<QuestionComment[]> {
    const rows = await this.prisma.questionComment.findMany({
      where: { questionId },
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
    });
    return rows.map((row) => ({
      ...row,
      action: row.action as QuestionCommentAction,
      createdAt: row.createdAt.toISOString(),
    }));
  }

  /** Madde analizi varsa gerçek değerler, yoksa `null` — uydurma sayı üretilmez. */
  private async statisticsOf(questionId: string): Promise<QuestionStatistics> {
    const analysis = await this.prisma.itemAnalysis.findFirst({
      where: { questionId },
      orderBy: { id: 'asc' },
    });
    if (!analysis) {
      return {
        correctRatePercent: null,
        averageSolveTimeSeconds: null,
        discrimination: null,
        sampleSize: 0,
        flags: [],
      };
    }

    return {
      correctRatePercent: Math.round(analysis.difficultyIndex * 100),
      averageSolveTimeSeconds: Math.round(analysis.averageTimeSeconds),
      discrimination: Math.round(analysis.discrimination * 100) / 100,
      sampleSize: analysis.sampleSize,
      flags: analysis.flags.map(
        (flag) => ITEM_FLAG_LABELS[flag as keyof typeof ITEM_FLAG_LABELS] ?? flag,
      ),
    };
  }

  /** Sorunun geçtiği sınavlar (yeni açılan önce). */
  private async usageOf(questionId: string): Promise<QuestionUsage> {
    const exams = await this.prisma.exam.findMany({
      where: { questions: { array_contains: [{ questionId }] } },
      orderBy: [{ opensAt: 'desc' }, { id: 'asc' }],
      include: { course: { select: { code: true } } },
    });

    return {
      usageCount: exams.length,
      exams: exams.map((exam) => ({
        examId: exam.id,
        examTitle: exam.title,
        courseCode: exam.course.code,
        opensAt: exam.opensAt.toISOString(),
        state: exam.state as QuestionUsage['exams'][number]['state'],
      })),
    };
  }

  /** Kullanıcı kimliği → ad; bulunamazsa "Bilinmiyor". */
  private async userNames(ids: readonly string[]): Promise<(id: string) => string> {
    const users = await this.prisma.user.findMany({
      where: { id: { in: [...new Set(ids)] } },
      select: { id: true, fullName: true },
    });
    const names = new Map(users.map((user) => [user.id, user.fullName]));
    return (id) => names.get(id) ?? 'Bilinmiyor';
  }

  /** Kopyaya çakışmayan kod (silinmiş sorular dâhil). */
  private async uniqueCode(baseCode: string): Promise<string> {
    const taken = new Set(
      (await this.prisma.question.findMany({ select: { code: true } })).map((question) =>
        question.code.toLocaleLowerCase('tr-TR'),
      ),
    );
    for (let suffix = 1; suffix < 100; suffix++) {
      const candidate = `${baseCode}-K${suffix}`.slice(0, QUESTION_LIMITS.code.max);
      if (!taken.has(candidate.toLocaleLowerCase('tr-TR'))) return candidate;
    }
    return `${baseCode}-${Date.now().toString(36)}`.slice(0, QUESTION_LIMITS.code.max);
  }

  private async validate(body: unknown, currentId: string | null): Promise<void> {
    const courseId = readText(body, 'courseId');
    const outcomeIds = readStringArray(body, 'outcomeIds');

    const [questions, course, outcomes] = await Promise.all([
      this.prisma.question.findMany({
        where: { deletedAt: null },
        select: { id: true, code: true },
      }),
      this.prisma.course.findUnique({ where: { id: courseId } }),
      this.prisma.learningOutcome.findMany({
        where: { id: { in: outcomeIds } },
        select: { id: true, courseId: true },
      }),
    ]);
    const outcomeCourse = new Map(outcomes.map((outcome) => [outcome.id, outcome.courseId]));

    const validator = new FieldValidator(body as Record<string, unknown> | null)
      .text('code', tx('server.fields.questionCode', 'Soru kodu'), QUESTION_LIMITS.code)
      .unique('code', tx('server.fields.questionCode', 'Soru kodu'), (value) =>
        questions.some((question) => question.id !== currentId && sameCode(question.code, value)),
      )
      .text('title', tx('server.fields.questionTitle', 'Soru başlığı'), QUESTION_LIMITS.title)
      .oneOf('type', tx('server.fields.questionType', 'Soru türü'), QUESTION_TYPES)
      .reference('courseId', tx('server.fields.course', 'Ders'), () => course !== null)
      .oneOf('difficulty', tx('server.fields.difficulty', 'Zorluk'), DIFFICULTIES)
      .oneOf('level', tx('server.fields.bloomLevel', 'Bloom seviyesi'), COGNITIVE_LEVELS)
      .integer('points', tx('server.fields.points', 'Puan'), QUESTION_LIMITS.points)
      .integer(
        'estimatedSolveTimeSeconds',
        tx('server.fields.estimatedSolveTime', 'Tahmini çözüm süresi'),
        QUESTION_LIMITS.estimatedSolveTimeSeconds,
      )
      .tags('tags', tx('server.fields.tag', 'Etiket'), {
        max: QUESTION_LIMITS.tagCount.max,
        itemMax: QUESTION_LIMITS.tag.max,
      })
      // Zengin metin uzunluğu DÜZ METİN üzerinden ölçülür; etiketler sayılmaz.
      .custom(
        'stem',
        tx(
          'server.errors.questions.stem',
          `Soru gövdesi zorunludur ve en fazla ${QUESTION_LIMITS.stem.max} karakter olabilir.`,
          { max: QUESTION_LIMITS.stem.max },
        ),
        isRichTextValid(readText(body, 'stem'), QUESTION_LIMITS.stem.max, true),
      )
      .custom(
        'explanation',
        tx(
          'server.errors.questions.explanationMax',
          `Açıklama en fazla ${QUESTION_LIMITS.explanation.max} karakter olabilir.`,
          { max: QUESTION_LIMITS.explanation.max },
        ),
        isRichTextValid(readText(body, 'explanation'), QUESTION_LIMITS.explanation.max, false),
      )
      .custom(
        'outcomeIds',
        tx(
          'server.errors.questions.outcomeCount',
          `Soru en az ${QUESTION_LIMITS.outcomeCount.min}, en fazla ${QUESTION_LIMITS.outcomeCount.max} kazanıma bağlanabilir.`,
          { min: QUESTION_LIMITS.outcomeCount.min, max: QUESTION_LIMITS.outcomeCount.max },
        ),
        outcomeIds.length >= QUESTION_LIMITS.outcomeCount.min &&
          outcomeIds.length <= QUESTION_LIMITS.outcomeCount.max,
      )
      .custom(
        'outcomeIds',
        tx(
          'server.errors.questions.outcomeCourse',
          'Seçilen kazanımlardan bazıları bu derse ait değil.',
        ),
        outcomeIds.every((id) => outcomeCourse.get(id) === courseId),
      )
      .custom(
        'attachments',
        `En fazla ${QUESTION_LIMITS.attachmentCount.max} ek eklenebilir.`,
        readAttachments(body).length <= QUESTION_LIMITS.attachmentCount.max,
      );

    // Cevap yapısı kuralları istemciyle AYNI saf fonksiyondan gelir.
    for (const issue of validateAnswerShape({
      type: readText(body, 'type') as Question['type'],
      options: readOptions(body),
      matchPairs: readMatchPairs(body),
      sequenceItems: readSequenceItems(body),
      expectedAnswer: readText(body, 'expectedAnswer') || null,
    })) {
      validator.custom(issue.field, issue.message, false);
    }

    validator.assert();
  }
}

/* ── Saf yardımcılar ─────────────────────────────────────────────────────── */

function isTrue(value: unknown): boolean {
  return value === true || value === 'true';
}

/** Mock ile aynı: soruya özgü uçlarda kapsam dışı 422 döner. */
function assertQuestionScope(caller: Caller, question: Question): void {
  if (!isWithinScope(caller, { courseId: question.courseId })) {
    throw businessRule(tx('server.errors.questions.outOfScope', 'Bu soru kapsamınız dışında.'));
  }
}

/** Gerekçe zorunlu eylemlerde (revizyon/red/yorum) — boşsa 400. */
function requiredMessage(body: unknown, label: string): string {
  new FieldValidator(body as Record<string, unknown> | null)
    .text('message', label, QUESTION_LIMITS.commentMessage)
    .assert();
  return readText(body, 'message');
}

function isRichTextValid(html: string, max: number, required: boolean): boolean {
  const length = richTextLength(html);
  if (required && length === 0) return false;
  return length <= max;
}

/** Gövdeden okunan, kullanıcının düzenleyebildiği alanlar (create/update ortak). */
function writableFields(body: unknown) {
  const raw = body as Record<string, unknown> | null;
  const type = readText(raw, 'type') as Question['type'];
  const meta = QUESTION_TYPE_META[type] ?? QUESTION_TYPE_META.single_choice;

  return {
    code: readText(raw, 'code').toLocaleUpperCase('tr-TR'),
    title: readText(raw, 'title'),
    stem: sanitizeRichText(readText(raw, 'stem')),
    type,
    courseId: readText(raw, 'courseId'),
    outcomeIds: readStringArray(raw, 'outcomeIds'),
    difficulty: readText(raw, 'difficulty') as Question['difficulty'],
    level: readText(raw, 'level') as Question['level'],
    points: readNumber(raw, 'points', meta.defaultPoints),
    estimatedSolveTimeSeconds: readNumber(raw, 'estimatedSolveTimeSeconds', 60),
    options: readOptions(raw),
    matchPairs: readMatchPairs(raw),
    sequenceItems: readSequenceItems(raw),
    expectedAnswer: readText(raw, 'expectedAnswer') || null,
    numericTolerance:
      raw?.['numericTolerance'] === null || raw?.['numericTolerance'] === undefined
        ? null
        : readNumber(raw, 'numericTolerance', 0),
    explanation: readText(raw, 'explanation'),
    attachments: readAttachments(raw),
    tags: readStringArray(raw, 'tags'),
    allowPartialCredit: raw?.['allowPartialCredit'] === true,
  };
}

function readRows(body: unknown, field: string): Record<string, unknown>[] {
  const value = (body as Record<string, unknown> | null)?.[field];
  if (!Array.isArray(value)) return [];
  return value.filter(
    (row): row is Record<string, unknown> => typeof row === 'object' && row !== null,
  );
}

function readOptions(body: unknown): QuestionOption[] {
  return readRows(body, 'options')
    .map((row, index) => ({
      id: readText(row, 'id') || `opt_${index}`,
      text: readText(row, 'text'),
      correct: row['correct'] === true,
      rationale: readText(row, 'rationale'),
    }))
    .filter((option) => option.text.length > 0);
}

function readMatchPairs(body: unknown): QuestionMatchPair[] {
  return readRows(body, 'matchPairs')
    .map((row, index) => ({
      id: readText(row, 'id') || `mtc_${index}`,
      left: readText(row, 'left'),
      right: readText(row, 'right'),
    }))
    .filter((pair) => pair.left.length > 0 || pair.right.length > 0);
}

function readSequenceItems(body: unknown): QuestionSequenceItem[] {
  return readRows(body, 'sequenceItems')
    .map((row, index) => ({
      id: readText(row, 'id') || `seq_${index}`,
      text: readText(row, 'text'),
      order: Number(row['order'] ?? index + 1),
    }))
    .filter((item) => item.text.length > 0);
}

function readAttachments(body: unknown): QuestionAttachment[] {
  return readRows(body, 'attachments')
    .map((row, index) => ({
      id: readText(row, 'id') || `att_${index}`,
      kind: (readText(row, 'kind') || 'image') as QuestionAttachment['kind'],
      url: readText(row, 'url'),
      name: readText(row, 'name'),
    }))
    .filter((attachment) => attachment.url.length > 0);
}

/** Dışa aktarma satırı — iç kimlikler yerine taşınabilir alanlar. */
function toExportRow(question: Question) {
  return {
    code: question.code,
    title: question.title,
    type: question.type,
    difficulty: question.difficulty,
    level: question.level,
    points: question.points,
    estimatedSolveTimeSeconds: question.estimatedSolveTimeSeconds,
    stem: question.stem,
    explanation: question.explanation,
    options: question.options.map((option) => ({
      text: option.text,
      correct: option.correct,
      rationale: option.rationale,
    })),
    matchPairs: question.matchPairs.map((pair) => ({ left: pair.left, right: pair.right })),
    sequenceItems: question.sequenceItems.map((item) => ({ text: item.text, order: item.order })),
    expectedAnswer: question.expectedAnswer,
    tags: question.tags,
    state: question.state,
    versionNumber: question.versionNumber,
  };
}
