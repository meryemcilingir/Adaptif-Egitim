import { DOCUMENT, Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { Observable, firstValueFrom, forkJoin, map } from 'rxjs';

import { STORAGE_ADAPTER, STORAGE_KEYS } from '../storage/storage.token';
import { TranslationParams, activeLang, activeLocale, translationsVersion } from './active-lang';
import { AVAILABLE_LANGS, AppLang, detectInitialLang } from './i18n.config';
import { useClientTranslator } from '../api/server-text';
import { translateRef } from './server-text-i18n';

/**
 * Uygulamanın dil durumu — Transloco'nun üzerinde ince bir signal katmanı.
 *
 * Neden ayrı bir servis:
 *   · Zoneless uygulamada `computed()` içindeki çeviri, dil DEĞİŞTİĞİNDE ve
 *     kapsamlı bir çeviri dosyası YÜKLENDİĞİNDE yeniden hesaplanmalıdır.
 *     `t()` bu iki olayı izleyen bir signal okur; böylece TS tarafında üretilen
 *     etiketler (menü, kırılım, tablo sütunları) şablondaki pipe kadar reaktiftir.
 *   · Dil değişimi önce yeni dilin kök çevirisini yükler, SONRA etkin dili
 *     değiştirir: ekran bir an bile anahtar adlarıyla boyanmaz.
 *   · Seçim saklanır ve `<html lang>` güncellenir (ekran okuyucu, tireleme, yazım
 *     denetimi doğru dili kullansın).
 */
@Injectable({ providedIn: 'root' })
export class I18n {
  private readonly transloco = inject(TranslocoService);
  private readonly storage = inject(STORAGE_ADAPTER);
  private readonly document = inject(DOCUMENT);

  /** Modül düzeyindeki `activeLang` signal'ı; servis onun tek yazarıdır. */
  private readonly langState = activeLang;
  /** Her başarılı çeviri yüklemesinde artar; `t()` okuyan computed'lar yeniden çalışır. */
  private readonly loadVersion = translationsVersion;

  readonly lang = this.langState.asReadonly();
  readonly locale = activeLocale;
  readonly availableLangs = AVAILABLE_LANGS;

  /** Şimdiye kadar yüklenen özellik kapsamları — dil değişince bunlar da önceden yüklenir. */
  private readonly loadedScopes = new Set<string>();

  constructor() {
    this.langState.set(this.resolveInitialLang());
    this.transloco.events$.subscribe((event) => {
      if (event.type !== 'translationLoadSuccess') return;
      const scope = event.payload.scope;
      if (scope) this.loadedScopes.add(scope);
      this.loadVersion.update((value) => value + 1);
    });
  }

  /** Uygulama açılışında bir kez çağrılır: ilk dilin kök çevirisi hazır olmadan ekran çizilmez. */
  init(): Promise<void> {
    // Tarayıcıda çağrılan ortak kuralların `tx()` metinleri doğrudan etkin dilde döner.
    useClientTranslator(translateRef);
    const lang = this.langState();
    this.transloco.setActiveLang(lang);
    this.applyDocumentLang(lang);
    return firstValueFrom(this.loadRoot(lang)).then(() => undefined);
  }

  setLang(lang: AppLang): void {
    if (lang === this.langState()) return;

    this.storage.set(STORAGE_KEYS.language, lang);
    this.loadRoot(lang).subscribe({
      next: () => this.activate(lang),
      // Dosya yüklenemezse de dil değişir; Transloco eksik metinler için anahtarı gösterir.
      error: () => this.activate(lang),
    });
  }

  toggle(): void {
    this.setLang(this.langState() === 'tr' ? 'en' : 'tr');
  }

  /**
   * Reaktif çeviri. `computed()` / şablon içinde çağrıldığında dil değişince ve
   * çeviri dosyası yüklenince yeniden değerlendirilir.
   *
   * Kapsamlı anahtarlar `kapsam.anahtar` biçiminde verilir (ör. `auth.login.title`);
   * kapsam dosyası henüz yüklenmediyse anahtarın kendisi döner ve yüklenince
   * değer güncellenir.
   */
  t(key: string, params?: TranslationParams): string {
    this.langState();
    this.loadVersion();
    return this.transloco.translate(key, params);
  }

  /** Anahtarın etkin dilde bir karşılığı var mı? (ör. sunucu hata anahtarları için) */
  has(key: string): boolean {
    this.langState();
    this.loadVersion();
    const value = this.transloco.getTranslation(this.transloco.getActiveLang())[key];
    return typeof value === 'string' && value.length > 0;
  }

  /** Kök çeviri + açık ekranların kapsamları; hepsi gelmeden dil değişmez (anahtar görünmesin). */
  private loadRoot(lang: AppLang): Observable<unknown> {
    const requests = [lang, ...[...this.loadedScopes].map((scope) => `${scope}/${lang}`)].map(
      (path) => this.transloco.load(path),
    );
    return forkJoin(requests).pipe(map(() => undefined));
  }

  private activate(lang: AppLang): void {
    this.transloco.setActiveLang(lang);
    this.langState.set(lang);
    this.applyDocumentLang(lang);
  }

  private applyDocumentLang(lang: AppLang): void {
    this.document.documentElement.setAttribute('lang', lang);
  }

  private resolveInitialLang(): AppLang {
    const stored = this.storage.get<unknown>(STORAGE_KEYS.language);
    const navigator = this.document.defaultView?.navigator;
    const languages = navigator?.languages?.length
      ? navigator.languages
      : navigator?.language
        ? [navigator.language]
        : [];
    return detectInitialLang(stored, languages);
  }
}
