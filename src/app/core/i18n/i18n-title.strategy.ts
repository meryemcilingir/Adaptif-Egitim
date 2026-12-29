import { Injectable, effect, inject, signal } from '@angular/core';
import { Title } from '@angular/platform-browser';
import { RouterStateSnapshot, TitleStrategy } from '@angular/router';

import { I18n } from './i18n.service';

/**
 * Sekme başlığı — rota `title` alanı bir ÇEVİRİ ANAHTARIDIR (`routes.courses`).
 *
 * Başlık `<sayfa> · <marka>` biçiminde kurulur ve dil değişince, sayfa
 * değişmeden yeniden yazılır. Anahtarın karşılığı yoksa (ör. bir rota düz metin
 * başlık taşıyorsa) metin olduğu gibi kullanılır.
 */
@Injectable()
export class I18nTitleStrategy extends TitleStrategy {
  private readonly title = inject(Title);
  private readonly i18n = inject(I18n);
  private readonly routeTitle = signal<string | undefined>(undefined);

  constructor() {
    super();
    effect(() => {
      const key = this.routeTitle();
      const brand = this.i18n.t('app.brand');
      this.title.setTitle(
        key ? `${this.i18n.t(key)} · ${brand}` : this.i18n.t('app.documentTitle'),
      );
    });
  }

  override updateTitle(snapshot: RouterStateSnapshot): void {
    this.routeTitle.set(this.buildTitle(snapshot));
  }
}
