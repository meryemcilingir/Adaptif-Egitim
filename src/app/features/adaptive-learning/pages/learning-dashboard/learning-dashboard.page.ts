import { ChangeDetectionStrategy, Component, OnInit, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { AuthFacade } from '../../../../core/auth/auth.facade';
import { PermissionService } from '../../../../core/auth/permission.service';
import { ToastStore } from '../../../../core/observability/toast.store';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppErrorStateComponent } from '../../../../shared/components/app-error-state/app-error-state.component';
import { AppLoadingStateComponent } from '../../../../shared/components/app-loading-state/app-loading-state.component';
import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { DashboardFacade } from '../../data-access/dashboard.facade';
import { NotificationFacade } from '../../data-access/notification.facade';
import {
  AdminDashboard,
  DashboardSnapshot,
  InstructorDashboard,
  MeasurementDashboard,
  ObserverDashboard,
  ProgramManagerDashboard,
  StudentDashboard,
} from '../../models/dashboard.model';
import { Notification } from '../../models/notification.model';
import { Recommendation } from '../../models/recommendation.model';
import { AdminDashboardComponent } from './dashboards/admin-dashboard.component';
import { InstructorDashboardComponent } from './dashboards/instructor-dashboard.component';
import { MeasurementDashboardComponent } from './dashboards/measurement-dashboard.component';
import { ObserverDashboardComponent } from './dashboards/observer-dashboard.component';
import { ProgramManagerDashboardComponent } from './dashboards/program-manager-dashboard.component';
import { StudentDashboardComponent } from './dashboards/student-dashboard.component';
import { t } from '../../../../core/i18n/active-lang';

/**
 * Dashboard giriş noktası.
 *
 * Sayfa yalnızca ORTAK çerçeveyi (başlık, yükleme/hata durumu, tazeleme) yönetir;
 * içeriği role göre ilgili bileşene devreder. Böylece yeni bir rol eklemek
 * mevcut rollerin şablonunu büyütmez (Open/Closed).
 */
@Component({
  selector: 'app-learning-dashboard-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('learning')],
  imports: [
    TranslocoPipe,
    AdminDashboardComponent,
    AppButtonComponent,
    AppErrorStateComponent,
    AppLoadingStateComponent,
    AppStatusBadgeComponent,
    InstructorDashboardComponent,
    MeasurementDashboardComponent,
    ObserverDashboardComponent,
    ProgramManagerDashboardComponent,
    RelativeTimePipe,
    StudentDashboardComponent,
  ],
  templateUrl: './learning-dashboard.page.html',
  styleUrl: './learning-dashboard.page.scss',
})
export class LearningDashboardPage implements OnInit {
  protected readonly facade = inject(DashboardFacade);
  private readonly notifications = inject(NotificationFacade);
  private readonly auth = inject(AuthFacade);
  private readonly toast = inject(ToastStore);
  private readonly router = inject(Router);

  private readonly permissions = inject(PermissionService);

  /**
   * Geliştirici paneli veritabanını sıfırlayabildiği için `admin:manage`
   * ister. Düğme herkese gösteriliyordu; öğrenci tıklayınca yetki uyarısıyla
   * karşılaşıyordu — yapamayacağı bir işi ona hiç teklif etmemek doğrusu.
   */
  readonly canOpenDevTools = computed(() => this.permissions.can('admin:manage'));

  readonly roleLabel = this.auth.activeRoleLabel;
  readonly firstName = computed(() => this.auth.user()?.fullName.split(' ')[0] ?? '');

  readonly greeting = computed(() => {
    const hour = new Date().getHours();
    if (hour < 12) return t('learning.dashboard.morning');
    if (hour < 18) return t('learning.dashboard.afternoon');
    return t('learning.dashboard.evening');
  });

  ngOnInit(): void {
    this.facade.load();
    this.notifications.load();
  }

  /*
   * Tip daraltıcılar: şablon `@switch` içinde birleşim tipini daraltamadığı için
   * her rol için açık bir dönüştürücü sunulur. Yanlış eşleşme derleme anında yakalanır.
   */
  asStudent = (snapshot: DashboardSnapshot): StudentDashboard => snapshot as StudentDashboard;
  asInstructor = (snapshot: DashboardSnapshot): InstructorDashboard =>
    snapshot as InstructorDashboard;
  asMeasurement = (snapshot: DashboardSnapshot): MeasurementDashboard =>
    snapshot as MeasurementDashboard;
  asProgramManager = (snapshot: DashboardSnapshot): ProgramManagerDashboard =>
    snapshot as ProgramManagerDashboard;
  asObserver = (snapshot: DashboardSnapshot): ObserverDashboard => snapshot as ObserverDashboard;
  asAdmin = (snapshot: DashboardSnapshot): AdminDashboard => snapshot as AdminDashboard;

  onNotificationRead(notification: Notification): void {
    this.notifications.markRead(notification);
  }

  onRecommendationStart(recommendation: Recommendation): void {
    // İçerik oynatıcı sonraki sprintte gelecek; şimdilik kullanıcı bilgilendirilir.
    this.toast.info(
      t('learning.dashboard.addedToPlan'),
      t('learning.dashboard.addedToPlanMessage', { targetTitle: recommendation.targetTitle }),
    );
  }

  refresh(): void {
    this.facade.load();
    this.notifications.load();
  }

  openDevTools(): void {
    void this.router.navigate(['/dev-tools']);
  }
}
