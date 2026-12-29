import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { Role } from '../../../core/auth/permission.model';
import { AuditAction } from '../../../core/observability/audit.model';
import { AppButtonComponent } from '../../../shared/components/app-button/app-button.component';
import { AppCardComponent } from '../../../shared/components/app-card/app-card.component';
import { DialogService } from '../../../shared/components/app-dialog/dialog.service';
import { AppEmptyStateComponent } from '../../../shared/components/app-empty-state/app-empty-state.component';
import { AppErrorStateComponent } from '../../../shared/components/app-error-state/app-error-state.component';
import { AppIconComponent } from '../../../shared/components/app-icon/app-icon.component';
import { AppLoadingStateComponent } from '../../../shared/components/app-loading-state/app-loading-state.component';
import { AppStatusBadgeComponent } from '../../../shared/components/app-status-badge/app-status-badge.component';
import { AppTabsComponent, TabItem } from '../../../shared/components/app-tabs/app-tabs.component';
import { UserState } from '../../adaptive-learning/models/user.model';
import { AdminFacade } from '../data-access/admin.facade';
import { UserAdminFacade } from '../data-access/user-admin.facade';
import {
  AUDIT_ACTION_LABELS,
  ROLE_LABELS,
  USER_STATE_LABELS,
} from '../../../shared/i18n/enum-labels';
import { AppDatePipe, AppPercentPipe } from '../../../shared/pipes/locale-format.pipes';
import { t } from '../../../core/i18n/active-lang';

const STATE_TONES: Readonly<Record<UserState, 'success' | 'warning' | 'danger' | 'neutral'>> = {
  ACTIVE: 'success',
  INVITED: 'neutral',
  SUSPENDED: 'warning',
  ARCHIVED: 'danger',
};

const TABS: readonly TabItem[] = [
  { id: 'overview', label: 'admin.users.tabs.general' },
  { id: 'assignments', label: 'admin.users.tabs.assignments' },
  { id: 'logins', label: 'admin.users.loginHistory' },
  { id: 'notifications', label: 'header.notifications' },
  { id: 'audit', label: 'admin.users.tabs.audit' },
];

/**
 * Kullanıcı detayı (Sprint 9 §3).
 *
 * Beş sekme tek ekranda: kimlik, atamalar, giriş geçmişi, bildirimler ve
 * denetim izi. Hepsi tek istekte gelir (`/users/:id/detail`) çünkü yönetici
 * genellikle bir sorunu araştırırken sekmeler arasında gidip gelir; her
 * sekmede yeni istek beklemek incelemeyi yavaşlatırdı.
 */
@Component({
  selector: 'app-user-detail-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('admin')],
  imports: [
    AppPercentPipe,
    TranslocoPipe,
    AppDatePipe,
    AppButtonComponent,
    AppCardComponent,
    AppEmptyStateComponent,
    AppErrorStateComponent,
    AppIconComponent,
    AppLoadingStateComponent,
    AppStatusBadgeComponent,
    AppTabsComponent,
  ],
  templateUrl: './user-detail.page.html',
  styleUrl: './user-detail.page.scss',
})
export class UserDetailPage implements OnInit {
  /** Rota parametresi — `withComponentInputBinding()` ile bağlanır. */
  readonly id = input.required<string>();

  protected readonly facade = inject(UserAdminFacade);
  private readonly admin = inject(AdminFacade);
  private readonly dialog = inject(DialogService);
  private readonly router = inject(Router);

  private readonly activeTabState = signal('overview');
  private readonly temporaryPasswordState = signal<string | null>(null);

  readonly tabs = TABS;
  readonly activeTab = this.activeTabState.asReadonly();
  readonly temporaryPassword = this.temporaryPasswordState.asReadonly();

  readonly detail = this.facade.detail;
  readonly isLoading = this.facade.isDetailLoading;
  readonly error = this.facade.detailError;
  readonly hasError = computed(() => this.facade.detailStatus() === 'error');

  readonly stateLabels = USER_STATE_LABELS;
  readonly canManage = computed(() => this.admin.can('admin:manage'));

  readonly roleNames = computed(() =>
    (this.detail()?.user.roles ?? []).map((role) => ROLE_LABELS[role as Role] ?? role),
  );

  /** Hiç etkinliği olmayan kullanıcı için özet "sıfır" değil "yok" göstermelidir. */
  readonly hasActivity = computed(() => {
    const activity = this.detail()?.activity;
    if (!activity) return false;

    return activity.examAttempts > 0 || activity.completedContents > 0 || activity.studyMinutes > 0;
  });

  ngOnInit(): void {
    this.facade.loadDetail(this.id());
  }

  onTab(id: string): void {
    this.activeTabState.set(id);
  }

  toneOf(state: UserState): 'success' | 'warning' | 'danger' | 'neutral' {
    return STATE_TONES[state];
  }

  actionLabel(action: string): string {
    return AUDIT_ACTION_LABELS[action as AuditAction] ?? action;
  }

  edit(): void {
    void this.router.navigate(['/admin/users', this.id(), 'edit']);
  }

  back(): void {
    void this.router.navigate(['/admin/users']);
  }

  async resetPassword(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;

    const confirmed = await this.dialog.confirm({
      title: t('admin.users.resetTitle'),
      message: t('admin.users.resetMessage', { fullName: detail.user.fullName }),
      confirmLabel: t('admin.users.reset'),
      tone: 'warning',
    });

    if (!confirmed) return;

    this.facade.resetPassword(this.id()).subscribe({
      next: (result) => this.temporaryPasswordState.set(result.temporaryPassword),
      error: () => this.temporaryPasswordState.set(null),
    });
  }

  unlock(): void {
    this.facade.lifecycle(this.id(), 'unlock');
  }

  async delete(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;

    const confirmed = await this.dialog.confirm({
      title: t('admin.users.deleteTitle'),
      message: t('admin.users.deleteMessage', { fullName: detail.user.fullName }),
      confirmLabel: t('admin.users.deleteConfirm'),
      tone: 'danger',
    });

    if (!confirmed) return;

    this.facade.delete(this.id()).subscribe({
      next: () => void this.router.navigate(['/admin/users']),
      error: () => undefined,
    });
  }

  async toggleState(): Promise<void> {
    const detail = this.detail();
    if (!detail) return;

    const suspended = detail.user.state === 'SUSPENDED';

    if (!suspended) {
      const confirmed = await this.dialog.confirm({
        title: t('admin.users.suspendTitle'),
        message: t('admin.users.suspendMessage', { fullName: detail.user.fullName }),
        confirmLabel: t('admin.users.suspend'),
        tone: 'warning',
      });

      if (!confirmed) return;
    }

    this.facade.lifecycle(this.id(), suspended ? 'enable' : 'disable');
  }

  dismissPassword(): void {
    this.temporaryPasswordState.set(null);
  }
}
