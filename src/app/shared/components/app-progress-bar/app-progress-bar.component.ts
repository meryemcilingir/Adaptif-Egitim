import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';

import { I18n } from '../../../core/i18n/i18n.service';
import { formatPercentIn } from '../../utils/locale-format';
import { AppLabelPipe } from '../../pipes/app-label.pipe';
import { labelOf } from '../../pipes/app-label.pipe';

export type ProgressTone = 'primary' | 'success' | 'warning' | 'danger';

@Component({
  selector: 'app-progress-bar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showLabel()) {
      <div class="progress__header">
        <span class="text-xs text-muted">{{ labelText() }}</span>
        <span class="text-xs tabular">{{ display() }}</span>
      </div>
    }
    <div
      class="progress__track"
      role="progressbar"
      [attr.aria-valuenow]="value()"
      [attr.aria-valuemin]="0"
      [attr.aria-valuemax]="max()"
      [attr.aria-label]="labelText()"
    >
      <div
        class="progress__fill"
        [class]="'progress__fill--' + tone()"
        [style.width.%]="percent()"
      ></div>
    </div>
  `,
  styleUrl: './app-progress-bar.component.scss',
})
export class AppProgressBarComponent {
  private readonly i18n = inject(I18n);

  readonly value = input(0);
  readonly max = input(100);
  readonly tone = input<ProgressTone>('primary');
  readonly label = input<string | null>(null);
  readonly labelText = computed(() => {
    const label = this.label();
    return label ? labelOf(this.i18n, label) : this.i18n.t('progress.label');
  });
  readonly showLabel = input(false);
  /** Yüzde (`42%` / `%42`) yerine `18 / 42` biçiminde gösterim. */
  readonly showFraction = input(false);

  readonly percent = computed(() => {
    const max = this.max();
    return max > 0 ? Math.min(100, Math.max(0, (this.value() / max) * 100)) : 0;
  });

  readonly display = computed(() =>
    this.showFraction()
      ? `${this.value()} / ${this.max()}`
      : formatPercentIn(Math.round(this.percent()), this.i18n.locale()),
  );
}
