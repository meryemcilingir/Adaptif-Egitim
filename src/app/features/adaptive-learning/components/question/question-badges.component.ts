import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { Question } from '../../models/question.model';
import { questionStatusPresentation } from '../../domain/question.rules';
import {
  COGNITIVE_LEVEL_LABELS,
  DIFFICULTY_LABELS,
  QUESTION_TYPE_META,
} from '../../../../shared/i18n/enum-labels';
import { t } from '../../../../core/i18n/active-lang';

/**
 * Soru bilgi rozetleri: tür · zorluk · durum · Bloom · kazanım · versiyon.
 *
 * Liste ve detay ekranları aynı bileşeni kullanır; böylece rozet sırası ve
 * renkleri tek yerde tanımlıdır. Sade tutulur — okunabilirlik önceliklidir.
 */
@Component({
  selector: 'app-question-badges',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoPipe, AppStatusBadgeComponent],
  template: `
    <div class="badges">
      <span class="badge badge--type" [title]="typeLabel()">{{ typeShort() }}</span>
      <span class="badge" [class]="'badge--' + question().difficulty">{{ difficultyLabel() }}</span>

      <app-status-badge
        [label]="status().label"
        [tone]="status().tone"
        [icon]="status().icon"
        [subtle]="true"
      />

      @if (showDetails()) {
        <span class="badge">{{
          'questions.badges.bloom' | transloco: { levelLabel: levelLabel() }
        }}</span>
        @if (outcomeCode(); as code) {
          <span class="badge">{{ 'questions.badges.outcome' | transloco: { code: code } }}</span>
        }
      }

      <span class="badge badge--version">v{{ question().versionNumber }}</span>
    </div>
  `,
  styleUrl: './question-badges.component.scss',
})
export class QuestionBadgesComponent {
  readonly question = input.required<Question>();
  /** Bağlı kazanımın kodu — liste bunu ayrıca çözer, detayda hazır gelir. */
  readonly outcomeCode = input<string | null>(null);
  /** Dar alanlarda (tablo hücresi) Bloom ve kazanım gizlenir. */
  readonly showDetails = input(true);

  readonly typeLabel = computed(() => QUESTION_TYPE_META[this.question().type].label);
  readonly typeShort = computed(() => QUESTION_TYPE_META[this.question().type].shortLabel);
  readonly difficultyLabel = computed(() => DIFFICULTY_LABELS[this.question().difficulty]);
  readonly levelLabel = computed(() => COGNITIVE_LEVEL_LABELS[this.question().level]);
  /** Görünüm (renk/ikon) ortak kuraldan; etiket etkin dilden. */
  readonly status = computed(() => {
    const { state, reviewStatus } = this.question();
    const presentation = questionStatusPresentation(state, reviewStatus);
    const review =
      reviewStatus === 'APPROVED' || reviewStatus === 'REVISION_REQUESTED'
        ? reviewStatus
        : 'UNDER_REVIEW';
    const label =
      state === 'REVIEW'
        ? t(`enums.questionReviewStatus.${review}`)
        : t(`enums.publishState.${state}`);
    return { ...presentation, label };
  });
}
