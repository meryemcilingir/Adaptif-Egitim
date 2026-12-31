import { readFileSync } from 'node:fs';

import { localizeTree } from '../../shared/core/api/server-text.js';
import {
  AUDIT_FIELDS,
  AUDIT_FIELD_OVERRIDES,
  SCORE_REASONS,
  TIMELINE_DETAIL_KINDS,
  VERSION_NOTES,
  auditFieldText,
  auditReasonText,
  auditValueText,
  versionNoteText,
} from '../../shared/core/observability/record-text.js';

/**
 * `record-text.ts` anahtarları kayıttaki türden kurar (`txEnum`); bu yüzden
 * `check-i18n` onları göremez. Burada her dinamik anahtarın iki dilde de
 * bulunduğu denetlenir: eksik anahtar arayüzde Türkçe yedeğe düşerdi.
 */
const tables = Object.fromEntries(
  ['en', 'tr'].map((lang) => [
    lang,
    JSON.parse(
      readFileSync(new URL(`../../../../public/i18n/${lang}.json`, import.meta.url), 'utf8'),
    ) as Record<string, unknown>,
  ]),
);

function lookup(table: Record<string, unknown>, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) => (node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined),
      table,
    );
}

describe('record-text keys', () => {
  const keys = [
    ...TIMELINE_DETAIL_KINDS.map((kind) => `records.timeline.${kind}`),
    ...AUDIT_FIELDS.map((field) => `records.auditField.${field}`),
    ...Object.entries(AUDIT_FIELD_OVERRIDES).flatMap(([type, fields]) =>
      fields.map((field) => `records.auditField.${type}.${field}`),
    ),
    ...Object.values(VERSION_NOTES).map((key) => `records.versionNote.${key}`),
    ...Object.values(SCORE_REASONS).map((key) => `records.scoreReason.${key}`),
    ...['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED'].map((state) => `enums.publishState.${state}`),
    ...['ACTIVE', 'INVITED', 'SUSPENDED', 'ARCHIVED'].map((state) => `enums.userState.${state}`),
    ...['FALL', 'SPRING', 'SUMMER'].map((semester) => `enums.semester.${semester}`),
  ];

  for (const lang of ['en', 'tr']) {
    it(`exist as text in ${lang}`, () => {
      const missing = keys.filter((key) => typeof lookup(tables[lang]!, key) !== 'string');
      expect(missing).toEqual([]);
    });
  }
});

describe('record-text on the server', () => {
  it('codes known fields by record type and keeps unknown ones as stored', () => {
    const out = localizeTree({
      a: auditFieldText('User', 'title', 'Ünvan'),
      b: auditFieldText('Course', 'name', 'Ad'),
      c: auditFieldText('Course', 'custom', 'Özel alan'),
    });
    expect(out).toMatchObject({
      a: 'Ünvan',
      c: 'Özel alan',
      text: {
        a: { code: 'records.auditField.User.title' },
        b: { code: 'records.auditField.name' },
      },
    });
    expect((out as unknown as { text: Record<string, unknown> }).text['c']).toBeUndefined();
  });

  it('codes state values given as codes or Turkish labels, and permission counts', () => {
    const out = localizeTree({
      code: auditValueText('state', 'PUBLISHED'),
      label: auditValueText('state', 'İncelemede'),
      user: auditValueText('state', 'SUSPENDED'),
      count: auditValueText('permissions', '12 izin'),
      other: auditValueText('name', 'Yayında'),
    });
    expect(out).toMatchObject({
      label: 'İncelemede',
      other: 'Yayında',
      text: {
        code: { code: 'enums.publishState.PUBLISHED' },
        label: { code: 'enums.publishState.REVIEW' },
        user: { code: 'enums.userState.SUSPENDED' },
        count: { code: 'records.permissionCount', params: { count: 12 } },
      },
    });
  });

  it('recognises system reasons and notes, and leaves user text alone', () => {
    const out = localizeTree({
      released: auditReasonText('attempt.released', 'Sonuç öğrenciye açıldı'),
      copied: auditReasonText('exam.duplicated', 'Kaynak: MAT101 Final'),
      user: auditReasonText('attempt.released', 'Öğrenci itirazı'),
      note: versionNoteText('Toplu yayınlama.'),
      written: versionNoteText('Şıklar yeniden yazıldı.'),
    });
    expect(out).toMatchObject({
      user: 'Öğrenci itirazı',
      written: 'Şıklar yeniden yazıldı.',
      text: {
        released: { code: 'records.auditReason.resultReleased' },
        copied: { code: 'records.auditReason.copiedFrom', params: { title: 'MAT101 Final' } },
        note: { code: 'records.versionNote.bulkPublish' },
      },
    });
  });
});
