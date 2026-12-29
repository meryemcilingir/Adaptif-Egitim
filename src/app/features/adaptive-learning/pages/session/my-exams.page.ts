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
import { createPageRequest } from '../../../../core/api/page-request';
import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppCardComponent } from '../../../../shared/components/app-card/app-card.component';
import { AppEmptyStateComponent } from '../../../../shared/components/app-empty-state/app-empty-state.component';
import { AppErrorStateComponent } from '../../../../shared/components/app-error-state/app-error-state.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppLoadingStateComponent } from '../../../../shared/components/app-loading-state/app-loading-state.component';
import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { Exam } from '../../models/exam.model';
import { examRuntimeStatus } from '../../domain/exam-runtime';
import { ExamRepository } from '../../data-access/exam.repository';
import { activeLocale, t } from '../../../../core/i18n/active-lang';

/**
 * Öğrencinin sınav sayfası.
 *
 * Yalnızca henüz girilmemiş (açık veya yaklaşan) sınavları listeler.
 * Girilmiş denemeler ve sonuçlar ayrı bir ekranda toplanır (`/exam-results`) —
 * "yapılacak iş" ile "olan biten" aynı listede karışınca öğrenci hangi
 * sınava hâlâ girmesi gerektiğini ayırt etmekte zorlanıyordu.
 */
@Component({
  selector: 'app-my-exams-page',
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
  templateUrl: './my-exams.page.html',
  styleUrl: './my-exams.page.scss',
})
export class MyExamsPage implements OnInit {
  private readonly exams = inject(ExamRepository);
  private readonly router = inject(Router);

  private readonly examState = signal<readonly Exam[]>([]);
  private readonly statusState = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly errorState = signal<ApiError | null>(null);

  private readonly nowMs = Date.now();

  readonly error = this.errorState.asReadonly();
  readonly isLoading = computed(() => this.statusState() === 'loading');
  readonly hasError = computed(() => this.statusState() === 'error');

  /* ── Arama ve ders filtresi ───────────────────────────────────────────── */

  private readonly searchState = signal('');
  private readonly courseFilterState = signal<string | null>(null);

  readonly search = this.searchState.asReadonly();
  readonly courseFilter = this.courseFilterState.asReadonly();

  /** Sınav başlıkları hep "DERSKODU Sınav adı" biçimindedir. */
  private courseCodeOf(title: string): string {
    return title.split(' ')[0] ?? '';
  }

  readonly courseOptions = computed(() => {
    const codes = new Set<string>();
    for (const exam of this.examState()) codes.add(this.courseCodeOf(exam.title));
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

  /**
   * Girilebilir veya yaklaşan sınavlar.
   *
   * Kapanmış sınavlar burada gösterilmez; onlar zaten geçmişte yer alır.
   * Sıralama en yakın tarihli önce gelecek biçimdedir.
   */
  readonly upcoming = computed(() =>
    this.examState()
      .filter((exam) => {
        const status = examRuntimeStatus(exam, this.nowMs);
        return status === 'active' || status === 'scheduled';
      })
      .filter((exam) => this.matchesFilters(exam.title, this.courseCodeOf(exam.title)))
      .sort((a, b) => a.opensAt.localeCompare(b.opensAt)),
  );

  ngOnInit(): void {
    this.load();
  }

  load(): void {
    this.statusState.set('loading');
    this.errorState.set(null);

    this.exams.list(createPageRequest({ size: 100 })).subscribe({
      next: (exams) => {
        this.examState.set(exams.items);
        this.statusState.set('ready');
      },
      error: (error: ApiError) => {
        this.errorState.set(error);
        this.statusState.set('error');
      },
    });
  }

  /* ── Gösterim ──────────────────────────────────────────────────────────── */

  isOpen(exam: Exam): boolean {
    return examRuntimeStatus(exam, this.nowMs) === 'active';
  }

  examStatusLabel(exam: Exam): string {
    return this.isOpen(exam) ? t('session.myExams.openNow') : t('session.myExams.scheduled');
  }

  formatWindow(exam: Exam): string {
    const opens = new Date(exam.opensAt).toLocaleString(activeLocale(), {
      day: '2-digit',
      month: 'long',
      hour: '2-digit',
      minute: '2-digit',
    });

    return t('session.myExams.window', { opens: opens, durationMinutes: exam.durationMinutes });
  }

  /* ── Gezinme ───────────────────────────────────────────────────────────── */

  enter(exam: Exam): void {
    void this.router.navigate(['/exams', exam.id, 'waiting-room']);
  }
}
