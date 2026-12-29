import { Location } from '@angular/common';
import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';
import { RouterLink } from '@angular/router';

import { Permission } from '../../../core/auth/permission.model';
import { I18n } from '../../../core/i18n/i18n.service';
import { AppIconComponent } from '../app-icon/app-icon.component';

/**
 * Yetkisiz erişim durumu.
 * Kullanıcıya hangi iznin eksik olduğu açıkça söylenir — "bir şeyler ters gitti"
 * gibi belirsiz mesaj verilmez.
 */
@Component({
  selector: 'app-unauthorized-state',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppIconComponent, RouterLink, TranslocoPipe],
  template: `
    <div class="unauthorized__icon">
      <app-icon name="lock" [size]="22" />
    </div>
    <h3 class="text-h3">{{ title() ?? ('states.unauthorized.title' | transloco) }}</h3>
    <p class="unauthorized__message text-sm text-muted">
      {{ description() ?? ('states.unauthorized.description' | transloco) }}
    </p>

    @if (requiredPermissions().length > 0) {
      <p class="text-xs text-subtle">
        {{ 'states.unauthorized.required' | transloco: { permissions: requiredLabels() } }}
      </p>
    }

    <!--
      Geri, panele dönmekten ÖNCE gelir: kullanıcı buraya bir yerden tıklayarak
      düştü ve büyük ihtimalle o ekrana dönmek istiyor. Panele dönmek onu
      yaptığı işten koparıyordu.
    -->
    <div class="unauthorized__actions">
      <button type="button" class="unauthorized__link text-body-strong" (click)="goBack()">
        <app-icon name="arrow-left" [size]="15" />
        {{ 'common.back' | transloco }}
      </button>
      <a class="unauthorized__link text-body-strong" routerLink="/learning/dashboard">{{
        'common.backToDashboard' | transloco
      }}</a>
    </div>
  `,
  styleUrl: './app-unauthorized-state.component.scss',
  host: { role: 'alert' },
})
export class AppUnauthorizedStateComponent {
  readonly title = input<string | null>(null);
  readonly description = input<string | null>(null);
  readonly requiredPermissions = input<readonly Permission[]>([]);

  private readonly location = inject(Location);
  private readonly i18n = inject(I18n);

  goBack(): void {
    this.location.back();
  }

  requiredLabels(): string {
    return this.requiredPermissions()
      .map((permission) => this.i18n.t(`permissions.${permission}`))
      .join(', ');
  }
}
