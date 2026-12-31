import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { TextRef, useClientTranslator } from '../api/server-text';
import {
  scoreReasonText,
  termNameText,
  timelineDetailText,
  versionNoteText,
} from './record-text';

/** Arayüzün çevirmeni yerine: kodu ve parametreleri görünür kılar. */
function fakeTranslator(ref: TextRef): string {
  const params = Object.entries(ref.params ?? {})
    .map(([name, value]) => `${name}=${typeof value === 'object' ? value.code : value}`)
    .join(',');
  return params ? `${ref.code}(${params})` : ref.code;
}

describe('record-text in the UI', () => {
  beforeEach(() => useClientTranslator(fakeTranslator));
  afterEach(() => useClientTranslator(null));

  it('labels timeline events by kind; question events by their exam position', () => {
    expect(timelineDetailText({ kind: 'started', detail: 'Oturum açıldı' }, null)).toBe(
      'records.timeline.started',
    );
    expect(timelineDetailText({ kind: 'answered', detail: '3. soru' }, 3)).toBe(
      'records.timeline.question(n=3)',
    );
    // Sırası bilinmeyen soru ve türü bilinmeyen olay: saklanan metin.
    expect(timelineDetailText({ kind: 'flagged', detail: '2. soru' }, null)).toBe('2. soru');
    expect(timelineDetailText({ kind: 'warning', detail: 'Uyarı' }, null)).toBe('Uyarı');
  });

  it('recognises system notes and reasons in both seed languages', () => {
    expect(versionNoteText('İlk yayın.')).toBe('records.versionNote.firstRelease');
    expect(versionNoteText('First release.')).toBe('records.versionNote.firstRelease');
    expect(versionNoteText('Kendi notum')).toBe('Kendi notum');
    expect(scoreReasonText('İlk değerlendirme')).toBe('records.scoreReason.firstGrading');
    expect(scoreReasonText('İTİRAZ: puan düzeltildi')).toBe('İTİRAZ: puan düzeltildi');
  });

  it('rebuilds term names from year and semester', () => {
    expect(termNameText({ academicYear: '2025-2026', semester: 'SPRING' }, '2025-2026 Bahar')).toBe(
      'records.termName(year=2025-2026,semester=enums.semester.SPRING)',
    );
  });
});
