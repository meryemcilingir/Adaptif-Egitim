import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { AppIconName } from '../../icons/app-icons';
import { RelativeTimePipe } from '../../pipes/relative-time.pipe';
import { AppIconComponent } from '../app-icon/app-icon.component';
import { AppLabelPipe } from '../../pipes/app-label.pipe';

export type TimelineTone = 'neutral' | 'info' | 'success' | 'warning' | 'danger' | 'primary';

export interface TimelineItem {
  readonly id: string;
  readonly title: string;
  readonly description: string;
  readonly at: string;
  readonly icon: AppIconName;
  readonly tone: TimelineTone;
  readonly actor?: string;
}

/** Dikey zaman çizelgesi — son işlemler ve denetim geçmişinde kullanılır. */
@Component({
  selector: 'app-timeline',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [AppLabelPipe, AppIconComponent, RelativeTimePipe, TranslocoPipe],
  template: `
    <ol class="timeline">
      @for (item of items(); track item.id) {
        <li class="timeline__item">
          <span class="timeline__marker" [class]="'timeline__marker--' + item.tone">
            <app-icon [name]="item.icon" [size]="13" />
          </span>

          <div class="timeline__content">
            <div class="timeline__head">
              <span class="text-body-strong truncate">{{ item.title | appLabel }}</span>
              <time class="text-xs text-subtle" [attr.datetime]="item.at">
                {{ item.at | appRelativeTime }}
              </time>
            </div>

            @if (item.description) {
              <p class="text-sm text-muted">{{ item.description | appLabel }}</p>
            }
            @if (item.actor) {
              <p class="text-xs text-subtle">{{ item.actor | appLabel }}</p>
            }
          </div>
        </li>
      }
    </ol>

    @if (items().length === 0) {
      <p class="timeline__empty text-sm text-muted">
        {{ emptyMessage() ?? ('timeline.empty' | transloco) }}
      </p>
    }
  `,
  styleUrl: './app-timeline.component.scss',
})
export class AppTimelineComponent {
  readonly items = input.required<readonly TimelineItem[]>();
  readonly emptyMessage = input<string | null>(null);
  readonly itemSelect = output<TimelineItem>();
}
