import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { StreakCard } from '../../models/dashboard.model';

/**
 * Çalışma serisi kartı.
 *
 * Oyunlaştırma ARAYÜZ seviyesindedir: gösterilen sayı gerçek çalışma günlerinden
 * hesaplanır (`domain/engagement.ts`). Seri kırılma riski varsa kullanıcı sessizce
 * kaybetmesin diye açıkça uyarılır.
 */
@Component({
  selector: 'app-streak-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('learning')],
  imports: [TranslocoPipe, AppIconComponent],
  template: `
    @let data = streak();

    <div class="streak" [class.is-at-risk]="data.atRisk">
      <div class="streak__icon">
        <app-icon name="flame" [size]="20" />
      </div>

      <div class="streak__body">
        <p class="streak__value tabular">
          {{ data.currentStreak
          }}<span class="streak__unit">{{ 'learning.streak.days' | transloco }}</span>
        </p>
        <p class="text-xs text-subtle">
          {{ 'learning.streak.caption' | transloco: { longestStreak: data.longestStreak } }}
        </p>
      </div>
    </div>

    <div
      class="streak__week"
      role="list"
      [attr.aria-label]="'learning.streak.lastSeven' | transloco"
    >
      @for (day of week(); track day.index) {
        <span
          class="streak__day"
          role="listitem"
          [class.is-active]="day.active"
          [attr.title]="
            day.active
              ? ('learning.streak.inStreak' | transloco)
              : ('learning.streak.noStudy' | transloco)
          "
        ></span>
      }
    </div>

    @if (data.atRisk) {
      <p class="streak__note text-xs">
        <app-icon name="triangle-alert" [size]="13" />
        {{ 'learning.streak.atRisk' | transloco }}
      </p>
    } @else if (data.currentStreak === 0) {
      <p class="streak__note text-xs text-subtle">
        {{ 'learning.streak.startNew' | transloco }}
      </p>
    }
  `,
  styleUrl: './streak-card.component.scss',
})
export class StreakCardComponent {
  readonly streak = input.required<StreakCard>();

  /** Son 7 günün görsel dökümü — seri uzunluğu kadar gün SOLDAN başlayarak dolu gösterilir. */
  readonly week = computed(() => {
    const current = Math.min(7, this.streak().currentStreak);
    return Array.from({ length: 7 }, (_, index) => ({
      index,
      active: index < current,
    }));
  });
}
