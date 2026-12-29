import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { ApiError } from '../../../core/api/api-error';
import { AppButtonComponent } from '../app-button/app-button.component';
import { AppIconComponent } from '../app-icon/app-icon.component';

/**
 * Hata durumu.
 * Korelasyon kimliği küçük punto ile gösterilir; kullanıcı destek talebinde
 * bu kimliği paylaşabilir.
 */
@Component({
  selector: 'app-error-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppButtonComponent, AppIconComponent, TranslocoPipe],
  template: `
    <div class="error__icon">
      <app-icon [name]="isNetwork() ? 'wifi-off' : 'triangle-alert'" [size]="22" />
    </div>
    <h3 class="text-h3">{{ title() ?? ('states.error.title' | transloco) }}</h3>
    <p class="error__message text-sm text-muted">
      {{ error()?.message ?? fallbackMessage() ?? ('errors.codes.UNKNOWN' | transloco) }}
    </p>

    @if (canRetry()) {
      <app-button variant="secondary" icon="refresh-cw" (pressed)="retry.emit()">
        {{ 'common.retry' | transloco }}
      </app-button>
    }

    @if (error()?.correlationId; as correlationId) {
      <p class="error__correlation text-mono text-subtle">
        {{ 'states.error.correlationId' | transloco: { id: correlationId } }}
      </p>
    }
  `,
  styleUrl: './app-error-state.component.scss',
  host: { role: 'alert' },
})
export class AppErrorStateComponent {
  readonly error = input<ApiError | null>(null);
  readonly title = input<string | null>(null);
  readonly fallbackMessage = input<string | null>(null);
  readonly retry = output<void>();

  readonly isNetwork = computed(() => {
    const code = this.error()?.code;
    return code === 'NETWORK' || code === 'TIMEOUT';
  });

  /** İş kuralı hatalarında "tekrar dene" anlamsızdır. */
  readonly canRetry = computed(() => this.error()?.retryable ?? true);
}
