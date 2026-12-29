import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppEmptyStateComponent } from '../../../../shared/components/app-empty-state/app-empty-state.component';
import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { RelativeTimePipe } from '../../../../shared/pipes/relative-time.pipe';
import { Notification } from '../../models/notification.model';
import { NOTIFICATION_PRESENTATION } from '../../../../shared/i18n/enum-labels';

/**
 * Bildirim listesi.
 * Okunmamış bildirimler görsel olarak ayrılır ve tıklanınca ilgili ekrana götürür.
 */
@Component({
  selector: 'app-notification-list',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppEmptyStateComponent, AppIconComponent, RelativeTimePipe, RouterLink, TranslocoPipe],
  template: `
    @if (notifications().length === 0) {
      <app-empty-state
        icon="bell"
        [title]="'notifications.emptyTitle' | transloco"
        [description]="'notifications.emptyDescription' | transloco"
      />
    } @else {
      <ul class="notifications">
        @for (notification of notifications(); track notification.id) {
          <li class="notifications__item" [class.is-unread]="!notification.read">
            <a
              class="notifications__link"
              [routerLink]="notification.link ?? '.'"
              (click)="markRead.emit(notification)"
            >
              <span
                class="notifications__icon"
                [class]="'notifications__icon--' + presentation(notification).tone"
              >
                <app-icon [name]="presentation(notification).icon" [size]="14" />
              </span>

              <span class="notifications__body">
                <span class="notifications__head">
                  <span class="text-body-strong truncate">{{ notification.title }}</span>
                  <time class="text-xs text-subtle" [attr.datetime]="notification.createdAt">
                    {{ notification.createdAt | appRelativeTime }}
                  </time>
                </span>
                <span class="text-sm text-muted clamp-2">{{ notification.message }}</span>
              </span>

              @if (!notification.read) {
                <span
                  class="notifications__dot"
                  [attr.aria-label]="'notifications.unread' | transloco"
                ></span>
              }
            </a>
          </li>
        }
      </ul>
    }
  `,
  styleUrl: './notification-list.component.scss',
})
export class NotificationListComponent {
  readonly notifications = input.required<readonly Notification[]>();
  readonly markRead = output<Notification>();

  presentation(notification: Notification) {
    return NOTIFICATION_PRESENTATION[notification.kind];
  }
}
