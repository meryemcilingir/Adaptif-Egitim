import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

import { UiStore } from '../../core/state/ui.store';
import { HeaderComponent } from '../header/header.component';
import { SidebarComponent } from '../sidebar/sidebar.component';
import { DemoModeStore } from '../../core/state/demo-mode.store';
import { AppIconComponent } from '../../shared/components/app-icon/app-icon.component';

/**
 * Uygulama kabuğu: Sidebar + Header + içerik alanı.
 * Kimliği doğrulanmış tüm rotalar bu bileşenin altında yer alır.
 */
@Component({
  selector: 'app-shell',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppIconComponent, HeaderComponent, RouterOutlet, SidebarComponent, TranslocoPipe],
  template: `
    <a class="skip-link" href="#main-content">{{ 'nav.skipToContent' | transloco }}</a>

    <app-sidebar />

    @if (ui.isDrawerOpen()) {
      <!-- Drawer açıkken arka planı karartır; tıklayınca kapanır. -->
      <div class="shell__scrim" (click)="ui.closeDrawer()" aria-hidden="true"></div>
    }

    <div class="shell__main">
      <app-header />
      @if (demo.enabled() && !demo.dismissed()) {
        <div class="shell__demo" role="note">
          <app-icon name="info" [size]="15" />
          <span>{{ 'demo.note' | transloco }}</span>
          <button
            type="button"
            class="shell__demo-close"
            [attr.aria-label]="'demo.dismiss' | transloco"
            (click)="demo.dismiss()"
          >
            <app-icon name="x" [size]="14" />
          </button>
        </div>
      }
      <main id="main-content" class="shell__content" tabindex="-1">
        <router-outlet />
      </main>
    </div>
  `,
  styleUrl: './shell.component.scss',
})
export class ShellComponent {
  protected readonly ui = inject(UiStore);
  protected readonly demo = inject(DemoModeStore);

  constructor() {
    this.demo.load();
  }
}
