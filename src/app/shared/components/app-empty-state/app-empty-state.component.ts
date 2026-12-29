import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppIconName } from '../../icons/app-icons';
import { AppButtonComponent } from '../app-button/app-button.component';
import { AppIconComponent } from '../app-icon/app-icon.component';
import { AppLabelPipe } from '../../pipes/app-label.pipe';

/**
 * Boş durum.
 * Filtre nedeniyle boşsa kullanıcıya çıkış yolu ("Filtreleri temizle") sunulur —
 * "hiç veri yok" ile "bu filtreyle veri yok" farkı korunur.
 */
@Component({
  selector: 'app-empty-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppLabelPipe, AppButtonComponent, AppIconComponent, TranslocoPipe],
  template: `
    <div class="empty__icon">
      <app-icon [name]="icon()" [size]="22" />
    </div>
    <h3 class="text-h3">{{ (title() | appLabel) || ('states.empty.title' | transloco) }}</h3>
    <p class="empty__description text-sm text-muted">
      {{ (description() | appLabel) || ('states.empty.description' | transloco) }}
    </p>

    <div class="empty__actions">
      @if (filtered()) {
        <app-button variant="secondary" icon="filter" (pressed)="clearFilters.emit()">
          {{ 'common.clearFilters' | transloco }}
        </app-button>
      }
      @if (actionLabel(); as label) {
        <app-button variant="primary" [icon]="actionIcon()" (pressed)="action.emit()">
          {{ label | appLabel }}
        </app-button>
      }
    </div>
  `,
  styleUrl: './app-empty-state.component.scss',
})
export class AppEmptyStateComponent {
  readonly icon = input<AppIconName>('inbox');
  /** Verilmezse ortak "kayıt yok" metni (etkin dilde) gösterilir. */
  readonly title = input<string | null>(null);
  readonly description = input<string | null>(null);
  /** Sonuçların filtreden dolayı boş olduğu durum. */
  readonly filtered = input(false);
  readonly actionLabel = input<string | null>(null);
  readonly actionIcon = input<AppIconName>('plus');

  readonly action = output<void>();
  readonly clearFilters = output<void>();
}
