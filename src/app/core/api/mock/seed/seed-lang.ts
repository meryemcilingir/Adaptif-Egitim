/**
 * Demo verisinin dili — `SEED_LANG=en|tr` (varsayılan `tr`).
 *
 * Seed iki dilde de AYNI kayıtları üretir: kimlikler, ilişkiler, sayılar ve
 * demo giriş adresleri değişmez; yalnızca insanların okuduğu metin (adlar,
 * ünvanlar, ders ve kazanım adları, soru metinleri, bildirimler…) seçilen
 * dilde yazılır. Böylece İngilizce demo, Türkçe demoyla birebir aynı akışları
 * gösterir.
 */
export type SeedLang = 'tr' | 'en';

export const SEED_LANGS: readonly SeedLang[] = ['tr', 'en'];

export const DEFAULT_SEED_LANG: SeedLang = 'tr';

/**
 * Ortam değişkenini okur. Boş değer varsayılan dili verir; tanınmayan bir
 * değer HATA verir — yanlış yazılmış bir değerin sessizce Türkçe veri
 * yüklemesi, canlı demoda fark edilmeden kalırdı.
 */
export function parseSeedLang(value: string | undefined | null): SeedLang {
  const normalized = (value ?? '').trim().toLowerCase();
  if (normalized === '') return DEFAULT_SEED_LANG;
  if ((SEED_LANGS as readonly string[]).includes(normalized)) return normalized as SeedLang;
  throw new Error(`SEED_LANG must be one of: ${SEED_LANGS.join(', ')} (got "${value}").`);
}
