/**
 * Frontend'in saf iş kurallarını ve modellerini backend'e aktarır.
 *
 * Neden: Mock backend'in kullandığı iş kuralları (`features/*\/domain`, modeller,
 * izin matrisi) frontend'de yazılı ve test edilmiş durumda. Elle kopyalamak iki
 * tarafı zamanla ayrıştırırdı. Bu script giriş dosyalarından başlayıp import
 * zincirini izler, bulduğu her dosyayı `src/shared/` altına AYNI göreli yapıyla
 * kopyalar ve göreli import'lara Node ESM'in istediği `.js` uzantısını ekler.
 *
 * `src/shared/` üretilmiş koddur: git'e girmez, elle düzenlenmez. Her build,
 * test ve geliştirme sunucusu başlamadan önce yeniden üretilir.
 *
 * Koruma: zincir Angular'a ya da başka bir pakete dokunan bir dosyaya ulaşırsa
 * script hata verir — backend'e tarayıcı kodu sızmaz.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const backendRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const frontendApp = resolve(backendRoot, '../src/app');
const outDir = resolve(backendRoot, 'src/shared');

/** Giriş noktaları (frontend `src/app`'e göre). Klasörler, içindeki spec olmayan tüm dosyalarla alınır. */
const ENTRIES = [
  'features/adaptive-learning/domain',
  'features/adaptive-learning/models',
  'features/administration/models',
  'core/auth/permission.model.ts',
  'core/auth/role-definition.ts',
  'core/observability/audit.model.ts',
  // Mock'un sunucu davranışı: liste sorgu motoru, alan doğrulayıcı, hata sözleşmesi.
  'core/api/mock/db/query-engine.ts',
  'core/api/mock/handlers/crud/field-validator.ts',
  'core/api/mock/mock-errors.ts',
  // Sunucu metinleri: kod + parametre + Türkçe yedek (tx, localizeTree).
  'core/api/server-text.ts',
  // 3. adım — soru gövdesi temizleyicisi (sunucuda DOMParser'ı common/html/dom.ts sağlar).
  'shared/utils/rich-text.util.ts',
  // 5. adım — oturum (doğru cevap ayıklama, BR-47) ve değerlendirme derleyicileri.
  'core/api/mock/handlers/session/session-context.ts',
  'core/api/mock/handlers/grading/grading-context.ts',
  // 6. adım — öğrenciye özel adaptif veri derleyicisi (öğrenme yolu, öneriler, öğrenci paneli).
  'core/api/mock/handlers/learning/learning-context.ts',
  // 7. adım — analitik raporları ve rol panelleri (salt okunur hesaplama; bkz. analytics/).
  'core/api/mock/handlers/analytics.handlers.ts',
  'core/api/mock/handlers/analytics',
  'core/api/mock/handlers/dashboard',
  // 8. adım — yalnızca SALT OKUNUR yönetim derleyicileri (genel bakış, sağlık, arama).
  // Yazma yapan yönetim uçları backend'de doğrudan yazılır (admin/).
  'core/api/mock/handlers/admin/admin-overview.handlers.ts',
  'core/api/mock/handlers/admin/search.handlers.ts',
];

/**
 * Yalnızca TİP olarak kullanılan paketler için taslak modüller. `mock-router` ve
 * `mock-auth` Angular'dan yalnızca `HttpRequest` tipini alır; sunucuda bu tipin
 * kullanılan kısmı (başlık okuma) yeterlidir.
 */
const PACKAGE_STUBS = {
  '@angular/common/http': {
    path: '_stubs/angular-common-http.ts',
    content: `/** Angular \`HttpRequest\` tipinin sunucuda kullanılan kısmı. */
export interface HttpRequest<T> {
  readonly method: string;
  readonly url: string;
  readonly body: T | null;
  readonly headers: { get(name: string): string | null };
}
`,
  },
};

/**
 * Yerine taslak yazılan dosyalar. `FakeDb` Angular servisidir; mock derleyicileri
 * onu yalnızca TİP olarak kullanır. Backend bu derleyicilere, istek başına yalnızca
 * gereken satırlarla kurulmuş küçük bir bellek-içi veritabanı verir
 * (`common/request-db.ts`) — bu taslak o nesnenin sözleşmesidir.
 */
const STUBS = {
  'core/api/mock/db/fake-db.ts': `import type { Collection, Identified } from './collection.js';
import type { CollectionName, DbSchema } from './db-schema.js';

export interface FakeDb {
  collection<K extends CollectionName>(name: K): Collection<DbSchema[K][number] & Identified>;
}
`,
};

/**
 * UI dosyaları: yalnızca adı geçen tip tanımları alınır, gerisi (Angular
 * bileşen/ikon importları) atılır. Modeller bu dosyalardan yalnızca tip kullanır.
 */
const TYPE_ONLY = {
  'shared/icons/app-icons.ts': ['AppIconName'],
  'shared/components/app-status-badge/app-status-badge.component.ts': ['BadgeTone'],
  'core/api/page-request.ts': ['SortDirection', 'SortSpec', 'FilterValue', 'PageRequest', 'PageResponse'],
};

function extractTypes(file, names) {
  const source = readFileSync(file, 'utf8');
  return names
    .map((name) => {
      const alias = new RegExp(`export type ${name}\\b[^;]*;`).exec(source);
      if (alias) return alias[0];

      // interface: süslü parantezler eşlenerek gövdenin tamamı alınır.
      const start = source.search(new RegExp(`export interface ${name}\\b`));
      if (start < 0) throw new Error(`'${name}' tipi bulunamadı: ${file}`);
      let depth = 0;
      for (let i = source.indexOf('{', start); i < source.length; i++) {
        if (source[i] === '{') depth++;
        if (source[i] === '}' && --depth === 0) return source.slice(start, i + 1);
      }
      throw new Error(`'${name}' gövdesi kapanmıyor: ${file}`);
    })
    .join('\n\n');
}

/** Giriş klasörlerinde olup yalnızca arayüze hizmet eden dosyalar — aktarılmaz. */
const EXCLUDE = new Set([
  'features/adaptive-learning/domain/prerequisite-options.ts', // çoklu seçim bileşeni için seçenek üretir
]);

const IMPORT_PATTERN = /(\bfrom\s+|\bimport\s*\(\s*|\bimport\s+)(['"])([^'"]+)\2/g;

function entryFiles() {
  return ENTRIES.flatMap((entry) => {
    const path = join(frontendApp, entry);
    if (!statSync(path).isDirectory()) return [path];
    return readdirSync(path)
      .filter((name) => name.endsWith('.ts') && !name.endsWith('.spec.ts'))
      .filter((name) => !EXCLUDE.has(`${entry}/${name}`))
      .map((name) => join(path, name));
  });
}

function resolveImport(fromFile, specifier) {
  const base = resolve(dirname(fromFile), specifier);
  for (const candidate of [`${base}.ts`, join(base, 'index.ts')]) {
    if (existsSync(candidate)) return candidate;
  }
  throw new Error(`Çözülemeyen import: '${specifier}' (${relative(frontendApp, fromFile)})`);
}

function toPosix(path) {
  return path.split(sep).join('/');
}

const visited = new Map();
const queue = entryFiles();

while (queue.length > 0) {
  const file = queue.pop();
  if (visited.has(file)) continue;

  const stub = STUBS[toPosix(relative(frontendApp, file))];
  if (stub) {
    visited.set(file, stub);
    queue.push(join(dirname(file), 'collection.ts'), join(dirname(file), 'db-schema.ts'));
    continue;
  }

  const typeOnly = TYPE_ONLY[toPosix(relative(frontendApp, file))];
  if (typeOnly) {
    visited.set(file, `${extractTypes(file, typeOnly)}\n`);
    continue;
  }

  const source = readFileSync(file, 'utf8');

  const rewritten = source.replace(IMPORT_PATTERN, (match, prefix, quote, specifier) => {
    const packageStub = PACKAGE_STUBS[specifier];
    if (packageStub) {
      // Taslak, `src/shared/` altında sanal bir dosya olarak yazılır.
      const stubFile = join(frontendApp, packageStub.path);
      visited.set(stubFile, packageStub.content);
      let next = toPosix(relative(dirname(file), stubFile)).replace(/\.ts$/, '.js');
      if (!next.startsWith('.')) next = `./${next}`;
      return `${prefix}${quote}${next}${quote}`;
    }

    if (!specifier.startsWith('.')) {
      throw new Error(
        `'${relative(frontendApp, file)}' bir paket import ediyor ('${specifier}'). ` +
          'Backend\'e yalnızca saf TypeScript aktarılabilir.',
      );
    }
    const target = resolveImport(file, specifier);
    queue.push(target);

    let next = toPosix(relative(dirname(file), target)).replace(/\.ts$/, '.js');
    if (!next.startsWith('.')) next = `./${next}`;
    return `${prefix}${quote}${next}${quote}`;
  });

  visited.set(file, rewritten);
}

rmSync(outDir, { recursive: true, force: true });

for (const [file, content] of visited) {
  const target = join(outDir, relative(frontendApp, file));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(
    target,
    `// OTOMATİK KOPYA — düzenlemeyin. Kaynak: src/app/${toPosix(relative(frontendApp, file))}\n` +
      `// Yeniden üretmek için: npm run sync:shared\n${content}`,
  );
}

console.log(`sync-shared: ${visited.size} dosya → src/shared/`);
