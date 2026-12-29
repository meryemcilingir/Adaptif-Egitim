import { formatDate as ngFormatDate, formatNumber, registerLocaleData } from '@angular/common';
import localeTr from '@angular/common/locales/tr';

/**
 * Etkin dile göre tarih / sayı / yüzde biçimlendirme.
 *
 * Angular'ın `DatePipe`/`DecimalPipe`'ı `LOCALE_ID`'yi açılışta bir kez okur;
 * dil çalışma zamanında değişince eski biçimde kalırlardı. Bu fonksiyonlar yerel
 * ayarı PARAMETRE olarak alır; `appDate` / `appNumber` / `appPercent` pipe'ları
 * ve `I18n.locale()` signal'ı ile birlikte kullanılır.
 *
 * Biçim dizgeleri Angular'ın `DatePipe` sözdizimidir (`dd MMM yyyy HH:mm`).
 * `en-US` için yerel veri Angular'da hazırdır; `tr-TR` burada kaydedilir.
 */
registerLocaleData(localeTr, 'tr-TR');

export type DateInput = string | number | Date | null | undefined;

export function formatDateIn(value: DateInput, format: string, locale: string): string {
  if (value === null || value === undefined || value === '') return '';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return ngFormatDate(date, format, locale);
}

/** `digits`: Angular `DecimalPipe` biçimi (`1.0-1` → en az 0, en çok 1 ondalık). */
export function formatNumberIn(
  value: number | null | undefined,
  locale: string,
  digits?: string,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return formatNumber(value, locale, digits);
}

/**
 * Yüzde. `value` zaten 0–100 ölçeğindedir (uygulamadaki skorlar böyle tutulur).
 *
 * Türkçede işaret sayının önüne gelir (`%85`), İngilizcede arkasına (`85%`) —
 * `Intl.NumberFormat` bunu yerel ayara göre kendisi yapar.
 */
export function formatPercentIn(
  value: number | null | undefined,
  locale: string,
  maxFractionDigits = 0,
): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '';
  return new Intl.NumberFormat(locale, {
    style: 'percent',
    maximumFractionDigits: maxFractionDigits,
  }).format(value / 100);
}
