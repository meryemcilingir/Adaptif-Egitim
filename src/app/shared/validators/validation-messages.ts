import { ValidationErrors } from '@angular/forms';

import { TranslationParams, t } from '../../core/i18n/active-lang';

/**
 * Doğrulama mesajları TEK yerde çözülür (etkin dilde).
 * `AppFormField` bu fonksiyonu kullandığı için ekranlarda mesaj metni tekrarlanmaz.
 */
/**
 * Doğrulama anahtarı → çeviri anahtarı (`validation.*`) ve parametreleri.
 * Metinler `public/i18n/<dil>.json` içindedir; burada yalnızca eşleme durur.
 */
type MessageResolver = (error: unknown) => {
  readonly key: string;
  readonly params?: TranslationParams;
};

const MESSAGES: Readonly<Record<string, MessageResolver>> = {
  required: () => ({ key: 'validation.required' }),
  email: () => ({ key: 'validation.email' }),
  minlength: (error) => ({
    key: 'validation.minlength',
    params: { min: (error as { requiredLength: number }).requiredLength },
  }),
  maxlength: (error) => ({
    key: 'validation.maxlength',
    params: { max: (error as { requiredLength: number }).requiredLength },
  }),
  min: (error) => ({ key: 'validation.min', params: { min: (error as { min: number }).min } }),
  max: (error) => ({ key: 'validation.max', params: { max: (error as { max: number }).max } }),
  pattern: () => ({ key: 'validation.pattern' }),

  /* Domaine özel doğrulamalar */
  prerequisiteCycle: (error) => ({
    key: 'validation.prerequisiteCycle',
    params: { path: (error as { path: string }).path },
  }),
  duplicateOutcomeCode: () => ({ key: 'validation.duplicateOutcomeCode' }),
  rubricLevelsNotMonotonic: () => ({ key: 'validation.rubricLevelsNotMonotonic' }),
  passingScoreTooHigh: (error) => ({
    key: 'validation.passingScoreTooHigh',
    params: { max: (error as { maxScore: number }).maxScore },
  }),
  blueprintTotalMismatch: (error) => {
    const { expected, actual } = error as { expected: number; actual: number };
    return { key: 'validation.blueprintTotalMismatch', params: { expected, actual } };
  },
  reasonRequired: () => ({ key: 'validation.reasonRequired' }),
  dateRangeInvalid: () => ({ key: 'validation.dateRangeInvalid' }),
  httpUrl: () => ({ key: 'validation.httpUrl' }),
  maxTags: (error) => ({
    key: 'validation.maxTags',
    params: { max: (error as { max: number }).max },
  }),
  tagTooLong: (error) => ({
    key: 'validation.tagTooLong',
    params: { max: (error as { max: number }).max },
  }),
};

/** İlk hatayı okunabilir mesaja çevirir; sıralama `MESSAGES` anahtar sırasına bağlı değildir. */
export function resolveValidationMessage(errors: ValidationErrors | null): string | null {
  if (!errors) return null;

  const [key, value] = Object.entries(errors)[0] ?? [];
  if (!key) return null;

  // Sunucudan gelen alan hatası doğrudan mesaj taşır.
  if (key === 'server' && typeof value === 'string') return value;

  const resolved = MESSAGES[key]?.(value);
  return resolved ? t(resolved.key, resolved.params) : t('validation.fallback');
}
