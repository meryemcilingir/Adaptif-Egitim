import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n.service';

/**
 * Dakika ya da saniye değerini okunabilir süreye çevirir.
 * Sınav sayacı için `mm:ss` biçimi de desteklenir. Birim kısaltmaları etkin dildedir
 * (`45 dk` / `45 min`); bu yüzden saf değildir.
 */
@Pipe({ name: 'appDuration', pure: false })
export class DurationPipe implements PipeTransform {
  private readonly i18n = inject(I18n);

  transform(
    value: number | null | undefined,
    unit: 'minutes' | 'seconds' = 'minutes',
    format: 'text' | 'clock' = 'text',
  ): string {
    if (value === null || value === undefined || Number.isNaN(value)) return '—';

    const totalSeconds = unit === 'minutes' ? Math.round(value * 60) : Math.round(value);
    if (totalSeconds < 0)
      return format === 'clock' ? '00:00' : this.i18n.t('time.minutes', { n: 0 });

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;

    if (format === 'clock') {
      const parts = hours > 0 ? [hours, minutes, seconds] : [minutes, seconds];
      return parts.map((part) => String(part).padStart(2, '0')).join(':');
    }

    const h = this.i18n.t('time.hours', { n: hours });
    const m = this.i18n.t('time.minutes', { n: minutes });
    if (hours > 0) return minutes > 0 ? `${h} ${m}` : h;
    if (minutes > 0) return m;
    return this.i18n.t('time.seconds', { n: seconds });
  }
}
