import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n.service';
import { DateInput, formatDateIn, formatNumberIn, formatPercentIn } from '../utils/locale-format';

/*
 * Dile duyarlı biçimlendirme pipe'ları.
 *
 * `pure: false` bilinçlidir: pipe girdisi aynı kalsa da dil değişince sonuç
 * değişmelidir. `transform` içinde okunan `I18n.locale()` signal'ı şablonun
 * reaktif bağlamına kaydolur; zoneless uygulamada dil değişimi ilgili görünümü
 * yeniden çizdirir. Hesaplama ucuzdur (Intl önbellekli), değişim tespitini
 * yavaşlatmaz.
 */

/** `{{ value | appDate: 'dd MMM yyyy HH:mm' }}` — Angular `DatePipe` biçim sözdizimi. */
@Pipe({ name: 'appDate', pure: false })
export class AppDatePipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: DateInput, format = 'mediumDate'): string {
    return formatDateIn(value, format, this.i18n.locale());
  }
}

/** `{{ value | appNumber: '1.0-1' }}` */
@Pipe({ name: 'appNumber', pure: false })
export class AppNumberPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: number | null | undefined, digits?: string): string {
    return formatNumberIn(value, this.i18n.locale(), digits);
  }
}

/** `{{ 85 | appPercent }}` → `85%` / `%85`. Girdi 0–100 ölçeğindedir. */
@Pipe({ name: 'appPercent', pure: false })
export class AppPercentPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(value: number | null | undefined, maxFractionDigits = 0): string {
    return formatPercentIn(value, this.i18n.locale(), maxFractionDigits);
  }
}
