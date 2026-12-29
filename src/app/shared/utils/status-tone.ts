import { BadgeTone } from '../components/app-status-badge/app-status-badge.component';
import { AppIconName } from '../icons/app-icons';
import { t } from '../../core/i18n/active-lang';

/**
 * Durum → rozet görünümü eşlemesi (DESIGN_SYSTEM.md §12).
 *
 * TEK doğruluk kaynağı: aynı durum uygulamanın her yerinde aynı renk ve
 * aynı etiketle görünür. Ekranlar kendi eşlemesini yazmaz.
 */
export interface StatusPresentation {
  readonly label: string;
  readonly tone: BadgeTone;
  readonly icon: AppIconName | null;
}

/** Etiket `status.<DURUM>` çeviri anahtarından gelir; burada yalnızca görünüm durur. */
const PRESENTATIONS: Readonly<Record<string, Omit<StatusPresentation, 'label'>>> = {
  DRAFT: { tone: 'neutral', icon: 'pencil-line' },
  REVIEW: { tone: 'warning', icon: 'eye' },
  PUBLISHED: { tone: 'success', icon: 'circle-check-big' },
  SCHEDULED: { tone: 'info', icon: 'calendar' },
  ACTIVE: { tone: 'primary', icon: 'activity' },
  IN_PROGRESS: { tone: 'primary', icon: 'activity' },
  BLUEPRINT_OK: { tone: 'info', icon: 'check' },
  CLOSED: { tone: 'neutral', icon: 'lock' },
  SUBMITTED: { tone: 'neutral', icon: 'check' },
  AUTO_GRADED: { tone: 'info', icon: 'check' },
  PENDING_MANUAL: { tone: 'warning', icon: 'clipboard-list' },
  GRADED: { tone: 'success', icon: 'circle-check-big' },
  RELEASED: { tone: 'success', icon: 'circle-check-big' },
  UNDER_REVIEW: { tone: 'warning', icon: 'eye' },
  EXPIRED: { tone: 'danger', icon: 'clock' },
  TERMINATED: { tone: 'danger', icon: 'octagon-x' },
  PAUSED: { tone: 'warning', icon: 'wifi-off' },
  NOT_STARTED: { tone: 'neutral', icon: null },
  ARCHIVED: { tone: 'neutral', icon: 'archive' },
  LOCAL: { tone: 'neutral', icon: null },
  SYNCING: { tone: 'info', icon: 'loader-circle' },
  SYNCED: { tone: 'success', icon: 'check' },
  CONFLICT: { tone: 'danger', icon: 'triangle-alert' },
  FAILED: { tone: 'danger', icon: 'circle-alert' },
  not_started: { tone: 'neutral', icon: null },
  locked: { tone: 'warning', icon: 'lock' },
  recommended: { tone: 'info', icon: 'sparkles' },
  in_progress: { tone: 'primary', icon: 'activity' },
  completed: { tone: 'success', icon: 'circle-check-big' },
};

const UNKNOWN: Omit<StatusPresentation, 'label'> = { tone: 'neutral', icon: null };

/** Etiket etkin dildedir; `computed()` / şablon içinde dil değişimini izler. */
export function statusPresentation(status: string): StatusPresentation {
  const known = PRESENTATIONS[status];
  return known
    ? { ...known, label: t(`status.${status}`) }
    : { ...UNKNOWN, label: t('status.UNKNOWN') };
}
