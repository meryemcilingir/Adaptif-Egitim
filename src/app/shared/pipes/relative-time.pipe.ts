import { Pipe, PipeTransform, inject } from '@angular/core';

import { I18n } from '../../core/i18n/i18n.service';
import { CLOCK } from '../../core/platform/platform.tokens';

const UNITS: readonly (readonly [Intl.RelativeTimeFormatUnit, number])[] = [
  ['year', 31_536_000_000],
  ['month', 2_592_000_000],
  ['week', 604_800_000],
  ['day', 86_400_000],
  ['hour', 3_600_000],
  ['minute', 60_000],
];

/**
 * "3 gün önce" / "3 days ago" biçiminde göreli zaman — etkin dilde.
 * Dil değişince yeniden hesaplansın diye saf değildir (bkz. locale-format.pipes.ts).
 */
@Pipe({ name: 'appRelativeTime', pure: false })
export class RelativeTimePipe implements PipeTransform {
  private readonly clock = inject(CLOCK);
  private readonly i18n = inject(I18n);
  private formatter: Intl.RelativeTimeFormat | null = null;
  private formatterLocale = '';

  transform(value: string | number | Date | null | undefined): string {
    if (value === null || value === undefined) return '—';

    const timestamp = value instanceof Date ? value.getTime() : Date.parse(String(value));
    if (Number.isNaN(timestamp)) return '—';

    const diff = timestamp - this.clock.now();
    const absolute = Math.abs(diff);

    if (absolute < 45_000) return this.i18n.t('time.justNow');

    const [unit, size] = UNITS.find(([, ms]) => absolute >= ms) ?? UNITS[UNITS.length - 1]!;
    return this.formatterFor(this.i18n.locale()).format(Math.round(diff / size), unit);
  }

  private formatterFor(locale: string): Intl.RelativeTimeFormat {
    if (!this.formatter || this.formatterLocale !== locale) {
      this.formatter = new Intl.RelativeTimeFormat(locale, { numeric: 'auto' });
      this.formatterLocale = locale;
    }
    return this.formatter;
  }
}
