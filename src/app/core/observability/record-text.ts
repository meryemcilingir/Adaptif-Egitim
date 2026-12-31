import { tx, txEnum } from '../api/server-text';
import { PUBLISH_STATES, PublishState } from '../../features/adaptive-learning/models/common.model';
import { USER_STATES } from '../../features/adaptive-learning/models/user.model';
import type { SessionTimelineEvent } from '../../features/adaptive-learning/models/exam-session.model';
import type { Semester } from '../../features/adaptive-learning/domain/academic-term.rules';

/**
 * Kayıtlara yazılmış insan-okur metinlerinin etkin dildeki karşılığı.
 *
 * Bazı kayıtlar çalışma anında metinle yazılır ve veritabanında Türkçe durur:
 * oturum olaylarının açıklaması, denetim kaydındaki alan adları/değerleri ve
 * sistem gerekçeleri, soru sürüm notları, puan değişikliği gerekçeleri, dönem
 * adları. Şema değişmez; metin kayıttaki TÜRDEN (olay türü, denetim eylemi ve
 * alanı, dönem yılı/yarıyılı) çevrilir. Türü bilinmeyen ya da kullanıcının
 * kendisinin yazdığı metin olduğu gibi gösterilir: saklanan metin her zaman
 * yedektir.
 *
 * Fonksiyonlar `tx()`/`txEnum()` döndürür: arayüzde doğrudan etkin dildeki düz
 * metindir (istemci çevirmeni, reaktif), sunucuda kod + Türkçe yedek taşır
 * (panel etkinlik akışı gibi sunucunun kurduğu metinler için). Bu dosya backend
 * ile ortaktır (`sync-shared`): Angular'a bağımlı olamaz.
 *
 * Dinamik anahtar tabloları (`AUDIT_FIELDS`, `VERSION_NOTES`…) iki dilde de
 * bulunmalıdır; bunu `backend/src/common/i18n/record-text.spec.ts` denetler.
 */

/* ── Oturum zaman çizelgesi ──────────────────────────────────────────────── */

/** Açıklaması yalnızca türüne bağlı olan olaylar (`records.timeline.<tür>`). */
export const TIMELINE_DETAIL_KINDS = [
  'started',
  'autosave',
  'offline',
  'reconnected',
  'submitted',
  'expired',
] as const;

/** Açıklaması soru numarası olan olaylar (`records.timeline.question`). */
const QUESTION_EVENT_KINDS: ReadonlySet<string> = new Set([
  'answered',
  'updated',
  'flagged',
  'unflagged',
]);

/**
 * Oturum olayının açıklaması. Soru olaylarında numara, sınavdaki sıradan gelir
 * (`questionNumber`); bulunamazsa saklanan açıklama gösterilir.
 */
export function timelineDetailText(
  event: Pick<SessionTimelineEvent, 'kind' | 'detail'>,
  questionNumber: number | null,
): string {
  if (QUESTION_EVENT_KINDS.has(event.kind)) {
    return questionNumber === null
      ? event.detail
      : tx('records.timeline.question', event.detail, { n: questionNumber });
  }
  return (TIMELINE_DETAIL_KINDS as readonly string[]).includes(event.kind)
    ? txEnum('records.timeline', event.kind, event.detail)
    : event.detail;
}

/* ── Denetim kaydı ───────────────────────────────────────────────────────── */

/** Denetim değişikliklerinde yazılan alanlar (`records.auditField.<alan>`). */
export const AUDIT_FIELDS = [
  'archivedAt',
  'blueprintId',
  'category',
  'closesAt',
  'code',
  'cohortId',
  'cohortIds',
  'coordinatorName',
  'courseId',
  'department',
  'description',
  'difficulty',
  'durationMinutes',
  'email',
  'endDate',
  'estimatedDurationHours',
  'estimatedDurationMinutes',
  'estimatedSolveTimeSeconds',
  'explanation',
  'failedLoginCount',
  'fullName',
  'instructorName',
  'level',
  'name',
  'opensAt',
  'outcomeId',
  'outcomeIds',
  'permissions',
  'points',
  'prerequisiteIds',
  'primaryRole',
  'programId',
  'questionCount',
  'recipientCount',
  'resourceUrl',
  'roles',
  'startDate',
  'state',
  'stem',
  'tags',
  'targetDurationMinutes',
  'targetTotalPoints',
  'thumbnailUrl',
  'title',
  'totalPoints',
  'totalScore',
  'type',
  'username',
  'weight',
  // Sistem ayarları
  'platformName',
  'logoInitials',
  'timeZone',
  'language',
  'examDurationMinutes',
  'autosaveSeconds',
  'regradeEnabled',
  'emailEnabled',
  'systemNotificationsEnabled',
  'sessionTimeoutMinutes',
  'passwordMinLength',
  'passwordRequireNumber',
  'passwordRequireUppercase',
  'passwordRequireSymbol',
  'loginAttempts',
  'dataRetentionMonths',
  'exportRowLimit',
] as const;

/**
 * Aynı alan adı kayıt türüne göre farklı anlam taşır (kullanıcının "title"ı
 * ünvandır, sorunun "level"ı Bloom seviyesidir): `records.auditField.<Tür>.<alan>`.
 */
export const AUDIT_FIELD_OVERRIDES: Readonly<Record<string, readonly string[]>> = {
  User: ['title'],
  Exam: ['title'],
  Question: ['level', 'type'],
  ContentItem: ['level', 'type'],
  LearningOutcome: ['level'],
};

const AUDIT_FIELD_SET: ReadonlySet<string> = new Set(AUDIT_FIELDS);

/** Değişikliğin alan adı; bilinmeyen alanda saklanan etiket. */
export function auditFieldText(targetType: string, field: string, stored: string): string {
  if (AUDIT_FIELD_OVERRIDES[targetType]?.includes(field)) {
    return txEnum('records.auditField', `${targetType}.${field}`, stored);
  }
  return AUDIT_FIELD_SET.has(field) ? txEnum('records.auditField', field, stored) : stored;
}

/** Yayın durumlarının saklanan Türkçe etiketleri (eski kayıtlar durumu etiketle yazar). */
const PUBLISH_STATE_BY_TURKISH: Readonly<Record<string, PublishState>> = {
  Taslak: 'DRAFT',
  İncelemede: 'REVIEW',
  Yayında: 'PUBLISHED',
  Arşiv: 'ARCHIVED',
};

/**
 * Değişikliğin eski/yeni değeri. Yalnızca sistemin yazdığı metinler çevrilir:
 * durum (kod ya da Türkçe etiket) ve izin sayısı ("12 izin"). Diğer değerler
 * kullanıcının verisidir ve olduğu gibi gösterilir.
 */
export function auditValueText(field: string, value: string | null): string | null {
  if (value === null) return null;
  if (field === 'state') {
    const publish = (PUBLISH_STATES as readonly string[]).includes(value)
      ? value
      : PUBLISH_STATE_BY_TURKISH[value];
    if (publish) return txEnum('enums.publishState', publish, value);
    if ((USER_STATES as readonly string[]).includes(value)) {
      return txEnum('enums.userState', value, value);
    }
    return value;
  }
  if (field === 'permissions') {
    const match = /^(\d+) izin$/.exec(value);
    if (match) return tx('records.permissionCount', value, { count: Number(match[1]) });
  }
  return value;
}

/**
 * Denetim gerekçesi. Sistemin yazdığı sabit gerekçeler eyleme göre tanınır;
 * kullanıcının yazdığı gerekçe olduğu gibi gösterilir.
 */
export function auditReasonText(action: string, reason: string | null): string | null {
  if (reason === null) return null;
  if (action === 'attempt.released' && reason === 'Sonuç öğrenciye açıldı') {
    return tx('records.auditReason.resultReleased', reason);
  }
  if (action === 'question.deleted' && reason === 'Toplu silme.') {
    return tx('records.auditReason.bulkDelete', reason);
  }
  if (action === 'exam.duplicated' && reason.startsWith(COPIED_FROM_PREFIX)) {
    return tx('records.auditReason.copiedFrom', reason, {
      title: reason.slice(COPIED_FROM_PREFIX.length),
    });
  }
  return reason;
}

const COPIED_FROM_PREFIX = 'Kaynak: ';

/* ── Soru sürüm notları ve puan gerekçeleri ──────────────────────────────── */

/**
 * Sürüm notunun TÜRÜ saklanmaz; sistemin yazdığı sabit notlar (ve demo
 * verisinin notları, iki dilde) metinden tanınır. Kullanıcının yazdığı not
 * olduğu gibi gösterilir. Anahtar: `records.versionNote.<ad>`.
 */
export const VERSION_NOTES: Readonly<Record<string, string>> = {
  'İlk yayın.': 'firstRelease',
  'First release.': 'firstRelease',
  'Toplu yayınlama.': 'bulkPublish',
  'Yayına alındı.': 'published',
  'Değişiklik notu girilmedi.': 'noNote',
  'Soru kökü sadeleştirildi.': 'simplifiedStem',
  'Simplified the question stem.': 'simplifiedStem',
  'Çeldirici metni netleştirildi.': 'clarifiedDistractor',
  'Clarified the distractor text.': 'clarifiedDistractor',
  'Puan değeri güncellendi.': 'updatedPoints',
  'Updated the point value.': 'updatedPoints',
  'Kazanım eşleştirmesi düzeltildi.': 'fixedOutcomeMapping',
  'Fixed the outcome mapping.': 'fixedOutcomeMapping',
};

export function versionNoteText(note: string): string {
  const key = VERSION_NOTES[note];
  return key ? txEnum('records.versionNote', key, note) : note;
}

/** Puan değişikliğinin sistem gerekçeleri (`records.scoreReason.<ad>`); diğerleri kullanıcı metnidir. */
export const SCORE_REASONS: Readonly<Record<string, string>> = {
  'İlk değerlendirme': 'firstGrading',
  'First grading': 'firstGrading',
  'İkinci değerlendirme': 'secondGrading',
  'Second grading': 'secondGrading',
};

export function scoreReasonText(reason: string): string {
  const key = SCORE_REASONS[reason];
  return key ? txEnum('records.scoreReason', key, reason) : reason;
}

/* ── Dönem adı ───────────────────────────────────────────────────────────── */

/**
 * Dönem adı hiçbir zaman elle yazılmaz (`termName()`): yıl ve yarıyıldan
 * etkin dilde yeniden kurulur ("2025-2026 Spring"). `stored` yedektir.
 */
export function termNameText(
  term: { readonly academicYear: string; readonly semester: Semester },
  stored: string,
): string {
  return tx('records.termName', stored, {
    year: term.academicYear,
    semester: txEnum('enums.semester', term.semester, stored),
  });
}
