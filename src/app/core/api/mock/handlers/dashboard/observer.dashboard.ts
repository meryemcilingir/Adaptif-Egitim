import {
  CategoryValue,
  RankedEntry,
} from '../../../../../features/adaptive-learning/models/analytics.model';
import {
  ObserverDashboard,
  QuickAction,
  StatisticEntry,
} from '../../../../../features/adaptive-learning/models/dashboard.model';
import {
  DashboardScope,
  average,
  buildNotifications,
  buildRecentActivity,
  buildScoreTrend,
  buildUpcomingExams,
  kpi,
  percent,
} from './dashboard-context';
import { MIN_COHORT_SIZE } from './program-manager.dashboard';
import { tx } from '../../../server-text';

/**
 * Gözlemci paneli: yalnızca yetkili cohort'lar için SALT OKUNUR özet.
 *
 * Gizlilik kuralı burada özellikle görünür kılınır: eşiğin altındaki gruplar
 * hem gizlenir hem de "hangi gruplar gizlendi" bilgisi açıkça raporlanır (BR-17).
 */
export function buildObserverDashboard(scope: DashboardScope): ObserverDashboard {
  const { db, caller } = scope;

  const visibleCohorts = scope.cohorts.filter(
    (cohort) => cohort.studentIds.length >= MIN_COHORT_SIZE,
  );
  const suppressed = scope.cohorts.filter((cohort) => cohort.studentIds.length < MIN_COHORT_SIZE);

  const visibleStudentIds = new Set(visibleCohorts.flatMap((cohort) => cohort.studentIds));
  const visibleAttempts = scope.attempts.filter((attempt) =>
    visibleStudentIds.has(attempt.studentId),
  );
  const visibleMastery = scope.mastery.filter((score) => visibleStudentIds.has(score.studentId));

  const completed = scope.progress.filter((item) => item.state === 'completed').length;

  return {
    role: 'OBSERVER',
    generatedAt: scope.nowIso,
    headline: tx('server.dashboard.observer.headline', 'İzleme özeti'),
    subline: tx(
      'server.dashboard.observer.subline',
      `${visibleCohorts.length} cohort görüntüleniyor · salt okunur`,
      { visibleCohortsCount: visibleCohorts.length },
    ),

    kpis: [
      kpi({
        key: 'cohort-count',
        label: tx('server.dashboard.observer.kpi.cohorts', 'İzlenen cohort'),
        value: visibleCohorts.length,
        icon: 'users',
        caption: tx(
          'server.dashboard.observer.kpi.cohortsCaption',
          `${suppressed.length} grup gizlilik eşiği altında`,
          { suppressedCount: suppressed.length },
        ),
        series: visibleCohorts.map((cohort) => cohort.studentIds.length),
      }),
      kpi({
        key: 'observed-mastery',
        label: tx('server.dashboard.observer.kpi.mastery', 'Ortalama ustalık'),
        value: average(visibleMastery.map((score) => score.score)),
        unit: '%',
        icon: 'target',
        caption: tx(
          'server.dashboard.observer.kpi.masteryCaption',
          `${visibleMastery.length} kazanım ölçümü`,
          { visibleMasteryCount: visibleMastery.length },
        ),
        series: visibleMastery.map((score) => score.score),
      }),
      kpi({
        key: 'observed-score',
        label: tx('server.dashboard.observer.kpi.examScore', 'Sınav başarı ortalaması'),
        value: average(visibleAttempts.map((attempt) => attempt.scorePercent)),
        unit: '%',
        icon: 'trending-up',
        caption: tx(
          'server.dashboard.observer.kpi.examScoreCaption',
          `${visibleAttempts.length} deneme`,
          { visibleAttemptsCount: visibleAttempts.length },
        ),
        series: visibleAttempts.map((attempt) => attempt.scorePercent),
      }),
      kpi({
        key: 'completion',
        label: tx('server.dashboard.observer.kpi.content', 'İçerik tamamlama'),
        value: percent(completed, Math.max(1, scope.progress.length)),
        unit: '%',
        icon: 'circle-check-big',
        caption: tx(
          'server.dashboard.observer.kpi.contentCaption',
          `${completed} içerik tamamlandı`,
          { completed },
        ),
        series: scope.progress.map((item) => item.completionPercent),
      }),
    ],

    quickActions: buildQuickActions(),
    notifications: buildNotifications(db, caller.userId),
    recentActivity: buildRecentActivity(db, () => true, 6),
    statistics: buildStatistics(scope, visibleAttempts, suppressed.length),

    cohortComparison: buildCohortComparison(visibleCohorts, visibleMastery),
    completionTrend: buildScoreTrend(visibleAttempts, 10),
    outcomeCoverage: buildOutcomeCoverage(visibleMastery),
    upcomingExams: buildUpcomingExams(scope, 4),
    suppressedCohorts: suppressed.map((cohort) => cohort.name),
    minCohortSize: MIN_COHORT_SIZE,
  };
}

function buildQuickActions(): QuickAction[] {
  return [
    {
      id: 'cohort-analytics',
      label: tx('server.quickActions.cohortReports.label', 'Cohort raporları'),
      description: tx(
        'server.quickActions.cohortReports.description',
        'Gruplar arası karşılaştırma',
      ),
      icon: 'users',
      link: '/cohort-analytics',
      badge: null,
      tone: 'primary',
    },
    /*
     * Kısayollar Gözlemci'nin ERİŞEBİLDİĞİ ekranlarla sınırlıdır: ders kataloğu
     * (`/courses`) ve sınav yönetimi (`/exams`) bu rolün kapsamı dışındadır
     * (RolesPermissions.md — Gözlemci: Panel, Cohort'lar, Analitik, Raporlar),
     * o rotalara giden kartlar 403 sayfasına düşerdi.
     */
    {
      id: 'analytics',
      label: tx('server.quickActions.analytics.label', 'Analitik'),
      description: tx('server.quickActions.analytics.description', 'Başarı ve ustalık özeti'),
      icon: 'chart-column',
      link: '/analytics',
      badge: null,
      tone: 'info',
    },
    {
      id: 'reports',
      label: tx('server.quickActions.savedReports.label', 'Kayıtlı raporlar'),
      description: tx(
        'server.quickActions.savedReports.description',
        'Paylaşılan rapor görünümleri',
      ),
      icon: 'file-text',
      link: '/analytics/reports',
      badge: null,
      tone: 'neutral',
    },
  ];
}

function buildCohortComparison(
  cohorts: readonly { name: string; studentIds: readonly string[] }[],
  mastery: readonly { studentId: string; score: number }[],
): CategoryValue[] {
  return cohorts.map((cohort) => ({
    label: cohort.name,
    value: average(
      mastery.filter((score) => cohort.studentIds.includes(score.studentId)).map((s) => s.score),
    ),
  }));
}

function buildOutcomeCoverage(
  mastery: readonly {
    outcomeId: string;
    outcomeCode: string;
    outcomeTitle: string;
    score: number;
  }[],
): RankedEntry[] {
  const grouped = new Map<string, { code: string; title: string; scores: number[] }>();

  for (const score of mastery) {
    const entry = grouped.get(score.outcomeId) ?? {
      code: score.outcomeCode,
      title: score.outcomeTitle,
      scores: [],
    };
    entry.scores.push(score.score);
    grouped.set(score.outcomeId, entry);
  }

  return [...grouped.entries()]
    .map(([outcomeId, entry]) => {
      const value = average(entry.scores);
      return {
        id: outcomeId,
        label: entry.code,
        sublabel: entry.title,
        value,
        unit: '%',
        ratio: value,
        tone: value < 35 ? 'danger' : value < 60 ? 'warning' : value < 80 ? 'info' : 'success',
      } satisfies RankedEntry;
    })
    .sort((a, b) => a.value - b.value)
    .slice(0, 6);
}

function buildStatistics(
  scope: DashboardScope,
  attempts: readonly { passed: boolean }[],
  suppressedCount: number,
): StatisticEntry[] {
  const passed = attempts.filter((attempt) => attempt.passed).length;

  return [
    {
      label: tx('server.dashboard.observer.stats.passRate', 'Geçme oranı'),
      value: tx('server.format.percent', `%${percent(passed, attempts.length)}`, {
        value: percent(passed, attempts.length),
      }),
      hint: tx(
        'server.dashboard.observer.stats.passRateHint',
        `${attempts.length} deneme üzerinden`,
        { attemptsCount: attempts.length },
      ),
    },
    {
      label: tx('server.dashboard.observer.stats.hidden', 'Gizlenen grup'),
      value: String(suppressedCount),
      hint: tx(
        'server.dashboard.observer.stats.hiddenHint',
        `Öğrenci sayısı ${MIN_COHORT_SIZE} altında olanlar`,
        { minSize: MIN_COHORT_SIZE },
      ),
    },
    {
      label: tx('server.dashboard.observer.stats.courses', 'İzlenen ders'),
      value: String(scope.courses.length),
      hint: tx('server.dashboard.observer.stats.coursesHint', 'Yetkili olduğunuz kapsam'),
    },
    {
      label: tx('server.dashboard.observer.stats.access', 'Erişim türü'),
      value: tx('server.dashboard.observer.stats.accessValue', 'Salt okunur'),
      hint: tx('server.dashboard.observer.stats.accessHint', 'Değişiklik yapma yetkiniz yok'),
    },
  ];
}
