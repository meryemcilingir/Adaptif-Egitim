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
  /** Parametre olarak cümle içinde küçük harfle kullanılır ("Seçilen ders bulunamadı"). */
  readonly lower?: true;
  /**
   * Liste: öğeler (her biri metin ya da kod) etkin dilde çevrilip virgülle
   * birleştirilir. `code` bu durumda `LIST_CODE`'dur ve çeviri tablosunda aranmaz.
   */
  readonly items?: readonly TextParam[];
  /** Liste ayıracı; verilmezse `LIST_SEPARATOR`. */
  readonly separator?: string;
}

/** `txList()` metinlerinin kodu: çeviri anahtarı değildir, öğelerin birleşimidir. */
export const LIST_CODE = 'list';

/** Liste öğelerinin ayıracı — iki dilde de aynı ("Yayında, Arşiv" / "Published, Archived"). */
export const LIST_SEPARATOR = ', ';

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
    readonly lower = false,
    readonly items?: readonly TxParam[],
    readonly separator?: string,
  ) {
    super(turkish);
  }

  toRef(): TextRef {
    const base: {
      code: string;
      lower?: true;
      items?: readonly TextParam[];
      separator?: string;
    } = this.lower ? { code: this.code, lower: true } : { code: this.code };
    if (this.items) {
      base.items = this.items.map((item) => (item instanceof Tx ? item.toRef() : item));
      if (this.separator !== undefined) base.separator = this.separator;
    }
    if (!this.params) return base;
    const params: Record<string, TextParam> = {};
    for (const [name, value] of Object.entries(this.params)) {
      params[name] = value instanceof Tx ? value.toRef() : value;
    }
    return { ...base, params };
  }
}

/**
 * Tarayıcıda çalışan ortak kod için çevirmen.
 *
 * Bu kuralların bir kısmı (parola politikası, dönem adı, süre biçimi…) arayüzde
 * de çağrılır. Orada yanıt sınırı yoktur; bu yüzden arayüz açılışta bir çevirmen
 * kaydeder ve `tx()` metni doğrudan etkin dilde, DÜZ metin olarak döndürür.
 * Çevirmen dil sinyalini okuduğu için `computed()` içindeki çağrılar dil
 * değişince yeniden hesaplanır. Sunucuda çevirmen yoktur.
 */
const IN_BROWSER = typeof (globalThis as { document?: unknown }).document !== 'undefined';

let clientTranslator: ((ref: TextRef) => string | null) | null = null;

export function useClientTranslator(translator: ((ref: TextRef) => string | null) | null): void {
  clientTranslator = translator;
}

function make(code: string, turkish: string, params?: Readonly<Record<string, TxParam>>): string {
  const value = new Tx(code, turkish, params);
  if (clientTranslator) return clientTranslator(value.toRef()) ?? turkish;
  // Tarayıcıda (ve tarayıcı benzeri test ortamında) yanıt sınırı yoktur: düz metin.
  if (IN_BROWSER) return turkish;
  return value as unknown as string;
}

/**
 * Sunucu metni üretir. Dönüş tipi `string`'dir: modeller değişmeden metin
 * alanlarına yazılabilsin diye. Sunucuda bir `String` nesnesidir (bkz. `Tx`).
 *
 * `params` içindeki adlar çevirideki `{{ad}}` yer tutucularıyla aynı olmalıdır;
 * `count` adlı parametre İngilizce çoğul biçimini seçer.
 */
export function tx(
  code: string,
  turkish: string,
  params?: Readonly<Record<string, TxParam | string>>,
): string {
  return make(code, turkish, params as Readonly<Record<string, TxParam>> | undefined);
}

/**
 * Metin listesi (ör. izin verilen durumlar, bağlı kayıt türleri). Öğeler `tx()`
 * / `txEnum()` değerleri ya da düz metin olabilir; arayüz her öğeyi etkin dilde
 * çevirip birleştirir. Türkçe yedek öğelerin Türkçe metinlerinin birleşimidir.
 *
 *   tx('server.errors.x', `İzin verilenler: ${list}`, { list: txList(states.map(stateText)) })
 */
export function txList(items: readonly string[], separator = LIST_SEPARATOR): string {
  const turkish = items.map((item) => String(item)).join(separator);
  const parts = items.map((item): TxParam => {
    const value = item as unknown;
    return value instanceof Tx ? value : String(item);
  });
  const value = new Tx(
    LIST_CODE,
    turkish,
    undefined,
    false,
    parts,
    separator === LIST_SEPARATOR ? undefined : separator,
  );
  if (clientTranslator) return clientTranslator(value.toRef()) ?? turkish;
  if (IN_BROWSER) return turkish;
  return value as unknown as string;
}

/**
 * Enum etiketi olarak kullanılan metin: kod `<önek>.<değer>` olur
 * (ör. `txEnum('roles', 'STUDENT', ROLE_LABELS.STUDENT)`, `enums.auditAction.course.created`).
 * Bu anahtarlar arayüzün enum etiket tablolarıdır ve orada denetlenir; kod
 * dinamik olduğu için `tx()` yerine bu yardımcı kullanılır.
 */
export function txEnum(prefix: string, value: string, turkish: string): string {
  return make(`${prefix}.${value}`, turkish);
}

/**
 * Cümle içinde küçük harfle kullanılacak bir metin parametresi.
 * Türkçe yedek `tr-TR` kurallarıyla küçültülür; kodlu metinde küçültmeyi
 * arayüz, çeviriden SONRA etkin dilin kurallarıyla yapar.
 */
export function txLower(value: string): string {
  const source = value as unknown;
  if (source instanceof Tx) {
    return new Tx(
      source.code,
      source.valueOf().toLocaleLowerCase('tr-TR'),
      source.params,
      true,
    ) as unknown as string;
  }
  return String(value).toLocaleLowerCase('tr-TR');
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
