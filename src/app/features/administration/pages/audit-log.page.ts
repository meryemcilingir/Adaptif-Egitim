import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  TemplateRef,
  computed,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { FilterValue } from '../../../core/api/page-request';
import { AUDIT_MODULES, AuditAction } from '../../../core/observability/audit.model';
import { AppButtonComponent } from '../../../shared/components/app-button/app-button.component';
import { AppCardComponent } from '../../../shared/components/app-card/app-card.component';
import { AppFilterBarComponent } from '../../../shared/components/app-filter-bar/app-filter-bar.component';
import { FilterDefinition } from '../../../shared/components/app-filter-bar/filter-definition';
import {
  ExportMenuComponent,
  ExportTable,
} from '../../../shared/components/app-export-menu/app-export-menu.component';
import { AppIconComponent } from '../../../shared/components/app-icon/app-icon.component';
import { AppStatusBadgeComponent } from '../../../shared/components/app-status-badge/app-status-badge.component';
import { AppTableComponent } from '../../../shared/components/app-table/app-table.component';
import { ColumnDef } from '../../../shared/components/app-table/column-def';
import { AppTabsComponent, TabItem } from '../../../shared/components/app-tabs/app-tabs.component';
import { ActivityTimelineComponent } from '../components/activity-timeline.component';
import { AuditRow } from '../models/admin.model';
import { AuditFacade } from '../data-access/audit.facade';
import { AUDIT_ACTION_LABELS, AUDIT_MODULE_LABELS } from '../../../shared/i18n/enum-labels';
import { activeLocale } from '../../../core/i18n/active-lang';
import { t } from '../../../core/i18n/active-lang';
import { auditFieldText, auditValueText } from '../../../core/observability/record-text';

const VIEWS: readonly TabItem[] = [
  { id: 'table', label: 'admin.audit.tabs.list', icon: 'layout-list' },
  { id: 'timeline', label: 'admin.audit.tabs.timeline', icon: 'history' },
];

/**
 * Denetim kaydı (Sprint 9 §10, §11).
 *
 * İki görünüm aynı veriyi farklı sorular için sunar: liste "belirli bir
 * işlemi bul", çizelge "ne sırayla oldu". İki ayrı ekran yapmak, filtreleri de
 * ikiye bölerdi.
 *
 * Kayıtlar YALNIZCA okunur; denetim izinin düzenlenebilir olması onu denetim
 * olmaktan çıkarır. Ekranda hiçbir düzenleme veya silme işlemi yoktur.
 */
@Component({
  selector: 'app-audit-log-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('admin')],
  imports: [
    TranslocoPipe,
    ActivityTimelineComponent,
    AppButtonComponent,
    AppCardComponent,
    AppFilterBarComponent,
    AppIconComponent,
    AppStatusBadgeComponent,
    AppTableComponent,
    AppTabsComponent,
    ExportMenuComponent,
  ],
  templateUrl: './audit-log.page.html',
  styleUrl: './audit-log.page.scss',
})
export class AuditLogPage implements OnInit {
  protected readonly facade = inject(AuditFacade);

  private readonly actionCell =
    viewChild.required<TemplateRef<{ $implicit: AuditRow }>>('actionCell');
  private readonly actorCell =
    viewChild.required<TemplateRef<{ $implicit: AuditRow }>>('actorCell');
  private readonly resultCell =
    viewChild.required<TemplateRef<{ $implicit: AuditRow }>>('resultCell');

  private readonly viewState = signal('table');
  private readonly expandedState = signal<string | null>(null);

  readonly views = VIEWS;
  readonly view = this.viewState.asReadonly();
  readonly expandedId = this.expandedState.asReadonly();

  readonly rows = this.facade.rows;
  readonly total = this.facade.total;
  readonly status = this.facade.status;
  readonly error = this.facade.error;
  readonly query = this.facade.query;
  readonly isFiltered = this.facade.isFiltered;

  readonly timeline = this.facade.timeline;
  readonly timelineStatus = this.facade.timelineStatus;

  readonly columns = computed<readonly ColumnDef<AuditRow>[]>(() => [
    {
      key: 'createdAt',
      header: t('admin.audit.columns.time'),
      sortable: true,
      width: '150px',
      value: (row) => formatDateTime(row.createdAt),
    },
    {
      key: 'action',
      header: t('admin.audit.columns.action'),
      sortable: true,
      cell: this.actionCell(),
    },
    {
      key: 'actorName',
      header: t('admin.audit.columns.user'),
      sortable: true,
      width: '190px',
      cell: this.actorCell(),
    },
    {
      key: 'targetLabel',
      header: t('admin.audit.columns.target'),
      width: '220px',
      hideBelow: 'laptop',
      value: (row) => row.targetLabel,
    },
    {
      key: 'ipAddress',
      header: t('admin.audit.columns.ip'),
      width: '120px',
      hideBelow: 'laptop',
      value: (row) => row.ipAddress,
    },
    {
      key: 'success',
      header: t('admin.audit.columns.result'),
      width: '110px',
      cell: this.resultCell(),
    },
  ]);

  readonly filters: readonly FilterDefinition[] = [
    {
      key: 'module',
      label: 'admin.audit.columns.module',
      kind: 'multi',
      options: AUDIT_MODULES.map((module) => ({
        value: module,
        label: AUDIT_MODULE_LABELS[module] ?? module,
      })),
    },
    {
      key: 'result',
      label: 'admin.audit.columns.result',
      kind: 'multi',
      options: [
        { value: 'success', label: 'admin.audit.success' },
        { value: 'failure', label: 'admin.audit.failure' },
      ],
    },
  ];

  readonly exportTable = computed<ExportTable | null>(() => {
    const rows = this.rows();
    if (rows.length === 0) return null;

    return {
      fileName: 'denetim-kaydi',
      columns: [
        t('admin.audit.columns.time'),
        t('admin.audit.columns.action'),
        t('admin.audit.columns.module'),
        t('admin.audit.columns.user'),
        t('admin.roles.exportRole'),
        t('admin.audit.columns.target'),
        t('admin.audit.columns.ip'),
        t('admin.audit.columns.result'),
        t('common.reason'),
      ],
      rows: rows.map((row) => [
        formatDateTime(row.createdAt),
        row.actionLabel,
        row.module,
        row.actorName,
        row.actorRole,
        row.targetLabel,
        row.ipAddress,
        row.success ? t('admin.audit.success') : t('admin.audit.failure'),
        row.reason ?? '',
      ]),
    };
  });

  ngOnInit(): void {
    this.facade.load();
  }

  onView(id: string): void {
    this.viewState.set(id);

    // Çizelge ilk açıldığında yüklenir; her sekme geçişinde yeniden çekilmez.
    if (id === 'timeline' && this.timeline().length === 0) this.facade.loadTimeline();
  }

  /** Satır genişletilince eski ↔ yeni değer farkı görünür. */
  toggleRow(row: AuditRow): void {
    this.expandedState.update((current) => (current === row.id ? null : row.id));
  }

  /**
   * Alan adı ve sistemin yazdığı değerler (durum, izin sayısı) kayıtta Türkçe
   * durur; alanın ve kaydın TÜRÜNDEN etkin dilde gösterilir.
   */
  changesOf(id: string) {
    const event = this.facade.eventById(id);
    if (!event) return [];
    return event.changes.map((change) => ({
      field: change.field,
      label: auditFieldText(event.targetType, change.field, change.label),
      oldValue: auditValueText(change.field, change.oldValue),
      newValue: auditValueText(change.field, change.newValue),
    }));
  }

  actionLabel(action: string): string {
    return AUDIT_ACTION_LABELS[action as AuditAction] ?? action;
  }

  onSearch(term: string): void {
    this.facade.search(term);
  }

  onFilter(key: string, value: FilterValue): void {
    this.facade.setFilter(key, value);
  }

  onClearFilters(): void {
    this.facade.clearFilters();
  }

  onSort(field: string): void {
    this.facade.sort(field);
  }

  onPage(page: number): void {
    this.facade.goToPage(page);
  }

  onSize(size: number): void {
    this.facade.setPageSize(size);
  }

  refreshTimeline(): void {
    this.facade.loadTimeline();
  }
}

function formatDateTime(value: string): string {
  return new Date(value).toLocaleString(activeLocale(), {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}
