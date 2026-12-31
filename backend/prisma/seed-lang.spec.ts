/**
 * İngilizce seed'in TAMAMI, seed betiğinin ürettiği haliyle (`seed.ts`):
 * kuralların `tx()` ile yazdığı metinler (öneri gerekçeleri) dahil hiçbir
 * kayıtta Türkçe metin kalmamalı. Frontend testi (`seed-lang.spec.ts`) çeviri
 * tablosunu okuyamadığı için bu denetim burada, Node üzerinde yapılır.
 */
import { readFileSync } from 'node:fs';

import { buildSeed } from '../../src/app/core/api/mock/seed/build-seed';

const translations = JSON.parse(
  readFileSync(new URL('../../public/i18n/en.json', import.meta.url), 'utf8'),
) as Record<string, unknown>;

const TURKISH_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;

function leaks(value: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown, path: string): void => {
    if (found.length >= 20) return;
    if (typeof node === 'string' || node instanceof String) {
      const text = String(node);
      if (TURKISH_LETTERS.test(text)) found.push(`${path}: ${text}`);
    } else if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`));
    } else if (node && typeof node === 'object') {
      for (const [key, item] of Object.entries(node)) visit(item, `${path}.${key}`);
    }
  };
  visit(value, 'seed');
  return found;
}

describe('SEED_LANG=en (as written by prisma/seed.ts)', () => {
  it('writes no Turkish text anywhere, including rule-generated reasons', () => {
    const seed = buildSeed('en', { translations });
    expect(leaks(seed)).toEqual([]);
    const reason = seed.recommendations[0]?.reasons[0]?.explanation;
    expect(typeof reason).toBe('string');
  });

  it('leaves the Turkish seed unchanged by the translator option', () => {
    const seed = buildSeed('tr');
    expect(seed.users.find((user) => user.email === 'student@adaptif.dev')?.fullName).toBe(
      'Elif Yılmaz',
    );
  });
});
