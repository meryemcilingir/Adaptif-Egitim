import { ChangeDetectionStrategy, Component, computed, inject, input } from '@angular/core';
import { TranslocoPipe } from '@jsverse/transloco';

import { I18n } from '../../../core/i18n/i18n.service';
import { AppLang, LANG_LABELS } from '../../../core/i18n/i18n.config';

/**
 * TR / EN dil seçici — üst çubukta ve giriş ekranında.
 *
 * İki düğmeli bir grup: hangi dilin etkin olduğu tek bakışta görünür ve tek
 * dokunuşla değişir. Her düğmenin erişilebilir adı dilin KENDİ dilindeki adıdır
 * ("English", "Türkçe") — kullanıcı arayüzün o anki dilini anlamasa da kendi
 * dilini bulabilsin; `lang` özniteliği ekran okuyucunun doğru telaffuzunu sağlar.
 *
 * `collapsible`: dar ekranda (≤ 640px) grup, GEÇİLECEK dili gösteren tek bir
 * düğmeye iner (tema düğmesiyle aynı ölçü). Üst çubukta rol rozeti ve menü
 * düğmesiyle yer yarışını bu çözer.
 */
@Component({
  selector: 'app-language-switch',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslocoPipe],
  host: { '[class.is-collapsible]': 'collapsible()' },
  template: `
    <button
      type="button"
      class="lang__compact"
      [attr.aria-label]="labels[other()].native"
      [attr.lang]="other()"
      [title]="labels[other()].native"
      (click)="select(other())"
    >
      {{ labels[other()].short }}
    </button>

    <div class="lang" role="group" [attr.aria-label]="'common.language.label' | transloco">
      @for (lang of i18n.availableLangs; track lang) {
        <button
          type="button"
          class="lang__option"
          [class.is-active]="i18n.lang() === lang"
          [attr.aria-pressed]="i18n.lang() === lang"
          [attr.aria-label]="labels[lang].native"
          [attr.lang]="lang"
          [title]="labels[lang].native"
          (click)="select(lang)"
        >
          {{ labels[lang].short }}
        </button>
      }
    </div>
  `,
  styles: `
    :host {
      display: inline-flex;
    }

    .lang__compact {
      display: none;
      place-items: center;
      width: 32px;
      height: 32px;
      border-radius: var(--radius-md);
      color: var(--color-text-secondary);
      font-size: var(--fs-xs);
      font-weight: var(--fw-semibold);

      &:hover {
        background: var(--color-surface-muted);
        color: var(--color-text);
      }

      &:focus-visible {
        outline: none;
        box-shadow: var(--shadow-focus);
      }
    }

    @media (max-width: 640px) {
      :host(.is-collapsible) .lang {
        display: none;
      }

      :host(.is-collapsible) .lang__compact {
        display: grid;
      }
    }

    .lang {
      display: inline-flex;
      align-items: center;
      gap: 2px;
      padding: 2px;
      border: 1px solid var(--color-border);
      border-radius: var(--radius-md);
      background: var(--color-surface);
    }

    .lang__option {
      min-width: 30px;
      height: 26px;
      padding-inline: var(--space-1);
      border-radius: var(--radius-sm);
      color: var(--color-text-secondary);
      font-size: var(--fs-xs);
      font-weight: var(--fw-semibold);
      letter-spacing: 0.02em;
      transition:
        color var(--duration-fast) var(--ease-in-out),
        background-color var(--duration-fast) var(--ease-in-out);

      &:hover:not(.is-active) {
        background: var(--color-surface-muted);
        color: var(--color-text);
      }

      &:focus-visible {
        outline: none;
        box-shadow: var(--shadow-focus);
      }

      &.is-active {
        background: var(--color-primary-subtle);
        color: var(--color-primary);
      }
    }
  `,
})
export class AppLanguageSwitchComponent {
  protected readonly i18n = inject(I18n);
  /** Dar ekranda grubu tek düğmeye indirir (üst çubuk). */
  readonly collapsible = input(false);

  protected readonly labels = LANG_LABELS;
  protected readonly other = computed<AppLang>(() => (this.i18n.lang() === 'tr' ? 'en' : 'tr'));

  protected select(lang: AppLang): void {
    this.i18n.setLang(lang);
  }
}
