/**
 * Backend ile PAYLAŞILAN model/domain dosyalarındaki etiket tabloları — etkin dilde.
 *
 * O dosyalar (`backend/scripts/sync-shared.mjs` ile sunucuya da kopyalanır) Angular'a
 * bağımlı olamaz; Türkçe değerleri sunucu için olduğu gibi kalır. Arayüz aynı adları
 * BURADAN alır: her tablo aynı anahtarlara sahip, okunduğu anda `enums.<tablo>.<değer>`
 * çevirisini döndüren bir görünümdür (`Object.entries`, `Object.keys` da çalışır).
 *
 * Yeni bir etiket tablosu eklenince buraya da bir satır ve `public/i18n/*.json`'a
 * `enums` altında karşılığı eklenir.
 */
import { t } from '../../core/i18n/active-lang';
import {
  PERMISSION_LABELS as PERMISSION_LABELS_SOURCE,
  ROLE_DESCRIPTIONS as ROLE_DESCRIPTIONS_SOURCE,
  ROLE_LABELS as ROLE_LABELS_SOURCE,
} from '../../core/auth/permission.model';
import {
  AUDIT_ACTION_LABELS as AUDIT_ACTION_LABELS_SOURCE,
  AUDIT_MODULE_LABELS as AUDIT_MODULE_LABELS_SOURCE,
} from '../../core/observability/audit.model';
import {
  SEMESTER_LABELS as SEMESTER_LABELS_SOURCE,
  TERM_STATUS_LABELS as TERM_STATUS_LABELS_SOURCE,
} from '../../features/adaptive-learning/domain/academic-term.rules';
import { RANGE_PRESET_LABELS as RANGE_PRESET_LABELS_SOURCE } from '../../features/adaptive-learning/domain/analytics-range';
import { TIMER_THRESHOLD_LABELS as TIMER_THRESHOLD_LABELS_SOURCE } from '../../features/adaptive-learning/domain/exam-clock';
import { NOTIFICATION_AUDIENCE_LABELS as NOTIFICATION_AUDIENCE_LABELS_SOURCE } from '../../features/adaptive-learning/domain/notification-targeting';
import {
  NAVIGATOR_LABELS as NAVIGATOR_LABELS_SOURCE,
  WAITING_PHASE_MESSAGES as WAITING_PHASE_MESSAGES_SOURCE,
} from '../../features/adaptive-learning/domain/session.rules';
import { LANGUAGE_LABELS as LANGUAGE_LABELS_SOURCE } from '../../features/adaptive-learning/domain/system-settings.rules';
import {
  COMPARE_KIND_LABELS as COMPARE_KIND_LABELS_SOURCE,
  OUTCOME_STATUS_LABELS as OUTCOME_STATUS_LABELS_SOURCE,
  REPORT_FREQUENCY_LABELS as REPORT_FREQUENCY_LABELS_SOURCE,
  REPORT_WIDGET_LABELS as REPORT_WIDGET_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/analytics.model';
import {
  ATTEMPT_STATE_LABELS as ATTEMPT_STATE_LABELS_SOURCE,
  REGRADE_STATE_LABELS as REGRADE_STATE_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/attempt.model';
import {
  COGNITIVE_LEVEL_LABELS as COGNITIVE_LEVEL_LABELS_SOURCE,
  DIFFICULTY_LABELS as DIFFICULTY_LABELS_SOURCE,
  PUBLISH_STATE_LABELS as PUBLISH_STATE_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/common.model';
import {
  CONTENT_BULK_ACTION_LABELS as CONTENT_BULK_ACTION_LABELS_SOURCE,
  CONTENT_PROGRESS_LABELS as CONTENT_PROGRESS_LABELS_SOURCE,
  CONTENT_TYPE_LABELS as CONTENT_TYPE_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/content-item.model';
import {
  COURSE_CATEGORY_LABELS as COURSE_CATEGORY_LABELS_SOURCE,
  COURSE_LEVEL_LABELS as COURSE_LEVEL_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/course.model';
import {
  SESSION_STATE_LABELS as SESSION_STATE_LABELS_SOURCE,
  TIMELINE_LABELS as TIMELINE_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/exam-session.model';
import {
  EXAM_RUNTIME_LABELS as EXAM_RUNTIME_LABELS_SOURCE,
  EXAM_STATE_LABELS as EXAM_STATE_LABELS_SOURCE,
  EXAM_WIZARD_STEP_HINTS as EXAM_WIZARD_STEP_HINTS_SOURCE,
  EXAM_WIZARD_STEP_LABELS as EXAM_WIZARD_STEP_LABELS_SOURCE,
} from '../../features/adaptive-learning/models/exam.model';
import { ITEM_FLAG_LABELS as ITEM_FLAG_LABELS_SOURCE } from '../../features/adaptive-learning/models/item-analysis.model';
import { MASTERY_BAND_LABELS as MASTERY_BAND_LABELS_SOURCE } from '../../features/adaptive-learning/models/mastery.model';
import { NOTIFICATION_PRESENTATION as NOTIFICATION_PRESENTATION_SOURCE } from '../../features/adaptive-learning/models/notification.model';
import {
  ATTACHMENT_KIND_LABELS as ATTACHMENT_KIND_LABELS_SOURCE,
  QUESTION_BULK_ACTION_LABELS as QUESTION_BULK_ACTION_LABELS_SOURCE,
  QUESTION_REVIEW_STATUS_LABELS as QUESTION_REVIEW_STATUS_LABELS_SOURCE,
  QUESTION_STATE_LABELS as QUESTION_STATE_LABELS_SOURCE,
  QUESTION_TYPE_LABELS as QUESTION_TYPE_LABELS_SOURCE,
  QUESTION_TYPE_META as QUESTION_TYPE_META_SOURCE,
} from '../../features/adaptive-learning/models/question.model';
import { RECOMMENDATION_RULE_LABELS as RECOMMENDATION_RULE_LABELS_SOURCE } from '../../features/adaptive-learning/models/recommendation.model';
import { USER_STATE_LABELS as USER_STATE_LABELS_SOURCE } from '../../features/adaptive-learning/models/user.model';
import {
  CAMPAIGN_KIND_LABELS as CAMPAIGN_KIND_LABELS_SOURCE,
  CAMPAIGN_STATE_LABELS as CAMPAIGN_STATE_LABELS_SOURCE,
  HEALTH_STATE_LABELS as HEALTH_STATE_LABELS_SOURCE,
} from '../../features/administration/models/admin.model';

/** Kaynak tablonun anahtarlarıyla, değeri okunduğu anda çeviren bir görünüm. */
function translated<T extends object>(name: string, source: T, fields?: readonly string[]): T {
  const keys = Object.keys(source);
  const read = (key: string): unknown => {
    const value = (source as Record<string, unknown>)[key];
    if (!fields) return t(`enums.${name}.${key}`);
    const record = { ...(value as object) } as Record<string, unknown>;
    for (const field of fields) record[field] = t(`enums.${name}.${key}.${field}`);
    return record;
  };
  return new Proxy({ ...source } as T, {
    get: (target, key) =>
      typeof key === 'string' && keys.includes(key) ? read(key) : Reflect.get(target, key),
    getOwnPropertyDescriptor: (target, key) =>
      typeof key === 'string' && keys.includes(key)
        ? { value: read(key), enumerable: true, configurable: true, writable: false }
        : Reflect.getOwnPropertyDescriptor(target, key),
  });
}

export const AUDIT_ACTION_LABELS = translated('auditAction', AUDIT_ACTION_LABELS_SOURCE);
export const AUDIT_MODULE_LABELS = translated('auditModule', AUDIT_MODULE_LABELS_SOURCE);

/** Denetim eyleminin modülü, etkin dilde (`auditModuleOf()` Türkçe kaynak etiketi döndürür). */
export function auditModuleLabel(action: string): string {
  const prefix = action.split('.')[0] ?? '';
  return prefix in AUDIT_MODULE_LABELS_SOURCE
    ? AUDIT_MODULE_LABELS[prefix as keyof typeof AUDIT_MODULE_LABELS]
    : t('enums.auditModule.other');
}
export const SEMESTER_LABELS = translated('semester', SEMESTER_LABELS_SOURCE);
export const TERM_STATUS_LABELS = translated('termStatus', TERM_STATUS_LABELS_SOURCE);
export const RANGE_PRESET_LABELS = translated('rangePreset', RANGE_PRESET_LABELS_SOURCE);
export const TIMER_THRESHOLD_LABELS = translated('timerThreshold', TIMER_THRESHOLD_LABELS_SOURCE);
export const NOTIFICATION_AUDIENCE_LABELS = translated(
  'notificationAudience',
  NOTIFICATION_AUDIENCE_LABELS_SOURCE,
);
export const NAVIGATOR_LABELS = translated('navigator', NAVIGATOR_LABELS_SOURCE);
export const LANGUAGE_LABELS = translated('language', LANGUAGE_LABELS_SOURCE);
export const COMPARE_KIND_LABELS = translated('compareKind', COMPARE_KIND_LABELS_SOURCE);
export const OUTCOME_STATUS_LABELS = translated('outcomeStatus', OUTCOME_STATUS_LABELS_SOURCE);
export const REPORT_FREQUENCY_LABELS = translated(
  'reportFrequency',
  REPORT_FREQUENCY_LABELS_SOURCE,
);
export const REPORT_WIDGET_LABELS = translated('reportWidget', REPORT_WIDGET_LABELS_SOURCE);
export const ATTEMPT_STATE_LABELS = translated('attemptState', ATTEMPT_STATE_LABELS_SOURCE);
export const REGRADE_STATE_LABELS = translated('regradeState', REGRADE_STATE_LABELS_SOURCE);
export const COGNITIVE_LEVEL_LABELS = translated('cognitiveLevel', COGNITIVE_LEVEL_LABELS_SOURCE);
export const DIFFICULTY_LABELS = translated('difficulty', DIFFICULTY_LABELS_SOURCE);
export const PUBLISH_STATE_LABELS = translated('publishState', PUBLISH_STATE_LABELS_SOURCE);
export const CONTENT_BULK_ACTION_LABELS = translated(
  'contentBulkAction',
  CONTENT_BULK_ACTION_LABELS_SOURCE,
);
export const CONTENT_PROGRESS_LABELS = translated(
  'contentProgress',
  CONTENT_PROGRESS_LABELS_SOURCE,
);
export const CONTENT_TYPE_LABELS = translated('contentType', CONTENT_TYPE_LABELS_SOURCE);
export const COURSE_CATEGORY_LABELS = translated('courseCategory', COURSE_CATEGORY_LABELS_SOURCE);
export const COURSE_LEVEL_LABELS = translated('courseLevel', COURSE_LEVEL_LABELS_SOURCE);
export const SESSION_STATE_LABELS = translated('sessionState', SESSION_STATE_LABELS_SOURCE);
export const TIMELINE_LABELS = translated('timeline', TIMELINE_LABELS_SOURCE);
export const EXAM_RUNTIME_LABELS = translated('examRuntime', EXAM_RUNTIME_LABELS_SOURCE);
export const EXAM_STATE_LABELS = translated('publishState', EXAM_STATE_LABELS_SOURCE);
export const EXAM_WIZARD_STEP_LABELS = translated('examWizardStep', EXAM_WIZARD_STEP_LABELS_SOURCE);
export const ITEM_FLAG_LABELS = translated('itemFlag', ITEM_FLAG_LABELS_SOURCE);
export const MASTERY_BAND_LABELS = translated('masteryBand', MASTERY_BAND_LABELS_SOURCE);
export const NOTIFICATION_PRESENTATION = translated(
  'notification',
  NOTIFICATION_PRESENTATION_SOURCE,
  ['label'],
);
export const ATTACHMENT_KIND_LABELS = translated('attachmentKind', ATTACHMENT_KIND_LABELS_SOURCE);
export const QUESTION_BULK_ACTION_LABELS = translated(
  'questionBulkAction',
  QUESTION_BULK_ACTION_LABELS_SOURCE,
);
export const QUESTION_REVIEW_STATUS_LABELS = translated(
  'questionReviewStatus',
  QUESTION_REVIEW_STATUS_LABELS_SOURCE,
);
export const QUESTION_STATE_LABELS = translated('publishState', QUESTION_STATE_LABELS_SOURCE);
export const QUESTION_TYPE_META = translated('questionType', QUESTION_TYPE_META_SOURCE, [
  'label',
  'description',
  'shortLabel',
]);
export const RECOMMENDATION_RULE_LABELS = translated(
  'recommendationRule',
  RECOMMENDATION_RULE_LABELS_SOURCE,
);
export const USER_STATE_LABELS = translated('userState', USER_STATE_LABELS_SOURCE);
export const CAMPAIGN_KIND_LABELS = translated('campaignKind', CAMPAIGN_KIND_LABELS_SOURCE);
export const CAMPAIGN_STATE_LABELS = translated('campaignState', CAMPAIGN_STATE_LABELS_SOURCE);
export const HEALTH_STATE_LABELS = translated('healthState', HEALTH_STATE_LABELS_SOURCE);
export const QUESTION_TYPE_LABELS = translatedFrom(QUESTION_TYPE_LABELS_SOURCE, (type) =>
  t(`enums.questionType.${type}.label`),
);

/** Değerleri başka bir çeviri anahtarından gelen tablo (ör. tür adı → `questionType.<tür>.label`). */
function translatedFrom<T extends object>(source: T, label: (key: string) => string): T {
  const keys = Object.keys(source);
  return new Proxy({ ...source } as T, {
    get: (target, key) =>
      typeof key === 'string' && keys.includes(key) ? label(key) : Reflect.get(target, key),
    getOwnPropertyDescriptor: (target, key) =>
      typeof key === 'string' && keys.includes(key)
        ? { value: label(key), enumerable: true, configurable: true, writable: false }
        : Reflect.getOwnPropertyDescriptor(target, key),
  });
}
export const EXAM_WIZARD_STEP_HINTS = translated(
  'examWizardStepHint',
  EXAM_WIZARD_STEP_HINTS_SOURCE,
);
export const WAITING_PHASE_MESSAGES = translated('waitingPhase', WAITING_PHASE_MESSAGES_SOURCE);

/**
 * Sunucunun hazır Türkçe gönderdiği soru türü etiketini (`typeLabel`) etkin dile çevirir.
 *
 * Bazı görünümler (değerlendirme cevabı, panodaki soru kartı) ham `type` alanını
 * taşımıyor; etiket kaynak tablodan geriye eşlenir. Backend ham değeri de
 * gönderdiğinde (3. aşama) bu yardımcı kaldırılabilir. Eşleşme yoksa metin
 * olduğu gibi döner.
 */
export function questionTypeLabelFromServer(label: string): string {
  const entry = Object.entries(QUESTION_TYPE_META_SOURCE).find(([, meta]) => meta.label === label);
  return entry ? t(`enums.questionType.${entry[0]}.label`) : label;
}

/** Sistem rolleri ve izinleri: anahtarlar `roles.*`, `roleDescriptions.*`, `permissions.*` (kök çeviri). */
export const ROLE_LABELS = translatedFrom(ROLE_LABELS_SOURCE, (role) => t(`roles.${role}`));
export const ROLE_DESCRIPTIONS = translatedFrom(ROLE_DESCRIPTIONS_SOURCE, (role) =>
  t(`roleDescriptions.${role}`),
);
export const PERMISSION_LABELS = translatedFrom(PERMISSION_LABELS_SOURCE, (permission) =>
  t(`permissions.${permission}`),
);
