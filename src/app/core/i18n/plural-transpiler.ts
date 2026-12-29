import { Injectable } from '@angular/core';
import { DefaultTranspiler, TranspileParams } from '@jsverse/transloco';

import { activeLocale } from './active-lang';

/**
 * Çoğul biçimi destekleyen çevirmen.
 *
 * İngilizcede "1 course / 2 courses" ayrımı gerekir; Türkçede sayıdan sonra ad
 * tekil kalır ("2 ders"), bu yüzden Türkçe metinler düz `{{count}}` kullanır.
 * İngilizce metinlerde ICU'nun çoğul sözdiziminin küçük bir alt kümesi kabul edilir:
 *
 *   "{count, plural, =0 {No courses} one {# course} other {# courses}}"
 *
 * `#` biçimlendirilmiş sayıyla, dal `Intl.PluralRules` ile seçilir. Tam bir
 * MessageFormat derleyicisi bilinçli olarak kullanılmaz: etiket pipe'ları saf
 * olmadığı için her değişim tespitinde çalışır; burada yalnızca `, plural,`
 * içeren metinlere tek bir düzenli ifade uygulanır. Ardından olağan `{{param}}`
 * yerleştirmesi yapılır.
 */
const PLURAL_BLOCK =
  /\{\s*(\w+)\s*,\s*plural\s*,((?:\s*(?:=\d+|zero|one|two|few|many|other)\s*\{[^{}]*\})+)\s*\}/g;
const BRANCH = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

const rulesCache = new Map<string, Intl.PluralRules>();
const numberCache = new Map<string, Intl.NumberFormat>();

export function applyPlurals(
  value: string,
  params: Readonly<Record<string, unknown>>,
  locale: string,
): string {
  if (!value.includes('plural')) return value;
  return value.replace(PLURAL_BLOCK, (block, name: string, body: string) => {
    const count = Number(params[name]);
    if (!Number.isFinite(count)) return block;

    const branches = new Map<string, string>();
    for (const [, selector, text] of body.matchAll(BRANCH)) branches.set(selector!, text!);

    let rules = rulesCache.get(locale);
    if (!rules) rulesCache.set(locale, (rules = new Intl.PluralRules(locale)));
    let numbers = numberCache.get(locale);
    if (!numbers) numberCache.set(locale, (numbers = new Intl.NumberFormat(locale)));

    const chosen =
      branches.get(`=${count}`) ?? branches.get(rules.select(count)) ?? branches.get('other') ?? '';
    return chosen.replace(/#/g, numbers.format(count));
  });
}

@Injectable()
export class PluralTranspiler extends DefaultTranspiler {
  override transpile(params: TranspileParams): unknown {
    const value = params.value;
    if (typeof value === 'string' && value.includes('plural')) {
      return super.transpile({
        ...params,
        value: applyPlurals(
          value,
          (params.params ?? {}) as Record<string, unknown>,
          activeLocale(),
        ),
      });
    }
    return super.transpile(params);
  }
}
