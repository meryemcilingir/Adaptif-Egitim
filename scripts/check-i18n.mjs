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
 *
 * Herhangi bir ihlalde sıfırdan farklı kodla çıkar (CI'da adım kırmızı olur).
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const LANGS = ['en', 'tr'];
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'i18n');

const problems = [];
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

if (problems.length > 0) {
  console.error(`i18n check FAILED: ${problems.length} problem(s)\n`);
  for (const problem of problems) console.error(`  ✗ ${problem}`);
  process.exit(1);
}

console.log(`i18n check passed: ${checkedKeys} keys, languages: ${LANGS.join(', ')}.`);
