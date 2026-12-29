import { t } from '../../core/i18n/active-lang';

/**
 * Backend ile ortak kural fonksiyonlarının (sınav doğrulaması vb.) ürettiği
 * sorunların etkin dildeki metni.
 *
 * Kural fonksiyonları Angular'a bağımlı olamaz; Türkçe `message` alanını sunucu
 * için korur, yanına dilden bağımsız `code` + `params` koyar. Arayüz metni
 * buradan alır. Zorluk gibi enum parametreleri de etkin dile çevrilir.
 */
export function examIssueText(issue: {
  readonly code: string;
  readonly params?: Readonly<Record<string, string | number>>;
}): string {
  const params: Record<string, string | number> = { ...(issue.params ?? {}) };
  if (typeof params['difficulty'] === 'string') {
    params['difficulty'] = t(`enums.difficulty.${params['difficulty']}`);
  }
  return t(`exams.rules.${issue.code}`, params);
}
