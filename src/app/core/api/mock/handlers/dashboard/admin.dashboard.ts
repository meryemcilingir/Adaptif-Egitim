import {
  CategoryValue,
  RankedEntry,
  TimeSeriesPoint,
} from '../../../../../features/adaptive-learning/models/analytics.model';
import { ROLE_LABELS, Role, ROLES } from '../../../../auth/permission.model';
import { AUDIT_ACTION_LABELS, AuditAction } from '../../../../observability/audit.model';
import {
  AdminDashboard,
  QuickAction,
  StatisticEntry,
  SystemHealthEntry,
} from '../../../../../features/adaptive-learning/models/dashboard.model';
import { COLLECTION_NAMES } from '../../db/db-schema';
import {
  DashboardScope,
  buildNotifications,
  buildRecentActivity,
  kpi,
  percent,
} from './dashboard-context';
import { tx, txEnum } from '../../../server-text';

/** Koleksiyon adlarının okunabilir karşılıkları — depolama dağılımı listesinde kullanılır. */
const COLLECTION_LABELS: Partial<Record<string, string>> = {
  users: tx('server.collections.users', 'Kullanıcılar'),
  courses: tx('server.collections.courses', 'Dersler'),
  outcomes: tx('server.collections.outcomes', 'Kazanımlar'),
  contents: tx('server.collections.contents', 'İçerikler'),
  contentProgress: tx('server.collections.contentProgress', 'İçerik ilerlemesi'),
  questions: tx('server.collections.questions', 'Sorular'),
  questionVersions: tx('server.collections.questionVersions', 'Soru versiyonları'),
  exams: tx('server.collections.exams', 'Sınavlar'),
  attempts: tx('server.collections.attempts', 'Sınav denemeleri'),
  masteryScores: tx('server.collections.masteryScores', 'Ustalık skorları'),
  recommendations: tx('server.collections.recommendations', 'Öneriler'),
  itemAnalyses: tx('server.collections.itemAnalyses', 'Madde analizleri'),
  auditEvents: tx('server.collections.auditEvents', 'Denetim kayıtları'),
  notifications: tx('server.collections.notifications', 'Bildirimler'),
};

/**
 * Platform yöneticisi paneli: kullanıcı dağılımı, denetim akışı ve sistem durumu.
 * Tek rol olarak tüm veriye erişir; bu yüzden kapsam daraltması uygulanmaz.
 */
export function buildAdminDashboard(scope: DashboardScope): AdminDashboard {
  const { db, caller } = scope;

  const users = db.collection('users').all();
  const auditEvents = db.collection('auditEvents').all();
  const sessions = db.collection('sessions').all();
  const activeSessions = sessions.filter((session) => session.state === 'IN_PROGRESS');

  const auditTrend = buildAuditTrend(auditEvents);

  return {
    role: 'PLATFORM_ADMIN',
    generatedAt: scope.nowIso,
    headline: tx('server.dashboard.admin.headline', 'Platform durumu'),
    subline: tx(
      'server.dashboard.admin.subline',
      `${users.length} kullanıcı · ${auditEvents.length} denetim kaydı`,
      { usersCount: users.length, auditEventsCount: auditEvents.length },
    ),

    kpis: [
      kpi({
        key: 'users',
        label: tx('server.dashboard.admin.kpi.users', 'Toplam kullanıcı'),
        value: users.length,
        icon: 'users',
        caption: tx(
          'server.dashboard.admin.kpi.usersCaption',
          `${users.filter((user) => user.state === 'ACTIVE').length} aktif hesap`,
          { count: users.filter((user) => user.state === 'ACTIVE').length },
        ),
        series: buildUsersByRole(users).map((entry) => entry.value),
      }),
      kpi({
        key: 'audit',
        label: tx('server.dashboard.admin.kpi.audit', 'Denetim kaydı'),
        value: auditEvents.length,
        icon: 'scroll-text',
        caption: tx('server.dashboard.admin.kpi.auditCaption', 'Tüm kritik işlemler kayıt altında'),
        series: auditTrend.map((point) => point.value),
      }),
      kpi({
        key: 'active-sessions',
        label: tx('server.dashboard.admin.kpi.activeSessions', 'Aktif sınav oturumu'),
        value: activeSessions.length,
        icon: 'timer',
        caption: tx(
          'server.dashboard.admin.kpi.activeSessionsCaption',
          `${sessions.length} toplam oturum kaydı`,
          { sessionsCount: sessions.length },
        ),
        series: [activeSessions.length],
      }),
      kpi({
        key: 'courses',
        label: tx('server.dashboard.admin.kpi.courses', 'Ders sayısı'),
        value: scope.courses.length,
        icon: 'library',
        caption: tx(
          'server.dashboard.admin.kpi.coursesCaption',
          `${db.collection('programs').count()} program`,
          { count: db.collection('programs').count() },
        ),
        series: scope.courses.map((course) => course.enrolledCount),
      }),
    ],

    quickActions: buildQuickActions(auditEvents.length),
    notifications: buildNotifications(db, caller.userId),
    recentActivity: buildRecentActivity(db, () => true, 6),
    statistics: buildStatistics(scope, users.length, auditEvents.length),

    auditByAction: buildAuditByAction(auditEvents),
    auditTrend,
    systemHealth: buildSystemHealth(scope, activeSessions.length),
    recentAudit: buildRecentActivity(db, () => true, 10),
    storageBreakdown: buildStorageBreakdown(scope),
  };
}

/*
 * Yöneticinin panele girer girmez yapabileceği işler.
 *
 * Önceki liste geliştirici paneli, madde analizi ve cohort analitiği
 * gösteriyordu; bunlar yöneticinin günlük işi değil, teşhis ve analiz
 * ekranlarıdır. Panelin ilk ekranı kullanıcı, rol, dönem, duyuru ve ayar
 * yönetimini sunar — yönetim panosundaki (`/admin`) hızlı işlemlerle aynı
 * kümedir, böylece iki ekran farklı şey önermez.
 */
function buildQuickActions(auditCount: number): QuickAction[] {
  return [
    {
      id: 'users',
      label: tx('server.quickActions.users.label', 'Kullanıcılar'),
      description: tx('server.quickActions.users.description', 'Hesap aç, rol ve program ata'),
      icon: 'user-round',
      link: '/admin/users',
      badge: null,
      tone: 'primary',
    },
    {
      id: 'roles',
      label: tx('server.quickActions.roles.label', 'Roller ve izinler'),
      description: tx('server.quickActions.roles.description', 'Yetki matrisini düzenle'),
      icon: 'shield-check',
      link: '/admin/roles',
      badge: null,
      tone: 'primary',
    },
    {
      id: 'terms',
      label: tx('server.quickActions.terms.label', 'Akademik dönemler'),
      description: tx('server.quickActions.terms.description', 'Dönem tanımla, tarihleri düzenle'),
      icon: 'calendar',
      link: '/admin/terms',
      badge: null,
      tone: 'info',
    },
    {
      id: 'notifications',
      label: tx('server.quickActions.notifications.label', 'Bildirim merkezi'),
      description: tx(
        'server.quickActions.notifications.description',
        'Role, gruba veya herkese duyuru ilet',
      ),
      icon: 'bell',
      link: '/admin/notifications',
      badge: null,
      tone: 'info',
    },
    {
      id: 'settings',
      label: tx('server.quickActions.settings.label', 'Sistem ayarları'),
      description: tx(
        'server.quickActions.settings.description',
        'Platform, sınav ve güvenlik parametreleri',
      ),
      icon: 'settings',
      link: '/admin/settings',
      badge: null,
      tone: 'neutral',
    },
    {
      id: 'audit-log',
      label: tx('server.quickActions.auditLog.label', 'Denetim kaydı'),
      description: tx('server.quickActions.auditLog.description', 'Kim, ne zaman, ne yaptı'),
      icon: 'scroll-text',
      link: '/audit-log',
      badge: auditCount > 0 ? auditCount : null,
      tone: 'neutral',
    },
  ];
}

/*
 * "Rol dağılımı" grafiği panelden kaldırıldı, ancak bu dağılım "Toplam
 * kullanıcı" kartının sparkline'ını besliyor; bu yüzden yardımcı duruyor.
 */
function buildUsersByRole(users: readonly { roles: readonly Role[] }[]): CategoryValue[] {
  return ROLES.map((role) => ({
    label: txEnum('roles', role, ROLE_LABELS[role]),
    value: users.filter((user) => user.roles.includes(role)).length,
  })).filter((entry) => entry.value > 0);
}

function buildAuditByAction(events: readonly { action: AuditAction }[]): CategoryValue[] {
  const counts = new Map<AuditAction, number>();
  for (const event of events) {
    counts.set(event.action, (counts.get(event.action) ?? 0) + 1);
  }

  return [...counts.entries()]
    .map(([action, value]) => ({
      label: txEnum('enums.auditAction', action, AUDIT_ACTION_LABELS[action] ?? action),
      value,
    }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 6);
}

function buildAuditTrend(events: readonly { createdAt: string }[]): TimeSeriesPoint[] {
  const buckets = new Map<string, number>();
  for (const event of events) {
    const key = event.createdAt.slice(0, 10);
    buckets.set(key, (buckets.get(key) ?? 0) + 1);
  }

  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .slice(-14)
    .map(([date, value]) => ({ date, value, sampleSize: value }));
}

function buildSystemHealth(scope: DashboardScope, activeSessions: number): SystemHealthEntry[] {
  const draftCourses = scope.courses.filter((course) => course.state !== 'PUBLISHED').length;
  const orphanQuestions = scope.db
    .collection('questions')
    .count((question) => question.outcomeIds.length === 0);
  const flagged = scope.db.collection('itemAnalyses').count((item) => item.flags.length > 0);

  return [
    {
      label: tx('server.health.dataIntegrity.label', 'Veri bütünlüğü'),
      value:
        orphanQuestions === 0
          ? tx('server.health.dataIntegrity.ok', 'Sorunsuz')
          : tx('server.health.dataIntegrity.orphans', `${orphanQuestions} kopuk kayıt`, {
              orphanQuestions,
            }),
      tone: orphanQuestions === 0 ? 'success' : 'danger',
      hint: tx('server.health.dataIntegrity.hint', 'Kazanıma bağlanmamış sorular'),
    },
    {
      label: tx('server.health.activeSessions.label', 'Aktif oturum'),
      value: String(activeSessions),
      tone: activeSessions > 0 ? 'info' : 'neutral',
      hint: tx('server.health.activeSessions.hint', 'Devam eden sınav oturumları'),
    },
    {
      label: tx('server.health.unpublishedCourses.label', 'Yayın bekleyen ders'),
      value: String(draftCourses),
      tone: draftCourses > 0 ? 'warning' : 'success',
      hint: tx('server.health.unpublishedCourses.hint', 'Taslak veya incelemede'),
    },
    {
      label: tx('server.health.flaggedItems.label', 'İnceleme bekleyen madde'),
      value: String(flagged),
      tone: flagged > 0 ? 'warning' : 'success',
      hint: tx('server.health.flaggedItems.hint', 'Kalite eşiği dışında kalan sorular'),
    },
  ];
}

/** Koleksiyon büyüklüklerinin göreli dağılımı — veri hacmini görünür kılar. */
function buildStorageBreakdown(scope: DashboardScope): RankedEntry[] {
  const counts = COLLECTION_NAMES.map((name) => ({
    name,
    count: scope.db.collection(name).count(),
  }));

  const max = Math.max(1, ...counts.map((entry) => entry.count));

  return counts
    .filter((entry) => entry.count > 0)
    .sort((a, b) => b.count - a.count)
    .slice(0, 8)
    .map((entry) => ({
      id: entry.name,
      label: COLLECTION_LABELS[entry.name] ?? entry.name,
      sublabel: tx('server.dashboard.admin.storageRecords', `${entry.count} kayıt`, {
        count: entry.count,
      }),
      value: entry.count,
      unit: '',
      ratio: percent(entry.count, max),
      tone: 'info',
    }));
}

function buildStatistics(
  scope: DashboardScope,
  userCount: number,
  auditCount: number,
): StatisticEntry[] {
  return [
    {
      label: tx('server.dashboard.admin.stats.auditPerUser', 'Kullanıcı başına denetim kaydı'),
      value: (auditCount / Math.max(1, userCount)).toFixed(1),
      hint: tx('server.dashboard.admin.stats.auditPerUserHint', 'İşlem yoğunluğu göstergesi'),
    },
    {
      label: tx('server.dashboard.admin.stats.totalRecords', 'Toplam kayıt'),
      value: String(
        COLLECTION_NAMES.reduce((sum, name) => sum + scope.db.collection(name).count(), 0),
      ),
      hint: tx('server.dashboard.admin.stats.totalRecordsHint', 'Tüm koleksiyonlar'),
    },
    {
      label: tx('server.dashboard.admin.stats.attempts', 'Sınav denemesi'),
      value: String(scope.db.collection('attempts').count()),
      hint: tx('server.dashboard.admin.stats.attemptsHint', 'Tamamlanmış oturum sonuçları'),
    },
    {
      label: tx('server.dashboard.admin.stats.questionBank', 'Soru bankası'),
      value: String(scope.db.collection('questions').count()),
      hint: tx('server.dashboard.admin.stats.questionBankHint', 'Tüm durumlar dâhil'),
    },
  ];
}
