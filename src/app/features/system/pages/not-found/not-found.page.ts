import { ChangeDetectionStrategy, Component } from '@angular/core';
import { Router } from '@angular/router';
import { inject } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppEmptyStateComponent } from '../../../../shared/components/app-empty-state/app-empty-state.component';

/** 404 — tanımsız rotalar. */
@Component({
  selector: 'app-not-found-page',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppEmptyStateComponent, TranslocoPipe],
  template: `
    <div class="page">
      <app-empty-state
        icon="search"
        [title]="'notFound.title' | transloco"
        [description]="'notFound.description' | transloco"
        [actionLabel]="'common.backToDashboard' | transloco"
        actionIcon="house"
        (action)="goHome()"
      />
    </div>
  `,
})
export class NotFoundPage {
  private readonly router = inject(Router);

  goHome(): void {
    void this.router.navigate(['/learning/dashboard']);
  }
}
