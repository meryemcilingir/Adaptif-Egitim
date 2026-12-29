import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n.service';

/** Çeviri anahtarı biçimi: `kapsam.grup.ad` (boşluksuz, en az bir nokta). */
const KEY_PATTERN = /^[a-z][\w-]*(\.[\w:-]+)+$/;

/**
 * Metin YA DA çeviri anahtarı kabul eden etiketler için.
 *
 * Ortak bileşenler (tablo başlığı, filtre, seçenek, sekme, kart başlığı…) hem
 * veriden gelen düz metni (ders adı) hem de ekranın verdiği sabit etiketi alır.
 * Sabit etiketler TS tarafında anahtar olarak tanımlanır (`'courses.columns.code'`);
 * bu pipe anahtarı etkin dile çevirir, karşılığı yoksa metni olduğu gibi bırakır.
 * Böylece sütun tanımı gibi bir kez kurulan diziler de dil değişince güncellenir.
 *
 * Saf değildir: dil ya da kapsam dosyası değişince yeniden değerlendirilir.
 */
@Pipe({ name: 'appLabel', pure: false })
export class AppLabelPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: string | null | undefined): string {
    if (!value) return value ?? '';
    return KEY_PATTERN.test(value) && this.i18n.has(value) ? this.i18n.t(value) : value;
  }
}

/** Aynı kural, TS içinde (ör. `computed()` ile birleştirilen metinler). */
export function labelOf(i18n: I18n, value: string): string {
  return KEY_PATTERN.test(value) && i18n.has(value) ? i18n.t(value) : value;
}
