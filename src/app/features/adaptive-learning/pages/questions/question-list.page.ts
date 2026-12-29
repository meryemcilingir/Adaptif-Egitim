import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  TemplateRef,
  computed,
  inject,
  input,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import { forkJoin } from 'rxjs';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { createPageRequest } from '../../../../core/api/page-request';
import { PermissionService } from '../../../../core/auth/permission.service';
import { UiStore } from '../../../../core/state/ui.store';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { DialogService } from '../../../../shared/components/app-dialog/dialog.service';
import {
  AppDropdownComponent,
  DropdownItem,
} from '../../../../shared/components/app-dropdown/app-dropdown.component';
import { AppFilterBarComponent } from '../../../../shared/components/app-filter-bar/app-filter-bar.component';
import { FilterDefinition } from '../../../../shared/components/app-filter-bar/filter-definition';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { SelectOption } from '../../../../shared/components/app-select/app-select.component';
import { AppTableComponent } from '../../../../shared/components/app-table/app-table.component';
import { ColumnDef } from '../../../../shared/components/app-table/column-def';
import { toPlainText } from '../../../../shared/utils/rich-text.util';
import {
  COGNITIVE_LEVELS,
  DIFFICULTIES,
  PUBLISH_STATES,
  PublishState,
} from '../../models/common.model';
import { LearningOutcome } from '../../models/learning-outcome.model';
import {
  QUESTION_LIMITS,
  QUESTION_REVIEW_STATUSES,
  QUESTION_TYPES,
  Question,
  QuestionBulkAction,
} from '../../models/question.model';
import { availableActions } from '../../domain/publish-workflow';
import {
  canCreateNewVersion,
  canDecideReview,
  canResubmitForReview,
  canSubmitForReview,
} from '../../domain/question.rules';
import { QuestionBadgesComponent } from '../../components/question/question-badges.component';
import { QuestionPreviewDialogComponent } from '../../components/question/question-preview-dialog.component';
import { CourseRepository, OutcomeRepository } from '../../data-access/catalog.repository';
import { QuestionFacade } from '../../data-access/question.facade';
import {
  COGNITIVE_LEVEL_LABELS,
  DIFFICULTY_LABELS,
  PUBLISH_STATE_LABELS,
  QUESTION_REVIEW_STATUS_LABELS,
  QUESTION_TYPE_LABELS,
} from '../../../../shared/i18n/enum-labels';
import { activeLocale, t } from '../../../../core/i18n/active-lang';

/**
 * Kolon görünürlüğü menüsündeki anahtarlanabilir kolonlar.
 *
 * `hideBelow`, kolon tanımındakiyle AYNI eşiktir: tablo dar ekranda o kolonu
 * zaten gizler. Menüde bunu söylemezsek kullanıcı kolonu açar, ekranda hiçbir
 * şey değişmez ve menü bozuk sanılır.
 */
const TOGGLEABLE_COLUMNS = [
  { key: 'badges', label: 'questions.list.columns.badges', hideBelow: null },
  { key: 'outcome', label: 'questions.list.columns.outcome', hideBelow: 'laptop' },
  { key: 'points', label: 'questions.fields.points', hideBelow: 'tablet' },
  { key: 'estimatedSolveTimeSeconds', label: 'questions.list.columns.time', hideBelow: 'tablet' },
  { key: 'usageCount', label: 'questions.detail.usage', hideBelow: 'laptop' },
  { key: 'updatedAt', label: 'questions.list.columns.updated', hideBelow: 'laptop' },
] as const;

/**
 * Soru bankası listesi.
 *
 * Binlerce kayıt varsayımıyla kurulmuştur: filtreleme, arama, sıralama ve
 * sayfalama **sunucuda** yapılır; istemci yalnızca görünen sayfayı tutar.
 * Kolon görünürlüğü kullanıcı tercihidir ve sorguyu etkilemez.
 */
@Component({
  selector: 'app-question-list-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('questions')],
  imports: [
    TranslocoPipe,
    AppButtonComponent,
    AppDropdownComponent,
    AppFilterBarComponent,
    AppIconComponent,
    AppTableComponent,
    QuestionBadgesComponent,
    QuestionPreviewDialogComponent,
  ],
  templateUrl: './question-list.page.html',
  styleUrl: './question-list.page.scss',
})
export class QuestionListPage implements OnInit {
  protected readonly facade = inject(QuestionFacade);
  private readonly courses = inject(CourseRepository);
  private readonly outcomes = inject(OutcomeRepository);
  private readonly dialogs = inject(DialogService);
  private readonly permissions = inject(PermissionService);
  private readonly ui = inject(UiStore);
  private readonly router = inject(Router);

  /** Route'tan gelen ders filtresi. */
  readonly courseId = input<string | null>(null);
  /** Panodaki durum sayaçlarından gelen filtre (ör. ?state=DRAFT). */
  readonly state = input<string | null>(null);
  /** Panodaki "Favorilerim" sayacından gelen filtre (ör. ?favoriteOnly=true). */
  readonly favoriteOnly = input<string | null>(null);

  private readonly selectCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('selectCell');
  private readonly titleCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('titleCell');
  private readonly badgesCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('badgesCell');
  private readonly outcomeCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('outcomeCell');
  private readonly favoriteCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('favoriteCell');
  private readonly actionsCell =
    viewChild.required<TemplateRef<{ $implicit: Question }>>('actionsCell');

  private readonly courseOptionsState = signal<readonly SelectOption[]>([]);
  private readonly outcomeListState = signal<readonly LearningOutcome[]>([]);
  private readonly previewState = signal<Question | null>(null);
  private readonly hiddenColumnsState = signal<ReadonlySet<string>>(new Set());
  private readonly activeCourseId = signal<string | null>(null);

  readonly courseOptions = this.courseOptionsState.asReadonly();
  readonly preview = this.previewState.asReadonly();
  readonly canWrite = computed(() => this.permissions.can('question:write'));
  /** İnceleme kararı verebilen (onay/revizyon/red/yayın) tek rol Ölçme Uzmanı'dır. */
  readonly canReview = computed(() => this.permissions.can('question:publish'));

  /*
   * Aynı ekran iki rol için farklı iş görür: Ölçme Uzmanı için "Soru bankası"
   * (tüm derslerin incelemesi), Eğitmen için "Sorularım" (yalnızca kendi
   * derslerinin soruları — veri kapsamı zaten `course`). Ayrı bir sayfa/route
   * açmak yerine BAŞLIK role göre değişir; liste/filtre/tablo altyapısı ortaktır.
   */
  readonly pageTitle = computed(() =>
    this.canReview() ? t('nav.items.questionBank') : t('nav.items.myQuestions'),
  );
  readonly pageDescription = computed(() =>
    this.canReview() ? t('questions.list.subtitleReviewer') : t('questions.list.subtitleAuthor'),
  );

  /*
   * Soru bankası DERS DERS açılır (kartlı seçim), tıklanan dersin sorularını
   * mevcut tablo görünümünde gösterir.
   *
   * Bir durum/favori filtresiyle (panodaki sayaçlardan) veya doğrudan bir
   * derse gelindiyse kart ızgarası atlanıp doğrudan filtrelenmiş listeye
   * gidilir — kullanıcı "Yayında" sayacına tıkladığında önce ders seçmesi
   * istenmemeli.
   */
  readonly showCourseGrid = computed(
    () => this.activeCourseId() === null && !this.facade.isFiltered(),
  );

  readonly selectedCourseLabel = computed(
    () =>
      this.courseOptionsState().find((option) => option.value === this.activeCourseId())?.label ??
      null,
  );

  readonly toggleableColumns = TOGGLEABLE_COLUMNS;

  private readonly outcomeById = computed(
    () => new Map(this.outcomeListState().map((outcome) => [outcome.id, outcome] as const)),
  );

  readonly tagPool = computed(() =>
    [...new Set(this.facade.items().flatMap((question) => question.tags))].sort((a, b) =>
      a.localeCompare(b, 'tr-TR'),
    ),
  );

  /* ── Kolonlar ────────────────────────────────────────────────────────── */

  readonly columnMenu = computed<readonly DropdownItem[]>(() => {
    const breakpoint = this.ui.breakpoint();

    return TOGGLEABLE_COLUMNS.map((column) => {
      const visible = !this.hiddenColumnsState().has(column.key);
      const suppressed =
        column.hideBelow === 'laptop'
          ? breakpoint !== 'laptop' && breakpoint !== 'desktop'
          : column.hideBelow === 'tablet' && breakpoint === 'mobile';

      return {
        id: `col:${column.key}`,
        label: column.label,
        checked: visible,
        hint: visible && suppressed ? t('questions.list.hiddenOnNarrow') : undefined,
      };
    });
  });

  readonly columns = computed<readonly ColumnDef<Question>[]>(() => {
    const hidden = this.hiddenColumnsState();
    const all: (ColumnDef<Question> & { toggleKey?: string })[] = [];

    if (this.canWrite()) {
      all.push({ key: 'select', header: '', width: '44px', cell: this.selectCell() });
    }

    all.push(
      { key: 'favorite', header: '', width: '44px', cell: this.favoriteCell() },
      {
        key: 'title',
        header: t('questions.detail.question'),
        sortable: true,
        cell: this.titleCell(),
      },
      {
        key: 'badges',
        header: t('common.tags'),
        width: '260px',
        cell: this.badgesCell(),
        toggleKey: 'badges',
      },
      {
        key: 'outcome',
        header: t('questions.list.columns.outcome'),
        width: '150px',
        hideBelow: 'laptop',
        cell: this.outcomeCell(),
        toggleKey: 'outcome',
      },
      {
        key: 'points',
        header: t('questions.fields.points'),
        sortable: true,
        align: 'end',
        numeric: true,
        width: '80px',
        hideBelow: 'tablet',
        value: (row) => row.points,
        toggleKey: 'points',
      },
      {
        key: 'estimatedSolveTimeSeconds',
        header: t('questions.list.columns.time'),
        sortable: true,
        align: 'end',
        numeric: true,
        width: '90px',
        hideBelow: 'tablet',
        value: (row) => t('common.minutes', { n: Math.round(row.estimatedSolveTimeSeconds / 60) }),
        toggleKey: 'estimatedSolveTimeSeconds',
      },
      {
        key: 'usageCount',
        header: t('questions.detail.usage'),
        sortable: true,
        align: 'end',
        numeric: true,
        width: '100px',
        hideBelow: 'laptop',
        value: (row) => row.usageCount,
        toggleKey: 'usageCount',
      },
      {
        key: 'updatedAt',
        header: t('questions.list.columns.updated'),
        sortable: true,
        width: '130px',
        hideBelow: 'laptop',
        value: (row) => new Date(row.updatedAt).toLocaleDateString(activeLocale()),
        toggleKey: 'updatedAt',
      },
      { key: 'actions', header: '', align: 'end', width: '60px', cell: this.actionsCell() },
    );

    return all.filter((column) => !column.toggleKey || !hidden.has(column.toggleKey));
  });

  readonly filters = computed<readonly FilterDefinition[]>(() => [
    {
      key: 'state',
      label: t('common.status'),
      kind: 'multi',
      options: PUBLISH_STATES.map((state) => ({
        value: state,
        label: PUBLISH_STATE_LABELS[state],
      })),
    },
    {
      key: 'reviewStatus',
      label: t('questions.list.filters.reviewStatus'),
      kind: 'multi',
      options: QUESTION_REVIEW_STATUSES.filter((status) => status !== 'NONE').map((status) => ({
        value: status,
        label: QUESTION_REVIEW_STATUS_LABELS[status],
      })),
    },
    {
      key: 'type',
      label: t('questions.fields.type'),
      kind: 'multi',
      options: QUESTION_TYPES.map((value) => ({ value, label: QUESTION_TYPE_LABELS[value] })),
    },
    {
      key: 'difficulty',
      label: t('common.difficulty'),
      kind: 'multi',
      options: DIFFICULTIES.map((value) => ({ value, label: DIFFICULTY_LABELS[value] })),
    },
    {
      key: 'level',
      label: t('questions.fields.bloom'),
      kind: 'multi',
      options: COGNITIVE_LEVELS.map((value) => ({ value, label: COGNITIVE_LEVEL_LABELS[value] })),
    },
    {
      key: 'courseId',
      label: t('questions.fields.course'),
      kind: 'single',
      options: this.courseOptionsState().map((option) => ({
        value: option.value,
        label: option.label,
      })),
    },
    {
      key: 'outcomeId',
      label: t('questions.list.columns.outcome'),
      kind: 'single',
      options: this.outcomeListState().map((outcome) => ({
        value: outcome.id,
        label: `${outcome.code} · ${outcome.title}`,
      })),
    },
    {
      key: 'tags',
      label: t('common.tag'),
      kind: 'multi',
      options: this.tagPool().map((tag) => ({ value: tag, label: tag })),
    },
    {
      key: 'favoriteOnly',
      label: t('questions.list.filters.favorites'),
      kind: 'boolean',
    },
    {
      key: 'flaggedOnly',
      label: t('questions.list.filters.flagged'),
      kind: 'boolean',
    },
  ]);

  ngOnInit(): void {
    this.loadReferences();

    const courseId = this.courseId();
    const state = this.state();

    if (courseId) {
      this.selectCourse(courseId);
    } else if (state) {
      this.facade.setFilter('state', [state]);
    } else if (this.favoriteOnly()) {
      this.facade.setFilter('favoriteOnly', 'true');
    }
  }

  /* ── Ders seçimi (kartlı görünüm) ──────────────────────────────────────── */

  selectCourse(courseId: string): void {
    this.activeCourseId.set(courseId);
    this.facade.setFilter('courseId', courseId);
  }

  backToCourses(): void {
    this.activeCourseId.set(null);
    this.facade.clearFilters();
  }

  /* ── Görünüm yardımcıları ────────────────────────────────────────────── */

  plainStem(html: string): string {
    return toPlainText(html).slice(0, 120);
  }

  outcomeCode(question: Question): string {
    const first = question.outcomeIds[0];
    return first ? (this.outcomeById().get(first)?.code ?? '—') : '—';
  }

  isFavorite(question: Question): boolean {
    return this.facade.isFavoriteFor(question);
  }

  onColumnToggle(item: DropdownItem): void {
    const key = item.id.replace('col:', '');
    this.hiddenColumnsState.update((current) => {
      const next = new Set(current);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  }

  /* ── Satır işlemleri ─────────────────────────────────────────────────── */

  rowActions(question: Question): readonly DropdownItem[] {
    const items: DropdownItem[] = [
      { id: 'preview', label: t('questions.editor.preview'), icon: 'eye' },
      { id: 'detail', label: t('common.openDetails'), icon: 'external-link' },
    ];

    if (this.canWrite()) {
      items.push(
        {
          id: 'edit',
          label: t('common.edit'),
          icon: 'square-pen',
          disabled: question.state === 'PUBLISHED' || question.state === 'ARCHIVED',
        },
        { id: 'duplicate', label: t('questions.actions.duplicate'), icon: 'copy' },
      );

      if (canCreateNewVersion(question.state)) {
        items.push({
          id: 'version',
          label: t('questions.dialogs.newVersion.title'),
          icon: 'history',
        });
      }

      /*
       * "İncelemeye gönder"/"Yeniden gönder" yazarın (eğitmen dâhil) işidir —
       * bilerek `question:publish` isteyen genel geçiş uç noktasına DEĞİL,
       * `question:write` isteyen özel uç noktalara bağlıdır (bkz. handler).
       */
      if (canSubmitForReview(question.state)) {
        items.push({
          id: 'submit-review',
          label: t('questions.actions.submit'),
          icon: 'arrow-right',
          separatorBefore: true,
        });
      }
      if (canResubmitForReview(question.state, question.reviewStatus)) {
        items.push({
          id: 'resubmit-review',
          label: t('questions.actions.resubmit'),
          icon: 'arrow-right',
          separatorBefore: true,
        });
      }

      items.push({
        id: 'delete',
        label: t('common.delete'),
        icon: 'trash-2',
        tone: 'danger',
        separatorBefore: true,
        disabled: question.state === 'PUBLISHED',
      });
    }

    /*
     * Onay/revizyon/red/yayın/arşiv gibi karar niteliğindeki eylemler yalnızca
     * `question:publish` sahibi Ölçme Uzmanı'na gösterilir — eğitmen bu
     * butonları hiç GÖRMEZ (yalnızca gizlenmiş olmakla kalmaz, aynı zamanda
     * sunucu da bu izni ister).
     */
    if (this.canReview()) {
      if (canDecideReview(question.state, question.reviewStatus)) {
        items.push(
          {
            id: 'approve',
            label: t('questions.actions.approve'),
            icon: 'circle-check-big',
            separatorBefore: true,
          },
          {
            id: 'request-revision',
            label: t('questions.actions.requestRevision'),
            icon: 'circle-alert',
          },
          { id: 'reject', label: t('questions.actions.reject'), icon: 'x', tone: 'danger' },
        );
      }

      for (const action of availableActions(question.state)) {
        items.push({ id: `state:${action.target}`, label: action.label, icon: action.icon });
      }
    }

    return items;
  }

  onRowAction(question: Question, item: DropdownItem): void {
    switch (item.id) {
      case 'preview':
        return this.previewState.set(question);
      case 'detail':
        return this.openDetail(question);
      case 'edit':
        return this.openEditor(question);
      case 'duplicate':
        return void this.facade.duplicate(question).subscribe({ error: () => undefined });
      case 'version':
        return void this.askNewVersion(question);
      case 'delete':
        return void this.confirmDelete(question);
      case 'submit-review':
        return void this.askReviewAction('submit', question);
      case 'resubmit-review':
        return void this.askReviewAction('resubmit', question);
      case 'approve':
        return void this.askReviewAction('approve', question);
      case 'request-revision':
        return void this.askReviewAction('request-revision', question);
      case 'reject':
        return void this.askReviewAction('reject', question);
      default:
        if (item.id.startsWith('state:')) {
          void this.runTransition(question, item.id.slice('state:'.length) as PublishState);
        }
    }
  }

  /** İnceleme akışı eylemleri — yalnızca revizyon/red için gerekçe zorunludur. */
  private async askReviewAction(
    kind: 'submit' | 'resubmit' | 'approve' | 'request-revision' | 'reject',
    question: Question,
  ): Promise<void> {
    const config: Readonly<
      Record<
        typeof kind,
        { title: string; message: string; confirmLabel: string; requireReason: boolean }
      >
    > = {
      submit: {
        title: t('questions.actions.submit'),
        message: t('questions.dialogs.submit.message', { title: question.title }),
        confirmLabel: t('questions.actions.submit'),
        requireReason: false,
      },
      resubmit: {
        title: t('questions.actions.resubmit'),
        message: t('questions.dialogs.resubmit.message', { title: question.title }),
        confirmLabel: t('questions.dialogs.resubmit.confirm'),
        requireReason: false,
      },
      approve: {
        title: t('questions.dialogs.approve.title'),
        message: t('questions.dialogs.approve.message', { title: question.title }),
        confirmLabel: t('questions.actions.approve'),
        requireReason: false,
      },
      'request-revision': {
        title: t('questions.actions.requestRevision'),
        message: t('questions.dialogs.revision.message', { title: question.title }),
        confirmLabel: t('questions.actions.requestRevision'),
        requireReason: true,
      },
      reject: {
        title: t('questions.dialogs.reject.title'),
        message: t('questions.dialogs.reject.message', { title: question.title }),
        confirmLabel: t('questions.actions.reject'),
        requireReason: true,
      },
    };

    const { title, message, confirmLabel, requireReason } = config[kind];

    const result = await this.dialogs.ask({
      title,
      message,
      confirmLabel,
      tone: kind === 'reject' ? 'danger' : kind === 'request-revision' ? 'warning' : 'primary',
      requireReason,
      reasonLabel: requireReason ? t('common.reason') : 'Not (opsiyonel)',
      reasonHint: requireReason
        ? t('questions.dialogs.reasonHint', { min: QUESTION_LIMITS.commentMessage.min })
        : undefined,
      minReasonLength: requireReason ? QUESTION_LIMITS.commentMessage.min : undefined,
      maxReasonLength: QUESTION_LIMITS.commentMessage.max,
    });

    if (!result.confirmed) return;

    const message$ = result.reason;
    const request$ =
      kind === 'submit'
        ? this.facade.submitForReview(question, message$)
        : kind === 'resubmit'
          ? this.facade.resubmitForReview(question, message$)
          : kind === 'approve'
            ? this.facade.approve(question, message$)
            : kind === 'request-revision'
              ? this.facade.requestRevision(question, message$)
              : this.facade.reject(question, message$);

    request$.subscribe({ error: () => undefined });
  }

  openDetail(question: Question): void {
    void this.router.navigate(['/questions', question.id]);
  }

  openEditor(question: Question | null): void {
    void this.router.navigate(question ? ['/questions', question.id, 'edit'] : ['/questions/new']);
  }

  closePreview(): void {
    this.previewState.set(null);
  }

  toggleFavorite(question: Question): void {
    this.facade
      .toggleFavorite(question, !this.isFavorite(question))
      .subscribe({ error: () => undefined });
  }

  /* ── Toplu işlemler ──────────────────────────────────────────────────── */

  readonly bulkActions: readonly DropdownItem[] = [
    { id: 'publish', label: 'enums.questionBulkAction.publish', icon: 'circle-check-big' },
    { id: 'archive', label: 'enums.questionBulkAction.archive', icon: 'archive' },
    { id: 'restore', label: 'enums.questionBulkAction.restore', icon: 'rotate-ccw' },
    { id: 'export', label: 'export.label', icon: 'download', separatorBefore: true },
    {
      id: 'delete',
      label: 'common.delete',
      icon: 'trash-2',
      tone: 'danger',
      separatorBefore: true,
    },
  ];

  async onBulkAction(item: DropdownItem): Promise<void> {
    if (item.id === 'export') return this.facade.exportSelected();

    const action = item.id as QuestionBulkAction;
    const count = this.facade.selectedCount();

    const confirmed = await this.dialogs.confirm({
      title: t('questions.dialogs.bulkTitle', { label: t(item.label), count }),
      message:
        action === 'delete'
          ? t('questions.dialogs.bulkDelete', { count: count })
          : t('questions.dialogs.bulkAction', { count: count, label: t(item.label) }),
      confirmLabel: t(item.label),
      tone: action === 'delete' ? 'danger' : 'primary',
    });

    if (confirmed) this.facade.runBulk(action).subscribe({ error: () => undefined });
  }

  /* ── İçe aktarma (mock) ──────────────────────────────────────────────── */

  async openImport(): Promise<void> {
    await this.dialogs.confirm({
      title: t('questions.dialogs.import.title'),
      message: t('questions.dialogs.import.message'),
      confirmLabel: t('questions.dialogs.import.confirm'),
      tone: 'primary',
    });
  }

  private async askNewVersion(question: Question): Promise<void> {
    const result = await this.dialogs.ask({
      title: t('questions.dialogs.newVersion.title'),
      message: t('questions.dialogs.newVersion.messagePublished', { title: question.title }),
      confirmLabel: t('questions.dialogs.newVersion.confirm'),
      tone: 'primary',
      requireReason: true,
      reasonLabel: t('questions.dialogs.newVersion.reason'),
      reasonHint: t('questions.dialogs.newVersion.hint', { max: QUESTION_LIMITS.changeNote.max }),
      maxReasonLength: QUESTION_LIMITS.changeNote.max,
    });

    if (result.confirmed) {
      this.facade.createVersion(question, result.reason).subscribe({
        next: (updated) => this.openEditor(updated),
        error: () => undefined,
      });
    }
  }

  private async confirmDelete(question: Question): Promise<void> {
    const confirmed = await this.dialogs.confirm({
      title: t('questions.dialogs.delete.title'),
      message: t('questions.dialogs.delete.message', {
        code: question.code,
        title: question.title,
      }),
      confirmLabel: t('common.delete'),
      tone: 'danger',
    });

    if (confirmed) this.facade.softDelete(question).subscribe({ error: () => undefined });
  }

  private async runTransition(question: Question, state: PublishState): Promise<void> {
    const action = availableActions(question.state).find((item) => item.target === state);
    if (!action) return;

    if (!action.requiresConfirmation) {
      this.facade.transition(question, state).subscribe({ error: () => undefined });
      return;
    }

    const result = await this.dialogs.ask({
      title: action.label,
      message: `"${question.title}" — ${action.description}`,
      confirmLabel: action.label,
      tone: action.tone === 'warning' ? 'warning' : 'primary',
      requireReason: true,
      reasonLabel: t('common.reason'),
      reasonHint: t('questions.reasonHint'),
    });

    if (result.confirmed) {
      this.facade.transition(question, state, result.reason).subscribe({ error: () => undefined });
    }
  }

  private loadReferences(): void {
    forkJoin({
      courses: this.courses.list(createPageRequest({ size: 200 })),
      outcomes: this.outcomes.list(createPageRequest({ size: 500 })),
    }).subscribe({
      next: ({ courses, outcomes }) => {
        this.courseOptionsState.set(
          courses.items.map((course) => ({
            value: course.id,
            label: `${course.code} · ${course.name}`,
          })),
        );
        this.outcomeListState.set(outcomes.items);
      },
    });
  }
}
