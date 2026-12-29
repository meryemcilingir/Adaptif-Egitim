import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { Router } from '@angular/router';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { ApiError } from '../../../../core/api/api-error';
import { AppCardComponent } from '../../../../shared/components/app-card/app-card.component';
import { AppEmptyStateComponent } from '../../../../shared/components/app-empty-state/app-empty-state.component';
import { AppErrorStateComponent } from '../../../../shared/components/app-error-state/app-error-state.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppLoadingStateComponent } from '../../../../shared/components/app-loading-state/app-loading-state.component';
import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { StatusPresentation } from '../../../../shared/utils/status-tone';
import { formatDuration } from '../../domain/exam-clock';
import { ExamHistoryRow, SessionRepository } from '../../data-access/session.repository';
import { ATTEMPT_STATE_LABELS } from '../../../../shared/i18n/enum-labels';
import { activeLocale, t } from '../../../../core/i18n/active-lang';

/**
 * Öğrencinin sınav sonuçları sayfası.
 *
 * Girilmiş tüm denemeler burada toplanır: sonucu açıklananlar VE değerlendirme
 * bekleyenler. Yaklaşan/açık sınavlar burada YOKTUR — onlar `/my-exams`'te
 * kalır; "yapılacak iş" ile "olan biten" ayrı ekranlar olunca öğrenci hangi
 * sınava hâlâ girmesi gerektiğini karıştırmaz.
 *
 * Puan yalnızca sonucu AÇIKLANMIŞ denemelerde görünür (BR-49); diğerlerinde
 * sürecin hangi aşamada olduğu yazılır.
 */
@Component({
  selector: 'app-exam-results-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('session')],
  imports: [
    TranslocoPipe,
    AppButtonComponent,
    AppCardComponent,
    AppEmptyStateComponent,
    AppErrorStateComponent,
    AppIconComponent,
    AppLoadingStateComponent,
    AppStatusBadgeComponent,
  ],
  templateUrl: './exam-results.page.html',
  styleUrl: './exam-results.page.scss',
})
export class ExamResultsPage implements OnInit {
  private readonly sessions = inject(SessionRepository);
  private readonly router = inject(Router);

  private readonly historyState = signal<readonly ExamHistoryRow[]>([]);
  private readonly statusState = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly errorState = signal<ApiError | null>(null);

  readonly error = this.errorState.asReadonly();
  readonly isLoading = computed(() => this.statusState() === 'loading');
  readonly hasError = computed(() => this.statusState() === 'error');

  readonly stateLabels = ATTEMPT_STATE_LABELS;

  /* ── Arama ve ders filtresi ───────────────────────────────────────────── */

  private readonly searchState = signal('');
  private readonly courseFilterState = signal<string | null>(null);

  readonly search = this.searchState.asReadonly();
  readonly courseFilter = this.courseFilterState.asReadonly();

  readonly courseOptions = computed(() => {
    const codes = new Set<string>();
    for (const row of this.historyState()) codes.add(row.courseCode);
    return [...codes].sort((a, b) => a.localeCompare(b, 'tr-TR'));
  });

  private matchesFilters(title: string, courseCode: string): boolean {
    const course = this.courseFilterState();
    if (course && courseCode !== course) return false;

    const term = this.searchState().trim().toLocaleLowerCase('tr-TR');
    if (term.length === 0) return true;
    return title.toLocaleLowerCase('tr-TR').includes(term);
  }

  onSearchInput(event: Event): void {
    this.searchState.set((event.target as HTMLInputElement).value);
  }

  onCourseFilterChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    this.courseFilterState.set(value === '' ? null : value);
  }

  clearFilters(): void {
    this.searchState.set('');
    this.courseFilterState.set(null);
  }

  /*
   * Geçmiş denemeler İKİYE ayrılır: sonucu açıklanan ve değerlendirme bekleyen.
   *
   * Tek liste hâlinde puanlı ve puansız satırlar iç içe geçince "sonucum çıktı
   * mı?" sorusunu yanıtlamak için tüm listeyi taramak gerekiyordu.
   */
  readonly releasedHistory = computed(() =>
    this.historyState()
      .filter((row) => this.isReleased(row))
      .filter((row) => this.matchesFilters(row.examTitle, row.courseCode)),
  );

  readonly pendingHistory = computed(() =>
    this.historyState()
      .filter((row) => !this.isReleased(row))
      .filter((row) => this.matchesFilters(row.examTitle, row.courseCode)),
  );

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.statusState.set('loading');
    this.errorState.set(null);

    this.sessions.myHistory().subscribe({
      next: (history) => {
        this.historyState.set(history);
        this.statusState.set('ready');
      },
      error: (error: ApiError) => {
        this.errorState.set(error);
        this.statusState.set('error');
      },
    });
  }

  /* ── Gösterim ──────────────────────────────────────────────────────────── */

  formatDate(iso: string): string {
    return new Date(iso).toLocaleString(activeLocale(), {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }

  durationOf(row: ExamHistoryRow): string {
    return formatDuration(row.durationSeconds * 1000);
  }

  /**
   * Değerlendirme bekleyenler için durum rozeti.
   *
   * `status-tone.ts`'teki paylaşılan eşleme burada BİLİNÇLİ kullanılmaz:
   * orada `GRADED` → "Puanlandı" (yeşil, onay ikonu) döner — eğitmen için
   * doğru ("puanlamayı bitirdim"), ama öğrenci için yanıltıcı: "bitti"
   * izlenimi verip puanı göstermeyince ekran bozukmuş gibi görünüyordu
   * (BR-49 puanı bilerek gizler). Öğrenci açısından otomatik puanlama,
   * manuel değerlendirme ve puanlama tamamlandı aşamaları arasındaki fark
   * önemsizdir — hepsi "sonucun açıklanmasını bekliyorsun" demektir.
   * İtiraz süreci farklı bir eylemi ima ettiği için ayrı kalır.
   */
  pendingStatusFor(row: ExamHistoryRow): StatusPresentation {
    if (row.state === 'UNDER_REVIEW') {
      return { label: t('session.results.appealInReview'), tone: 'warning', icon: 'eye' };
    }
    return { label: t('session.results.toBeReleased'), tone: 'warning', icon: 'clock' };
  }

  /** Sonuç açıklandıysa puan, açıklanmadıysa sürecin aşaması gösterilir. */
  resultLabel(row: ExamHistoryRow): string {
    if (row.scorePercent === null) return this.stateLabels[row.state];
    return `%${row.scorePercent} · ${row.passed ? t('session.results.passed') : t('session.results.failed')}`;
  }

  isReleased(row: ExamHistoryRow): boolean {
    return row.scorePercent !== null;
  }

  /* ── Gezinme ───────────────────────────────────────────────────────────── */

  openAttempt(row: ExamHistoryRow): void {
    void this.router.navigate(['/attempts', row.attemptId]);
  }
}
