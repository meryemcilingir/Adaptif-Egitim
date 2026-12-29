import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DbSchema } from '../db/db-schema';
import { buildSeed } from './build-seed';
import { COURSE_CATALOG, PROGRAM_CATALOG } from './course-catalog';
import { COURSE_TEXT_EN, PROGRAM_NAMES_EN } from './course-catalog.en';
import { FIRST_NAMES_EN, FIRST_NAMES_TR, LAST_NAMES_EN, LAST_NAMES_TR } from './seed-context';
import { parseSeedLang } from './seed-lang';
import { format } from './seed-translate';

const DEMO_EMAILS = [
  'student@adaptif.dev',
  'instructor@adaptif.dev',
  'specialist@adaptif.dev',
  'manager@adaptif.dev',
  'observer@adaptif.dev',
  'admin@adaptif.dev',
];

/** Türkçeye özgü harfler: İngilizce seed'de hiçbir metinde bulunmamalı. */
const TURKISH_LETTERS = /[çğıöşüÇĞİÖŞÜ]/;

describe('SEED_LANG', () => {
  beforeEach(() => {
    // Seed "şu an açık" sınavı gerçek saate göre kurar; iki üretim aynı saati görsün.
    vi.useFakeTimers({ now: new Date('2026-07-27T09:00:00.000Z'), toFake: ['Date'] });
  });
  afterEach(() => vi.useRealTimers());

  it('parses en/tr, defaults to tr and rejects anything else', () => {
    expect(parseSeedLang(undefined)).toBe('tr');
    expect(parseSeedLang('')).toBe('tr');
    expect(parseSeedLang(' EN ')).toBe('en');
    expect(parseSeedLang('tr')).toBe('tr');
    expect(() => parseSeedLang('de')).toThrow(/SEED_LANG/);
  });

  it('formats placeholders and plural blocks like the translation files', () => {
    const template = '{n, plural, one {# day} other {# days}} for {{code}}';
    expect(format(template, { n: 1, code: 'MAT101' }, 'en')).toBe('1 day for MAT101');
    expect(format(template, { n: 3, code: 'MAT101' }, 'en')).toBe('3 days for MAT101');
  });

  it('keeps the name pools the same length in both languages', () => {
    expect(FIRST_NAMES_EN.length).toBe(FIRST_NAMES_TR.length);
    expect(LAST_NAMES_EN.length).toBe(LAST_NAMES_TR.length);
  });

  it('has English text for every program, course and outcome', () => {
    for (const program of PROGRAM_CATALOG) expect(PROGRAM_NAMES_EN[program.code]).toBeTruthy();
    for (const course of COURSE_CATALOG) {
      expect(COURSE_TEXT_EN[course.code]?.outcomes.length).toBe(course.outcomes.length);
    }
  });

  describe('built data', () => {
    let tr: DbSchema;
    let en: DbSchema;

    beforeEach(() => {
      tr = buildSeed('tr');
      en = buildSeed('en');
    });

    it('builds the same records with the same ids in both languages', () => {
      for (const key of Object.keys(tr) as (keyof DbSchema)[]) {
        const ids = (rows: DbSchema[keyof DbSchema]) =>
          (rows as readonly { id?: string }[]).map((row) => row.id ?? null);
        expect(ids(en[key]), key).toEqual(ids(tr[key]));
      }
    });

    it('changes only text: numbers, states and links stay the same', () => {
      const shape = (seed: DbSchema) =>
        JSON.stringify(seed, (_key, value: unknown) => (typeof value === 'string' ? '' : value));
      // Sayılar, boolean'lar, dizi uzunlukları ve iç içe yapı birebir aynı olmalı.
      expect(shape(en)).toBe(shape(tr));
      expect(en.exams.map((exam) => exam.state)).toEqual(tr.exams.map((exam) => exam.state));
      expect(en.attempts.map((attempt) => attempt.totalScore)).toEqual(
        tr.attempts.map((attempt) => attempt.totalScore),
      );
    });

    it('keeps the six demo logins in both languages', () => {
      for (const seed of [tr, en]) {
        const emails = seed.users.map((user) => user.email);
        for (const email of DEMO_EMAILS) expect(emails).toContain(email);
      }
      const emails = en.users.map((user) => user.email);
      expect(new Set(emails).size).toBe(emails.length);
    });

    it('writes the seed text itself in English', () => {
      // Kuralların `tx()` metinleri (öneri gerekçeleri) burada Türkçe kalır: tablo
      // yalnızca seed betiğinde verilir. Tam denetim: backend/prisma/seed-lang.spec.ts.
      const { recommendations: _ruleText, ...rest } = en;
      expect(leaks(rest)).toEqual([]);
    });

    it('stores the language in the system settings', () => {
      expect(tr.systemSettings[0]?.language).toBe('tr');
      expect(en.systemSettings[0]?.language).toBe('en');
      expect(en.systemSettings[0]?.platformName).toBe('Adaptif');
    });
  });
});

/** Türkçe harf içeren metinlerin yolu ve değeri (ilk 20). */
export function leaks(value: unknown): string[] {
  const found: string[] = [];
  const visit = (node: unknown, path: string): void => {
    if (found.length >= 20) return;
    if (typeof node === 'string') {
      if (TURKISH_LETTERS.test(node)) found.push(`${path}: ${node}`);
    } else if (Array.isArray(node)) {
      node.forEach((item, index) => visit(item, `${path}[${index}]`));
    } else if (node && typeof node === 'object') {
      for (const [key, item] of Object.entries(node)) visit(item, `${path}.${key}`);
    }
  };
  visit(value, 'seed');
  return found;
}
