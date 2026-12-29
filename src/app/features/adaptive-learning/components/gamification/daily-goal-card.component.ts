import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { TranslocoPipe, provideTranslocoScope } from '@jsverse/transloco';

import { AppIconComponent } from '../../../../shared/components/app-icon/app-icon.component';
import { AppProgressBarComponent } from '../../../../shared/components/app-progress-bar/app-progress-bar.component';
import { DailyGoal, DailyGoalTask } from '../../models/dashboard.model';

/**
 * Bugünün hedefi.
 *
 * Hedef dakika, öğrenme yolundaki sıradaki adımların toplam süresinden gelir —
 * sabit bir sayı dayatılmaz. Görev listesi boşsa kullanıcıya ne yapacağı söylenir.
 */
@Component({
  selector: 'app-daily-goal-card',
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideTranslocoScope('learning')],
  imports: [TranslocoPipe, AppIconComponent, AppProgressBarComponent],
  template: `
    @let data = goal();

    <div class="goal__head">
      <div>
        <p class="goal__value tabular">
          {{ data.completedMinutes
          }}<span class="goal__unit">{{
            'learning.goal.of' | transloco: { targetMinutes: data.targetMinutes }
          }}</span>
        </p>
        <p class="text-xs text-subtle">
          {{ 'learning.goal.completedToday' | transloco: { completedTasks: data.completedTasks } }}
        </p>
      </div>
      @if (isReached()) {
        <span class="goal__badge">
          <app-icon name="circle-check-big" [size]="14" />
          {{ 'learning.goal.done' | transloco }}
        </span>
      }
    </div>

    <app-progress-bar
      [value]="data.completedMinutes"
      [max]="data.targetMinutes"
      [tone]="isReached() ? 'success' : 'primary'"
      [label]="'learning.goal.label' | transloco"
    />

    @if (data.tasks.length === 0) {
      <p class="text-sm text-subtle">
        {{ 'learning.goal.empty' | transloco }}
      </p>
    } @else {
      <ul class="goal__tasks">
        @for (task of data.tasks; track task.contentId) {
          <li>
            <button
              type="button"
              class="goal__task"
              [class.is-done]="task.completed"
              (click)="taskSelect.emit(task)"
            >
              <app-icon [name]="task.completed ? 'circle-check-big' : task.icon" [size]="16" />
              <span class="goal__task-title text-sm">{{ task.title }}</span>
              <span class="text-xs text-subtle">{{
                'common.minutes' | transloco: { n: task.estimatedDurationMinutes }
              }}</span>
            </button>
          </li>
        }
      </ul>
    }
  `,
  styleUrl: './daily-goal-card.component.scss',
})
export class DailyGoalCardComponent {
  readonly goal = input.required<DailyGoal>();
  readonly taskSelect = output<DailyGoalTask>();

  readonly isReached = computed(() => {
    const goal = this.goal();
    return goal.targetMinutes > 0 && goal.completedMinutes >= goal.targetMinutes;
  });
}
