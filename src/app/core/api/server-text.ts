/**
 * Sunucunun ürettiği metinler için dilden bağımsız sözleşme: kod + parametre.
 *
 * Panel kartları, içgörüler, öneri gerekçeleri, sağlık kontrolleri ve hata
 * mesajları sunucuda cümle olarak kurulur. Arayüz bunları etkin dilde göstermek
 * için cümleyi değil, KODU (çeviri anahtarı) ve parametrelerini kullanır; Türkçe
 * cümle yine gönderilir ve çevirisi olmayan istemciler için yedektir.
 *
 * Kullanım (sunucu tarafı, saf kod):
 *
 *   label: tx('server.dashboard.admin.kpi.users', 'Toplam kullanıcı'),
 *   caption: tx('server.dashboard.admin.kpi.usersCaption', `${active} aktif hesap`, { count: active }),
 *
 * `tx()` bir `String` alt sınıfı döndürür: metni işleyen kod (birleştirme,
 * `localeCompare`, şablon içinde kullanım) Türkçe yedekle çalışmaya devam eder.
 * Yanıt sınırında `localizeTree()` her `Tx`'i düz metne çevirir ve metnin
 * bulunduğu nesneye `text: { <alan>: { code, params } }` ekler. Arayüz bu
 * haritadan alanı etkin dilde okur (`core/i18n/server-text-i18n.ts`).
 *
 * Bu dosya backend ile ortaktır (`backend/scripts/sync-shared.mjs`): Angular'a
 * ya da başka bir pakete bağımlı olamaz.
 */

/** Parametre değeri: düz değer ya da kendisi de çevrilecek başka bir metin (enum etiketi gibi). */
export type TextParam = string | number | TextRef;

export interface TextRef {
  /** Tam çeviri anahtarı (`server.…` ya da var olan `enums.…`). */
  readonly code: string;
  readonly params?: Readonly<Record<string, TextParam>>;
}

/** Bir nesnenin sunucu metni taşıyan alanları: alan adı (dizi öğesi için `alan.0`) → metin kodu. */
export type TextRefs = Readonly<Record<string, TextRef>>;

/** `text` haritası taşıyabilen her yanıt nesnesi. */
export interface WithServerText {
  readonly text?: TextRefs;
}

type TxParam = string | number | Tx;

/** Kodu ve Türkçe yedeği birlikte taşıyan metin. `localizeTree()` dışında düz metin gibi davranır. */
export class Tx extends String {
  constructor(
    readonly code: string,
    turkish: string,
    readonly params?: Readonly<Record<string, TxParam>>,
  ) {
    super(turkish);
  }

  toRef(): TextRef {
    if (!this.params) return { code: this.code };
    const params: Record<string, TextParam> = {};
    for (const [name, value] of Object.entries(this.params)) {
      params[name] = value instanceof Tx ? value.toRef() : value;
    }
    return { code: this.code, params };
  }
}

/**
 * Sunucu metni üretir. Dönüş tipi `string`'dir: modeller değişmeden metin
 * alanlarına yazılabilsin diye. Çalışma anında bir `String` nesnesidir.
 *
 * `params` içindeki adlar çevirideki `{{ad}}` yer tutucularıyla aynı olmalıdır;
 * `count` adlı parametre İngilizce çoğul biçimini seçer.
 */
export function tx(
  code: string,
  turkish: string,
  params?: Readonly<Record<string, TxParam | string>>,
): string {
  return new Tx(
    code,
    turkish,
    params as Readonly<Record<string, TxParam>> | undefined,
  ) as unknown as string;
}

/**
 * Enum etiketi olarak kullanılan metin: kod `<önek>.<değer>` olur
 * (ör. `txEnum('roles', 'STUDENT', ROLE_LABELS.STUDENT)`, `enums.auditAction.course.created`).
 * Bu anahtarlar arayüzün enum etiket tablolarıdır ve orada denetlenir; kod
 * dinamik olduğu için `tx()` yerine bu yardımcı kullanılır.
 */
export function txEnum(prefix: string, value: string, turkish: string): string {
  return new Tx(`${prefix}.${value}`, turkish) as unknown as string;
}

/** `tx()` ile üretilmiş bir değer mi? */
export function isTx(value: unknown): value is Tx {
  return value instanceof Tx;
}

/** Bir değerin metin kodu (yoksa `undefined`): hata mesajları gibi tek metinler için. */
export function textRefOf(value: unknown): TextRef | undefined {
  return value instanceof Tx ? value.toRef() : undefined;
}

/**
 * Yanıt ağacındaki her `Tx`'i düz metne çevirir; kodlarını bulundukları nesnenin
 * `text` haritasına yazar. Girdi değiştirilmez; `Tx` içermeyen dallar aynen döner.
 */
export function localizeTree<T>(value: T): T {
  return walk(value, new WeakMap()) as T;
}

function walk(value: unknown, seen: WeakMap<object, unknown>): unknown {
  if (value instanceof Tx) return value.valueOf();
  if (value === null || typeof value !== 'object') return value;
  if (value instanceof Date) return value;
  if (seen.has(value)) return seen.get(value);

  if (Array.isArray(value)) {
    let changed = false;
    const out = value.map((item) => {
      const next = walk(item, seen);
      if (next !== item) changed = true;
      return next;
    });
    const result = changed ? out : value;
    seen.set(value, result);
    return result;
  }

  if (!isPlainObject(value)) return value;

  const source = value as Record<string, unknown>;
  const refs: Record<string, TextRef> = {};
  const out: Record<string, unknown> = {};
  let changed = false;

  for (const [key, item] of Object.entries(source)) {
    if (item instanceof Tx) {
      out[key] = item.valueOf();
      refs[key] = item.toRef();
      changed = true;
      continue;
    }
    // Metin dizisi (grup adları gibi): öğe kodu `alan.<sıra>` olarak yazılır.
    if (Array.isArray(item) && item.some((element) => element instanceof Tx)) {
      out[key] = item.map((element, index) => {
        if (!(element instanceof Tx)) return walk(element, seen);
        refs[`${key}.${index}`] = element.toRef();
        return element.valueOf();
      });
      changed = true;
      continue;
    }
    const next = walk(item, seen);
    if (next !== item) changed = true;
    out[key] = next;
  }

  if (Object.keys(refs).length > 0) {
    const existing = (source['text'] as TextRefs | undefined) ?? {};
    out['text'] = { ...existing, ...refs };
  }

  const result = changed ? out : value;
  seen.set(value, result);
  return result;
}

function isPlainObject(value: object): boolean {
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}
