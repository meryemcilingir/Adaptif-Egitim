import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n.service';

/** Alt alanı olan tablolar (soru türünün adı `questionType.<tür>.label` altında). */
const NESTED_FIELD: Readonly<Record<string, string>> = { questionType: 'label' };

/**
 * Ham enum değerini etkin dile çevirir: `{{ question.type | appEnum: 'questionType' }}`.
 *
 * Sunucu bazı görünümlerde hazır Türkçe etiket (`typeLabel`) gönderir; ham değer
 * de geliyorsa arayüz etiketi buradan üretir, dil değişimine uyar.
 */
@Pipe({ name: 'appEnum', pure: false })
export class AppEnumPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: string | null | undefined, table: string): string {
    if (!value) return '';
    const field = NESTED_FIELD[table];
    return this.i18n.t(`enums.${table}.${value}${field ? `.${field}` : ''}`);
  }
}
