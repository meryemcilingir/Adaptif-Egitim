import { computed, signal } from '@angular/core';
import { translate } from '@jsverse/transloco';

import { AppLang, FALLBACK_LANG, LANG_LOCALES } from './i18n.config';

/**
 * Etkin dilin TEK kaynağı — modül düzeyinde bir signal.
 *
 * Yalnızca `I18n` servisi yazar. Enjeksiyon bağlamı olmayan saf yardımcılar
 * (grafik etiketleri, tarih aralığı metinleri) yerel ayarı buradan okur;
 * bir `computed()` içinde çağrıldıklarında dil değişince yeniden hesaplanırlar.
 */
/** Çeviri parametreleri (`{{count}}` gibi yer tutucuların değerleri). */
export type TranslationParams = Readonly<Record<string, unknown>>;

export const activeLang = signal<AppLang>(FALLBACK_LANG);

export const activeLocale = computed(() => LANG_LOCALES[activeLang()]);

/** Her başarılı çeviri dosyası yüklemesinde artar (kapsamlı dosyalar sonradan gelir). */
export const translationsVersion = signal(0);

/**
 * Enjeksiyon bağlamı gerektirmeyen reaktif çeviri — `I18n.t()` ile aynı davranış.
 *
 * Saf yardımcılar (grafik teması, tablo sütun tanımı üreten fonksiyonlar) için.
 * Transloco açılışta kurulduğundan, uygulama çalışırken her yerden güvenle çağrılabilir.
 */
export function t(key: string, params?: TranslationParams): string {
  activeLang();
  translationsVersion();
  return translate(key, params);
}
