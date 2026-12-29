import { translate } from '@jsverse/transloco';

import type { ApiErrorCode, FieldError } from '../api/api-error';
import { activeLang } from './active-lang';
import { AppLang } from './i18n.config';
import { resolveParams } from './server-text-i18n';

/**
 * Sunucunun okunabilir `message` alanı hangi dilde yazılıyor?
 *
 * Mesaj anahtarı (`messageKey`) taşımayan eski yanıtlarda ham mesaj YALNIZCA
 * etkin dil bu dille aynıysa gösterilir; aksi hâlde hata sınıfının (`code`)
 * çevrilmiş genel mesajına düşülür. Böylece İngilizce arayüzde Türkçe bir
 * sunucu cümlesi belirmez, Türkçe arayüzde de ayrıntı kaybolmaz.
 *
 * Backend 3. aşamada İngilizce mesaj + anahtar döndürmeye geçince `'en'` olur.
 */
export const SERVER_MESSAGE_LANG: AppLang = 'tr';

interface ErrorMessageInput {
  readonly code: ApiErrorCode;
  readonly messageKey?: string;
  readonly messageParams?: Readonly<Record<string, unknown>>;
  readonly serverMessage?: string;
}

/**
 * Öncelik: 1) `errors.server.<messageKey>` çevirisi, 2) ham sunucu mesajı
 * (dil uyuyorsa), 3) `errors.codes.<code>` genel mesajı.
 */
/** Kodu tek başına anlam taşıyan hatalar: sunucu metni yerine her zaman kodun çevirisi. */
const SELF_DESCRIBING_CODES: ReadonlySet<ApiErrorCode> = new Set<ApiErrorCode>(['DEMO_DISABLED']);

export function localizeErrorMessage(input: ErrorMessageInput): string {
  const keyed = translateKey(input.messageKey, input.messageParams);
  if (keyed) return keyed;
  if (SELF_DESCRIBING_CODES.has(input.code)) return translate(`errors.codes.${input.code}`);
  if (input.serverMessage && activeLang() === SERVER_MESSAGE_LANG) return input.serverMessage;
  return translate(`errors.codes.${input.code}`);
}

export function localizeFieldErrors(errors: readonly FieldError[]): readonly FieldError[] {
  return errors.map((error) => {
    const keyed = translateKey(error.messageKey, error.messageParams);
    if (keyed) return { ...error, message: keyed };
    if (activeLang() === SERVER_MESSAGE_LANG) return error;
    return { ...error, message: translate('errors.codes.VALIDATION_FIELD') };
  });
}

/**
 * `messageKey` tam bir çeviri anahtarıdır (`server.errors.…`, bkz. `core/api/server-text.ts`);
 * eski kısa anahtarlar `errors.server.<anahtar>` altında aranır. Parametreler de kod olabilir.
 */
function translateKey(
  key: string | undefined,
  params: Readonly<Record<string, unknown>> | undefined,
): string | null {
  if (!key) return null;
  const resolved = resolveParams(params);
  for (const fullKey of [key, `errors.server.${key}`]) {
    const value = translate(fullKey, resolved);
    if (value && value !== fullKey) return value;
  }
  return null;
}
