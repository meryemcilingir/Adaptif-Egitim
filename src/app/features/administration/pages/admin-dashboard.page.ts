import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { AppButtonComponent } from '../../../shared/components/app-button/app-button.component';
import { AppCardComponent } from '../../../shared/components/app-card/app-card.component';
import { AppChartCardComponent } from '../../../shared/components/app-chart-card/app-chart-card.component';
import { AppErrorStateComponent } from '../../../shared/components/app-error-state/app-error-state.component';
import { AppIconComponent } from '../../../shared/components/app-icon/app-icon.component';
import { AppLoadingStateComponent } from '../../../shared/components/app-loading-state/app-loading-state.component';
import { AppIconName } from '../../../shared/icons/app-icons';
import { toTimeCategories, toTimeSeries } from '../../../shared/utils/chart-adapters';
import { SystemHealthCardComponent } from '../components/system-health-card.component';
import { AdminFacade } from '../data-access/admin.facade';
import { AppDatePipe } from '../../../shared/pipes/locale-format.pipes';
import { t } from '../../../core/i18n/active-lang';
import { AppLabelPipe } from '../../../shared/pipes/app-label.pipe';

/** Panodan doğrudan erişilen yönetim işlemleri (§1). */
interface QuickAction {
  readonly label: string;
  readonly description: string;
  readonly icon: AppIconName;
  readonly link: string;
}

const QUICK_ACTIONS: readonly QuickAction[] = [
  {
    label: 'admin.quick.createUser',
    description: 'admin.quick.createUserDescription',
    icon: 'user-round',
    link: '/admin/users/new',
  },
  {
    label: 'admin.quick.sendNotification',
    description: 'admin.quick.sendNotificationDescription',
    icon: 'bell',
    link: '/admin/notifications',
  },
  {
    label: 'admin.quick.term',
    description: 'admin.quick.termDescription',
    icon: 'calendar',
    link: '/admin/terms',
  },
  {
    label: 'nav.items.systemSettings',
    description: 'admin.quick.settingsDescription',
    icon: 'settings',
    link: '/admin/settings',
  },
  {
    label: 'nav.items.auditLog',
    description: 'admin.quick.auditDescription',
    icon: 'scroll-text',
    link: '/audit-log',
  },
];

/**
 * Yönetim panosu (Sprint 9 §1, §14).
 *
 * On gösterge, beş grafik ve hızlı işlemler tek ekranda toplanır. Göstergeler
 * TIKLANABİLİRDİR: bir sayıya bakan yönetici genellikle o sayının arkasındaki
 * listeyi görmek ister; tıklanamayan bir KPI kartı onu menüde yol aramaya iter.
 */
@Component({
  selector: 'app-admin-dashboard-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('admin')],
  imports: [
    AppLabelPipe,
    TranslocoPipe,
    AppDatePipe,
    AppButtonComponent,
    AppCardComponent,
    AppChartCardComponent,
    AppErrorStateComponent,
    AppIconComponent,
    AppLoadingStateComponent,
    SystemHealthCardComponent,
  ],
  templateUrl: './admin-dashboard.page.html',
  styleUrl: './admin-dashboard.page.scss',
})
export class AdminDashboardPage implements OnInit {
  protected readonly facade = inject(AdminFacade);
  private readonly router = inject(Router);

  readonly quickActions = QUICK_ACTIONS;

  readonly overview = this.facade.overview;
  readonly isLoading = this.facade.isOverviewLoading;
  readonly error = this.facade.overviewError;
  readonly hasError = computed(() => this.facade.overviewStatus() === 'error');

  /** Tüm grafikler AYNI zaman eksenini paylaşır; farklı pencereler yanıltıcı olurdu. */
  readonly categories = computed(() => toTimeCategories(this.overview()?.userGrowth ?? []));

  readonly userGrowthSeries = computed(() =>
    toTimeSeries(t('admin.dashboard.totalUsers'), this.overview()?.userGrowth ?? []),
  );
  readonly loginSeries = computed(() =>
    toTimeSeries(t('admin.dashboard.successfulLogins'), this.overview()?.loginActivity ?? []),
  );
  readonly examSeries = computed(() =>
    toTimeSeries(t('admin.dashboard.examsSubmitted'), this.overview()?.examActivity ?? []),
  );
  readonly courseSeries = computed(() =>
    toTimeSeries(t('admin.dashboard.contentViews'), this.overview()?.courseActivity ?? []),
  );
  readonly questionSeries = computed(() =>
    toTimeSeries(t('admin.dashboard.totalQuestions'), this.overview()?.questionGrowth ?? []),
  );

  ngOnInit(): void {
    this.facade.loadOverview();
  }

  open(link: string | null): void {
    if (link) void this.router.navigate([link]);
  }
}
