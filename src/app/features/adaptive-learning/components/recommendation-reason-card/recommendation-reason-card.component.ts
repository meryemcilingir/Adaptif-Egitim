import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { AppButtonComponent } from '../../../../shared/components/app-button/app-button.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppStatusBadgeComponent } from '../../../../shared/components/app-status-badge/app-status-badge.component';
import { DurationPipe } from '../../../../shared/pipes/duration.pipe';
import { Recommendation } from '../../models/recommendation.model';
import { RECOMMENDATION_RULE_LABELS } from '../../../../shared/i18n/enum-labels';
import { t } from '../../../../core/i18n/active-lang';

/**
 * "Neden önerildi" kartı (BR-16).
 *
 * Öneri motoru kural tabanlıdır; bu kart kararı üreten her kuralı ve o kuralın
 * dayandığı sayısal girdiyi kullanıcıya açıkça gösterir. Kara kutu bırakılmaz.
 */
@Component({
  selector: 'app-recommendation-reason-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('learning')],
  imports: [
    TranslocoPipe,
    AppButtonComponent,
    AppIconComponent,
    AppStatusBadgeComponent,
    DurationPipe,
  ],
  templateUrl: './recommendation-reason-card.component.html',
  styleUrl: './recommendation-reason-card.component.scss',
})
export class RecommendationReasonCardComponent {
  readonly recommendation = input.required<Recommendation>();
  /**
   * Kompakt kip: yalnızca BİRİNCİ gerekçe, kanıt satırları olmadan.
   *
   * Bir öneri birden çok kurala uyabilir; hepsini kanıtlarıyla listelemek kartı
   * ~600 px'e çıkarıyor ve üç öneri panoyu 1800 px uzatıyordu. Tam gerekçe
   * dökümü öğrenme yolu ekranındadır — kart orada olduğu gibi açılır.
   */
  readonly compact = input(false);
  readonly start = output<Recommendation>();

  readonly ruleLabels = RECOMMENDATION_RULE_LABELS;

  /** Kompakt kipte gösterilen gerekçeler. */
  readonly visibleReasons = computed(() => {
    const reasons = this.recommendation().reasons;
    return this.compact() ? reasons.slice(0, 1) : reasons;
  });

  /** Kompakt kipte gizlenen gerekçe sayısı. */
  readonly hiddenReasonCount = computed(() =>
    Math.max(0, this.recommendation().reasons.length - this.visibleReasons().length),
  );

  readonly priorityTone = computed(() => {
    const priority = this.recommendation().priority;
    if (priority >= 60) return 'danger' as const;
    if (priority >= 35) return 'warning' as const;
    return 'info' as const;
  });

  readonly priorityLabel = computed(() => {
    const priority = this.recommendation().priority;
    if (priority >= 60) return t('learning.recommendation.priorityHigh');
    if (priority >= 35) return t('learning.recommendation.priorityMedium');
    return t('learning.recommendation.priorityLow');
  });

  /** Kanıt nesnesini okunabilir "etiket: değer" listesine çevirir. */
  evidenceEntries(
    evidence: Readonly<Record<string, number | string>>,
  ): { key: string; value: string }[] {
    return Object.entries(evidence).map(([key, value]) => ({
      key: EVIDENCE_LABELS[key] ? t(EVIDENCE_LABELS[key]) : key,
      value: String(value),
    }));
  }
}

/**
 * Kanıt anahtarlarının okunabilir karşılıkları.
 * Motor yeni bir kanıt alanı eklediğinde buraya bir satır eklenir; eşleşme
 * bulunamazsa ham anahtar gösterilir (bilgi kaybolmaz).
 */
const EVIDENCE_LABELS: Readonly<Record<string, string>> = {
  masteryScore: 'learning.evidence.masteryScore',
  threshold: 'learning.evidence.threshold',
  lowerBound: 'learning.evidence.lowerBound',
  upperBound: 'learning.evidence.upperBound',
  scorePercent: 'learning.evidence.scorePercent',
  passingScore: 'learning.evidence.passingScore',
  completionPercent: 'Tamamlanma',
  contentType: 'learning.evidence.contentType',
  daysSinceLastStudy: 'learning.evidence.daysSinceLastStudy',
  daysUntilExam: 'learning.evidence.daysUntilExam',
  completedOutcome: 'learning.evidence.completedOutcome',
  missingPrerequisites: 'learning.evidence.missingPrerequisites',
  requiredMastery: 'learning.evidence.requiredMastery',
  outcome: 'learning.evidence.outcome',
};
