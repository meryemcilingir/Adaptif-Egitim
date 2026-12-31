import { LIST_SEPARATOR, type TextRef } from '../../server-text';

/**
 * Seed sırasında sunucu metinlerini (`tx()`) bir çeviri tablosundan üretir.
 *
 * Seed'in bir kısmı uygulamanın kendi kurallarıyla üretilir (ör. öneri motoru
 * gerekçeleri) ve bu kurallar metni `tx()` ile yazar. Sunucuda `tx()` Türkçe
 * yedeği taşır; `SEED_LANG=en` ile üretilen kayıtların İngilizce olması için
 * seed, `public/i18n/en.json` tablosundan çalışan bir çevirmen kurar
 * (`useClientTranslator`). Bu dosya yalnızca seed içindir; arayüz Transloco'yu
 * kullanır.
 *
 * Desteklenen biçim, çeviri dosyalarında kullanılanla aynıdır:
 * `{{ad}}` yer tutucuları ve `{n, plural, one {…} other {…}}` çoğul blokları.
 */
export type TranslationTable = Readonly<Record<string, unknown>>;

export function tableTranslator(
  table: TranslationTable,
  locale: string,
): (ref: TextRef) => string | null {
  return (ref) => render(ref, table, locale);
}

function render(ref: TextRef, table: TranslationTable, locale: string): string | null {
  if (ref.items) {
    return ref.items
      .map((item) => (typeof item === 'object' ? (render(item, table, locale) ?? '') : String(item)))
      .join(ref.separator ?? LIST_SEPARATOR);
  }
  const template = lookup(table, ref.code);
  if (typeof template !== 'string') return null;

  const params: Record<string, string | number> = {};
  for (const [name, value] of Object.entries(ref.params ?? {})) {
    if (typeof value === 'object' && value !== null) {
      const text = render(value, table, locale) ?? '';
      params[name] = value.lower ? text.toLocaleLowerCase(locale) : text;
    } else {
      params[name] = value;
    }
  }
  return format(template, params, locale);
}

function lookup(table: TranslationTable, code: string): unknown {
  let node: unknown = table;
  for (const part of code.split('.')) {
    if (node === null || typeof node !== 'object') return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node;
}

const PLURAL_BLOCK = /\{\s*(\w+)\s*,\s*plural\s*,((?:[^{}]|\{[^{}]*\})*)\}/g;
const PLURAL_OPTION = /(=\d+|zero|one|two|few|many|other)\s*\{([^{}]*)\}/g;

export function format(
  template: string,
  params: Readonly<Record<string, string | number>>,
  locale: string,
): string {
  const rules = new Intl.PluralRules(locale);
  const withPlurals = template.replace(PLURAL_BLOCK, (_match, name: string, body: string) => {
    const count = Number(params[name] ?? 0);
    const options = new Map<string, string>();
    for (const [, key, text] of body.matchAll(PLURAL_OPTION)) options.set(key!, text!);
    const chosen = options.get(`=${count}`) ?? options.get(rules.select(count)) ?? options.get('other') ?? '';
    return chosen.replaceAll('#', String(count));
  });
  return withPlurals.replace(/\{\{\s*([\w.]+)\s*\}\}/g, (_match, name: string) =>
    String(params[name] ?? ''),
  );
}
