import { translate } from '@jsverse/transloco';

import { LIST_SEPARATOR, type TextParam, type TextRef, type TextRefs } from '../api/server-text';
import { activeLocale, t } from './active-lang';

/**
 * Sunucu metinlerinin (`core/api/server-text.ts`) etkin dildeki karşılığı.
 *
 * Yanıttaki nesne `text: { label: { code, params } }` taşıyorsa `label` alanı
 * okunduğunda koddan çevrilir. Çeviri yoksa sunucunun Türkçe yedeği gösterilir —
 * CI'daki anahtar denetimi (`scripts/check-i18n.mjs`) bunun olmamasını sağlar.
 */

/** Kodun etkin dildeki metni; anahtar yoksa `null`. Reaktiftir (dil değişince yeniden okunur). */
export function translateRef(ref: TextRef): string | null {
  if (ref.items) return ref.items.map(paramText).join(ref.separator ?? LIST_SEPARATOR);
  const value = t(ref.code, resolveParams(ref.params));
  return value && value !== ref.code ? value : null;
}

/** Parametrelerin kendileri de kod olabilir (enum etiketi, varlık adı): onlar da çevrilir. */
export function resolveParams(
  params: Readonly<Record<string, unknown>> | undefined,
): Record<string, unknown> | undefined {
  if (!params) return undefined;
  const out: Record<string, unknown> = {};
  for (const [name, value] of Object.entries(params)) {
    if (!isTextRef(value)) {
      out[name] = value;
      continue;
    }
    const text: string = translateRef(value) ?? String(translate(value.code));
    out[name] = value.lower ? text.toLocaleLowerCase(activeLocale()) : text;
  }
  return out;
}

/** Liste öğesi: kodluysa etkin dilde, değilse olduğu gibi. */
function paramText(value: TextParam): string {
  if (!isTextRef(value)) return String(value);
  const text = translateRef(value) ?? String(translate(value.code));
  return value.lower ? text.toLocaleLowerCase(activeLocale()) : text;
}

function isTextRef(value: unknown): value is TextRef {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { code?: unknown }).code === 'string'
  );
}

/**
 * Yanıt gövdesindeki her `text` haritasını uygular: ilgili alanlar, okunduğunda
 * etkin dilde çevrilen erişimcilere dönüşür. Şablonlar ve `computed()`'lar alanı
 * okurken dil sinyaline abone olur; dil değişince ekran kendiliğinden güncellenir.
 *
 * Gövde yerinde değiştirilir (HTTP'den yeni çözülmüş JSON'dur).
 */
export function installServerText(body: unknown): void {
  visit(body, 0);
}

const MAX_DEPTH = 32;

function visit(value: unknown, depth: number): void {
  if (depth > MAX_DEPTH || value === null || typeof value !== 'object') return;

  if (Array.isArray(value)) {
    for (const item of value) visit(item, depth + 1);
    return;
  }

  const record = value as Record<string, unknown>;
  for (const [key, item] of Object.entries(record)) {
    if (key !== 'text') visit(item, depth + 1);
  }

  const refs = record['text'];
  if (!refs || typeof refs !== 'object' || Array.isArray(refs)) return;
  for (const [path, ref] of Object.entries(refs as TextRefs)) {
    if (!isTextRef(ref)) continue;
    const dot = path.indexOf('.');
    if (dot < 0) {
      defineTranslated(record, path, ref);
      continue;
    }
    const list = record[path.slice(0, dot)];
    const index = Number(path.slice(dot + 1));
    if (Array.isArray(list) && Number.isInteger(index)) defineTranslated(list, index, ref);
  }
}

function defineTranslated(target: object, key: string | number, ref: TextRef): void {
  const fallback = (target as Record<string | number, unknown>)[key];
  if (typeof fallback !== 'string') return;
  Object.defineProperty(target, key, {
    configurable: true,
    enumerable: true,
    get: () => translateRef(ref) ?? fallback,
    // Ekran alanı yerel olarak değiştirirse (iyimser güncelleme) düz değere döner.
    set: (next: unknown) =>
      Object.defineProperty(target, key, {
        configurable: true,
        enumerable: true,
        writable: true,
        value: next,
      }),
  });
}

export type { TextParam };
