/**
 * Dil yapılandırması — Angular'a bağımlı olmayan sabitler ve saf yardımcılar.
 *
 * Desteklenen diller `en` ve `tr`. Kullanıcı bir seçim yapmadıysa tarayıcı dili
 * Türkçe ise `tr`, değilse `en` açılır. Seçim `localStorage`'da saklanır
 * (`STORAGE_KEYS.language`); aynı anahtar `index.html`'deki önyükleme betiği
 * tarafından da okunur — ikisi birlikte değiştirilmelidir.
 */
export const AVAILABLE_LANGS = ['en', 'tr'] as const;

export type AppLang = (typeof AVAILABLE_LANGS)[number];

export const FALLBACK_LANG: AppLang = 'en';

/** Tarih/sayı biçimlendirmesinde kullanılan BCP 47 yerel ayarları. */
export const LANG_LOCALES: Readonly<Record<AppLang, string>> = {
  en: 'en-US',
  tr: 'tr-TR',
};

/** Dil düğmesinde gösterilen kısa ad ve erişilebilir tam ad (kendi dilinde). */
export const LANG_LABELS: Readonly<Record<AppLang, { short: string; native: string }>> = {
  en: { short: 'EN', native: 'English' },
  tr: { short: 'TR', native: 'Türkçe' },
};

export function isAppLang(value: unknown): value is AppLang {
  return typeof value === 'string' && (AVAILABLE_LANGS as readonly string[]).includes(value);
}

/**
 * İlk açılış dili: kayıtlı seçim → tarayıcı dili Türkçe ise `tr` → `en`.
 *
 * `navigator.languages` listesinin yalnızca İLK (tercih edilen) dili belirleyicidir;
 * listede bir yerde Türkçe geçmesi yeterli sayılmaz.
 */
export function detectInitialLang(stored: unknown, browserLanguages: readonly string[]): AppLang {
  if (isAppLang(stored)) return stored;
  const preferred = (browserLanguages[0] ?? '').toLowerCase();
  return preferred === 'tr' || preferred.startsWith('tr-') ? 'tr' : 'en';
}
