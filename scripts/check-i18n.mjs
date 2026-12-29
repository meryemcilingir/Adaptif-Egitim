/**
 * Çeviri anahtarı denetimi — `npm run i18n:check`.
 *
 * `public/i18n/` altındaki her klasörde (kök çeviriler ve her özellik kapsamı)
 * tüm dillerin dosyası bulunmalı ve şu kurallara uymalıdır:
 *
 *   1. Bir dilde olan her anahtar diğer dillerde de vardır.
 *   2. Her değer boş olmayan bir metindir (dizi/sayı/null kabul edilmez).
 *   3. Aynı anahtarın yer tutucuları (`{{count}}`) her dilde aynıdır; biri
 *      eksikse ekranda değer yerine boşluk ya da ham `{{…}}` görünür.
 *   4. Sunucunun ürettiği her metin kodu (`tx('server.…', …)`, bkz.
 *      `src/app/core/api/server-text.ts`) kök çevirilerde her dilde vardır.
 *      Kod yazılıp çevirisi unutulursa İngilizce arayüzde Türkçe yedek görünürdü.
 *      Kod bir metin sabiti olmalıdır; değişkenle kurulan kod denetlenemez.
 *
 * Herhangi bir ihlalde sıfırdan farklı kodla çıkar (CI'da adım kırmızı olur).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const LANGS = ['en', 'tr'];
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'i18n');

const projectRoot = resolve(root, '..', '..');
/**
 * `tx()` çağrılarının arandığı kaynaklar. Backend'in `src/shared` klasörü frontend
 * kaynağının kopyasıdır (sync-shared) ve iki kez sayılmasın diye atlanır.
 */
const SOURCE_DIRS = [
  ['src/app', new Set()],
  ['backend/src', new Set(['shared', 'generated'])],
];

const problems = [];
let rootTables = null;
let checkedKeys = 0;

function flatten(value, prefix, out, file) {
  for (const [key, child] of Object.entries(value)) {
    const path = prefix ? `${prefix}.${key}` : key;
    if (child !== null && typeof child === 'object' && !Array.isArray(child)) {
      flatten(child, path, out, file);
    } else if (typeof child !== 'string' || child.trim() === '') {
      problems.push(`${file}: "${path}" must be a non-empty string`);
    } else {
      out.set(path, child);
    }
  }
  return out;
}

/** `{{name}}` yer tutucuları ve çoğul blokları (`{name, plural, …}`) aynı değişkeni sayar. */
function placeholders(text) {
  const names = [
    ...[...text.matchAll(/\{\{\s*([\w.]+)\s*\}\}/g)].map((match) => match[1]),
    ...[...text.matchAll(/\{\s*(\w+)\s*,\s*plural\s*,/g)].map((match) => match[1]),
  ];
  return [...new Set(names)].sort().join(',');
}

function directories(dir) {
  const result = [dir];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) result.push(...directories(full));
  }
  return result;
}

if (!existsSync(root)) {
  console.error(`i18n: ${root} not found.`);
  process.exit(1);
}

for (const dir of directories(root)) {
  const files = readdirSync(dir).filter((name) => name.endsWith('.json'));
  if (files.length === 0) continue;

  const scope = relative(root, dir).replaceAll('\\', '/') || '(root)';
  const tables = new Map();

  for (const lang of LANGS) {
    const file = join(dir, `${lang}.json`);
    const label = `${scope}/${lang}.json`;
    if (!existsSync(file)) {
      problems.push(`${label}: file is missing`);
      continue;
    }
    try {
      tables.set(lang, flatten(JSON.parse(readFileSync(file, 'utf8')), '', new Map(), label));
    } catch (error) {
      problems.push(`${label}: invalid JSON (${error.message})`);
    }
  }

  for (const name of files) {
    const lang = name.replace(/\.json$/, '');
    if (!LANGS.includes(lang))
      problems.push(`${scope}/${name}: unknown language (expected: ${LANGS.join(', ')})`);
  }

  if (scope === '(root)') rootTables = tables;

  const allKeys = new Set([...tables.values()].flatMap((table) => [...table.keys()]));
  checkedKeys += allKeys.size;

  for (const key of [...allKeys].sort()) {
    const present = LANGS.filter((lang) => tables.get(lang)?.has(key));
    const missing = LANGS.filter((lang) => tables.has(lang) && !tables.get(lang).has(key));
    if (missing.length > 0) {
      problems.push(
        `${scope}: "${key}" exists in ${present.join(', ')} but is missing in ${missing.join(', ')}`,
      );
      continue;
    }

    const shapes = new Set(present.map((lang) => placeholders(tables.get(lang).get(key))));
    if (shapes.size > 1) {
      const detail = present
        .map((lang) => `${lang}: [${placeholders(tables.get(lang).get(key))}]`)
        .join(' · ');
      problems.push(`${scope}: "${key}" has different placeholders (${detail})`);
    }
  }
}

/* ── 4. Sunucu metin kodları ─────────────────────────────────────────────── */

/** `.ts` kaynakları (spec hariç). `skipped` klasörler atlanır. */
function sourceFiles(dir, skipped) {
  const result = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) {
      if (!skipped.has(entry)) result.push(...sourceFiles(full, skipped));
    } else if (entry.endsWith('.ts') && !entry.endsWith('.spec.ts')) {
      result.push(full);
    }
  }
  return result;
}

/** `tx('kod', …)` çağrıları; kodun ilk karakteri tırnak değilse `code` boş döner. */
const TX_CALL = /\btx\(\s*(?:(['"`])([^'"`]*)\1)?/g;

let serverCodes = 0;
for (const [dir, skipped] of SOURCE_DIRS) {
  const base = join(projectRoot, dir);
  if (!existsSync(base)) continue;
  for (const file of sourceFiles(base, skipped)) {
    const raw = readFileSync(file, 'utf8');
    if (!raw.includes('tx(')) continue;
    // Yorumlar boşlukla değiştirilir (satır numaraları korunur): belgelerdeki `tx()` çağrı değildir.
    const source = raw.replace(/\/\*[\s\S]*?\*\/|(^|[^:'"`])\/\/[^\n]*/g, (comment) =>
      comment.replace(/[^\n]/g, ' '),
    );
    const label = relative(projectRoot, file).split(sep).join('/');
    for (const match of source.matchAll(TX_CALL)) {
      const [, quote, code] = match;
      const line = source.slice(0, match.index).split('\n').length;
      // Fonksiyonun kendi tanımı (`function tx(code: string, …)`) çağrı değildir.
      if (/function\s+$/.test(source.slice(Math.max(0, match.index - 12), match.index))) continue;
      if (!quote || code === '' || code.includes('${')) {
        problems.push(`${label}:${line}: tx() code must be a string literal`);
        continue;
      }
      serverCodes++;
      for (const lang of LANGS) {
        if (!rootTables?.get(lang)?.has(code)) {
          problems.push(
            `${label}:${line}: server text "${code}" has no ${lang} translation (public/i18n/${lang}.json)`,
          );
        }
      }
    }
  }
}

if (problems.length > 0) {
  console.error(`i18n check FAILED: ${problems.length} problem(s)\n`);
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  process.exit(1);
}

console.log(
  `i18n check passed: ${checkedKeys} keys, ${serverCodes} server text codes, languages: ${LANGS.join(', ')}.`,
);
