import {
  CONTENT_TYPE_ICONS,
  CONTENT_TYPE_LABELS,
  ContentItem,
  ContentProgress,
  ContentType,
  isAssessmentContent,
} from '../../../../../features/adaptive-learning/models/content-item.model';
import { MatrixData } from '../../../../../features/adaptive-learning/models/analytics.model';
import {
  AchievementCard,
  ActivityEntry,
  ContinueLearningCard,
  DailyGoal,
  DailyGoalTask,
  HeroCard,
  OutcomeHighlight,
  ProgressCard,
  QuickAction,
  RecentContentEntry,
  StatisticEntry,
  StudentDashboard,
  WeeklyProgress,
} from '../../../../../features/adaptive-learning/models/dashboard.model';
import { LearningPath } from '../../../../../features/adaptive-learning/models/learning-path.model';
import { LEARNING_THRESHOLDS } from '../../../../../features/adaptive-learning/domain/learning-rules';
import {
  buildAchievements,
  buildWeeklyStudy,
  calculateStreak,
} from '../../../../../features/adaptive-learning/domain/engagement';
import { AppIconName } from '../../../../../shared/icons/app-icons';
import {
  StudentLearningContext,
  buildStudentLearningContext,
  buildStudentPaths,
  buildStudentRecommendations,
} from '../learning/learning-context';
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
import { txEnum, tx } from '../../../server-text';

const WEEKLY_STUDY_GOAL_MINUTES = 300;
const DAILY_GOAL_MINUTES = 45;
const DAILY_GOAL_MAX_TASKS = 4;
const HEATMAP_PERIODS = ['1. Hafta', '2. Hafta', '3. Hafta', '4. Hafta', '5. Hafta', '6. Hafta'];
const HEATMAP_OUTCOME_LIMIT = 10;
const DAY_MS = 86_400_000;

/**
 * Öğrenci öğrenme paneli (Sprint 4).
 *
 * Adaptif bloklar (öğrenme yolu, öneriler) ile öğrenme yolu ekranı AYNI
 * `learning-context` derlemesini kullanır; iki ekran farklı sonuç gösteremez.
 * Oyunlaştırma göstergeleri gerçek çalışma verisinden türetilir — uydurma sayı
 * üretilmez (`domain/engagement.ts`).
 *
 * Öğrenci yalnızca kendi verisini görür; kapsam `buildScope` ile daraltılmıştır.
 */
export function buildStudentDashboard(scope: DashboardScope): StudentDashboard {
  const { db, caller } = scope;

  const learning = buildStudentLearningContext(db, caller.userId, scope.now);
  const paths = buildStudentPaths(learning);
  const recommendations = buildStudentRecommendations(learning);

  const contentById = new Map(learning.contents.map((content) => [content.id, content] as const));
  const courseCodeById = new Map(
    learning.courses.map((entry) => [entry.course.id, entry.course.code] as const),
  );

  const completedContent = learning.progress.filter((item) => item.state === 'completed');
  const inProgressContent = learning.progress.filter((item) => item.state === 'in_progress');
  const totalMinutes = learning.progress.reduce((sum, item) => sum + item.spentMinutes, 0);

  const streak = calculateStreak(
    learning.progress
      .map((item) => item.lastAccessedAt)
      .filter((value): value is string => value !== null),
    scope.now,
  );
  const weeklyProgress = buildWeeklyProgress(learning, contentById, scope.now);

  // Öğrencinin "aktif" dersi: devam edilebilir adımı olan ilk yol.
  const currentPath = paths.find((path) => path.currentStep !== null) ?? paths[0] ?? null;
  const continueLearning = buildContinueLearning(currentPath, learning, contentById);

  const activeSessions = db
    .collection('sessions')
    .filter((session) => session.studentId === caller.userId && session.state === 'IN_PROGRESS');

  const masteryScores = scope.mastery.map((score) => score.score);
  const averageMastery = average(masteryScores);
  const scoreValues = scope.attempts
    .slice()
    .sort((a, b) => Date.parse(a.submittedAt) - Date.parse(b.submittedAt))
    .map((attempt) => attempt.scorePercent);

  const isNewLearner = learning.progress.length === 0 && scope.attempts.length === 0;

  return {
    role: 'STUDENT',
    generatedAt: scope.nowIso,
    headline: tx('server.dashboard.student.headline', 'Çalışma planın hazır'),
    subline: tx(
      'server.dashboard.student.subline',
      `${learning.courses.length} ders · ${scope.mastery.length} kazanım ölçümü`,
      { coursesCount: learning.courses.length, masteryCount: scope.mastery.length },
    ),

    hero: buildHero(scope, currentPath, continueLearning, streak.currentStreak, isNewLearner),
    continueLearning,
    dailyGoal: buildDailyGoal(currentPath, learning, scope.now),
    streak,
    weeklyProgress,
    achievements: buildAchievementCards(learning, completedContent, paths),

    kpis: [
      kpi({
        key: 'mastery',
        label: tx('server.dashboard.student.kpi.mastery', 'Ortalama ustalık'),
        value: averageMastery,
        unit: '%',
        icon: 'target',
        caption: tx(
          'server.dashboard.student.kpi.masteryCaption',
          `${scope.mastery.length} kazanım ölçümü`,
          { masteryCount: scope.mastery.length },
        ),
        series: masteryScores,
      }),
      kpi({
        key: 'exam-score',
        label: tx('server.dashboard.student.kpi.examScore', 'Sınav başarı ortalaması'),
        value: average(scoreValues),
        unit: '%',
        icon: 'trending-up',
        caption: tx(
          'server.dashboard.student.kpi.examScoreCaption',
          `${scope.attempts.length} tamamlanmış deneme`,
          { attemptsCount: scope.attempts.length },
        ),
        series: scoreValues,
      }),
      kpi({
        key: 'completed-content',
        label: tx('server.dashboard.student.kpi.completedContent', 'Tamamlanan içerik'),
        value: completedContent.length,
        icon: 'circle-check-big',
        caption: tx(
          'server.dashboard.student.kpi.completedContentCaption',
          `${inProgressContent.length} içerik devam ediyor`,
          { inProgressContentCount: inProgressContent.length },
        ),
        series: weeklyProgress.days.map((day) => day.completedCount),
      }),
      kpi({
        key: 'weekly-study',
        label: tx('server.dashboard.student.kpi.weeklyStudy', 'Bu haftaki çalışma'),
        value: weeklyProgress.totalMinutes,
        unit: tx('server.units.minutesShort', 'dk'),
        icon: 'clock',
        caption:
          streak.currentStreak === 0
            ? tx('server.dashboard.student.kpi.streakStart', 'Bugün çalışarak seriyi başlat')
            : tx(
                'server.dashboard.student.kpi.streakOngoing',
                `${streak.currentStreak} günlük seri sürüyor`,
                { currentStreak: streak.currentStreak },
              ),
        series: weeklyProgress.days.map((day) => day.minutes),
      }),
    ],

    quickActions: buildQuickActions(
      learning,
      recommendations.length,
      activeSessions[0]?.token ?? null,
    ),
    notifications: buildNotifications(db, caller.userId),
    recentActivity: buildStudentActivity(scope, learning, contentById),
    statistics: buildStatistics(scope, averageMastery, totalMinutes),

    progress: buildProgress(scope, learning, completedContent.length),
    masteryTrend: buildScoreTrend(scope.attempts),
    masteryHeatmap: buildMasteryHeatmap(scope),
    recommendations,
    currentPath,
    upcomingExams: buildUpcomingExams(scope),
    recentContent: buildRecentContent(learning, contentById, courseCodeById),
    weakOutcomes: buildOutcomeHighlights(scope, learning, 'weak'),
    strongOutcomes: buildOutcomeHighlights(scope, learning, 'strong'),
    isNewLearner,
  };
}

/* ── Hero ve devam kartı ─────────────────────────────────────────────────── */

function buildHero(
  scope: DashboardScope,
  currentPath: LearningPath | null,
  continueLearning: ContinueLearningCard | null,
  currentStreak: number,
  isNewLearner: boolean,
): HeroCard {
  const name = scope.db.collection('users').findById(scope.caller.userId)?.fullName ?? '';
  const firstName = name.split(' ')[0] ?? '';
  const hour = new Date(scope.now).getHours();
  const greeting =
    hour < 6
      ? tx('server.dashboard.student.greeting.night', 'İyi geceler')
      : hour < 12
        ? tx('server.dashboard.student.greeting.morning', 'Günaydın')
        : hour < 18
          ? tx('server.dashboard.student.greeting.day', 'İyi günler')
          : tx('server.dashboard.student.greeting.evening', 'İyi akşamlar');

  const message = isNewLearner
    ? tx(
        'server.dashboard.student.hero.empty',
        'Henüz çalışma kaydın yok. Öğrenme yolundaki ilk adımla başlayabilirsin.',
      )
    : continueLearning
      ? tx(
          'server.dashboard.student.hero.continue',
          `"${continueLearning.title}" içeriğine kaldığın yerden devam et.`,
          { title: continueLearning.title },
        )
      : currentStreak > 0
        ? tx(
            'server.dashboard.student.hero.streak',
            `${currentStreak} günlük serini sürdürüyorsun. Bugünkü hedefini tamamla.`,
            { currentStreak },
          )
        : tx(
            'server.dashboard.student.hero.done',
            'Tüm adımlarını tamamladın. Yeni içerikler eklendiğinde burada göreceksin.',
          );

  return {
    greeting: firstName
      ? tx('server.dashboard.student.greetingName', `${greeting}, ${firstName}`, {
          greeting,
          firstName,
        })
      : greeting,
    headline: currentPath
      ? `${currentPath.courseCode} · ${currentPath.courseName}`
      : tx('server.dashboard.student.hero.headline', 'Öğrenme yolun'),
    message,
    continueContentId: continueLearning?.contentId ?? null,
    continueCourseId: continueLearning?.courseId ?? null,
    progressPercent: currentPath?.completionPercent ?? 0,
  };
}

function buildContinueLearning(
  currentPath: LearningPath | null,
  learning: StudentLearningContext,
  contentById: ReadonlyMap<string, ContentItem>,
): ContinueLearningCard | null {
  const step = currentPath?.currentStep;
  if (!currentPath || !step) return null;

  const content = contentById.get(step.contentId);
  const section = currentPath.sections.find((item) =>
    item.steps.some((candidate) => candidate.contentId === step.contentId),
  );
  const progress = learning.progressByContent.get(step.contentId);

  return {
    contentId: step.contentId,
    title: step.title,
    type: txEnum('enums.contentType', step.type, CONTENT_TYPE_LABELS[step.type]),
    icon: CONTENT_TYPE_ICONS[step.type] as AppIconName,
    courseId: currentPath.courseId,
    courseCode: currentPath.courseCode,
    courseName: currentPath.courseName,
    outcomeCode: section?.outcomeCode ?? '',
    outcomeTitle: section?.outcomeTitle ?? '',
    progressPercent: step.completionPercent,
    estimatedDurationMinutes: content?.estimatedDurationMinutes ?? step.estimatedDurationMinutes,
    lastAccessedAt: progress?.lastAccessedAt ?? null,
  };
}

/* ── Günlük hedef ────────────────────────────────────────────────────────── */

/**
 * Bugünün görevleri: aktif yoldaki devam eden ve önerilen adımlar.
 * Hedef süre görevlerin toplam süresidir (en az `DAILY_GOAL_MINUTES`).
 */
function buildDailyGoal(
  currentPath: LearningPath | null,
  learning: StudentLearningContext,
  now: number,
): DailyGoal {
  const today = Math.floor(now / DAY_MS);

  const candidates = (currentPath?.sections ?? [])
    .flatMap((section) => section.steps)
    .filter((step) => step.state === 'in_progress' || step.state === 'recommended')
    .slice(0, DAILY_GOAL_MAX_TASKS);

  const tasks: DailyGoalTask[] = candidates.map((step) => {
    const progress = learning.progressByContent.get(step.contentId);
    const completedToday =
      progress?.state === 'completed' &&
      progress.completedAt !== null &&
      Math.floor(Date.parse(progress.completedAt) / DAY_MS) === today;

    return {
      contentId: step.contentId,
      title: step.title,
      type: txEnum('enums.contentType', step.type, CONTENT_TYPE_LABELS[step.type]),
      icon: CONTENT_TYPE_ICONS[step.type] as AppIconName,
      estimatedDurationMinutes: step.estimatedDurationMinutes,
      completed: completedToday,
    };
  });

  // Bugün tamamlanmış tüm içerikler hedefe sayılır, listede olmasalar bile.
  const completedTodayProgress = learning.progress.filter(
    (item) =>
      item.completedAt !== null && Math.floor(Date.parse(item.completedAt) / DAY_MS) === today,
  );
  const minutesToday = learning.progress
    .filter(
      (item) =>
        item.lastAccessedAt !== null &&
        Math.floor(Date.parse(item.lastAccessedAt) / DAY_MS) === today,
    )
    .reduce((sum, item) => sum + item.spentMinutes, 0);

  const plannedMinutes = tasks.reduce((sum, task) => sum + task.estimatedDurationMinutes, 0);

  return {
    tasks,
    targetMinutes: Math.max(DAILY_GOAL_MINUTES, plannedMinutes),
    completedMinutes: minutesToday,
    completedTasks: completedTodayProgress.length,
  };
}

/* ── Haftalık ilerleme ───────────────────────────────────────────────────── */

function buildWeeklyProgress(
  learning: StudentLearningContext,
  contentById: ReadonlyMap<string, ContentItem>,
  now: number,
): WeeklyProgress {
  const days = buildWeeklyStudy(learning.progress, now);
  const weekStart = now - 7 * DAY_MS;

  const quizProgress = learning.progress.filter((item) => {
    const content = contentById.get(item.contentId);
    return (
      content !== undefined &&
      isAssessmentContent(content.type) &&
      item.scorePercent !== null &&
      item.completedAt !== null &&
      Date.parse(item.completedAt) >= weekStart
    );
  });

  const passed = quizProgress.filter(
    (item) => (item.scorePercent ?? 0) >= LEARNING_THRESHOLDS.failingScore,
  ).length;

  return {
    days: days.map((day) => ({
      label: day.label,
      minutes: day.minutes,
      completedCount: day.completedCount,
    })),
    totalMinutes: days.reduce((sum, day) => sum + day.minutes, 0),
    completedCount: days.reduce((sum, day) => sum + day.completedCount, 0),
    quizSuccessPercent: percent(passed, quizProgress.length),
  };
}

/* ── Etkinlik akışı ──────────────────────────────────────────────────────── */

/** İçerik türüne göre etkinlik cümlesi — "Video izlendi", "Kısa sınav tamamlandı"… */
const ACTIVITY_VERBS: Readonly<Record<ContentType, { started: string; completed: string }>> = {
  video: {
    started: tx('server.activity.video.started', 'Video izlenmeye başlandı'),
    completed: tx('server.activity.video.completed', 'Video izlendi'),
  },
  presentation: {
    started: tx('server.activity.presentation.started', 'Sunum açıldı'),
    completed: tx('server.activity.presentation.completed', 'Sunum tamamlandı'),
  },
  pdf: {
    started: tx('server.activity.pdf.started', 'Ders notu açıldı'),
    completed: tx('server.activity.pdf.completed', 'Ders notu okundu'),
  },
  quiz: {
    started: tx('server.activity.quiz.started', 'Kısa sınava başlandı'),
    completed: tx('server.activity.quiz.completed', 'Kısa sınav tamamlandı'),
  },
  assignment: {
    started: tx('server.activity.assignment.started', 'Ödeve başlandı'),
    completed: tx('server.activity.assignment.completed', 'Ödev tamamlandı'),
  },
  external_link: {
    started: tx('server.activity.externalLink.started', 'Dış kaynak açıldı'),
    completed: tx('server.activity.externalLink.completed', 'Dış kaynak tamamlandı'),
  },
};

/** "Kısa sınav tamamlandı · %78" — fiil ve yüzde etkin dilde ("Finished a quiz · 78%"). */
function withPercent(verb: string, percent: number): string {
  return tx('server.activity.withPercent', `${verb} · %${percent}`, { verb, percent });
}

/**
 * Öğrencinin etkinlik akışı.
 *
 * İki kaynak birleştirilir: içerik ilerlemesi (ne izledi, neyi tamamladı) ve
 * denemelerine ait denetim kayıtları (puanlama, sonuç açıklama). Yalnızca sınav
 * kayıtları gösterilseydi, çalışma yapan ama sınava girmemiş öğrencinin akışı
 * boş kalırdı.
 */
function buildStudentActivity(
  scope: DashboardScope,
  learning: StudentLearningContext,
  contentById: ReadonlyMap<string, ContentItem>,
): ActivityEntry[] {
  const fromContent: ActivityEntry[] = learning.progress.flatMap((item) => {
    const content = contentById.get(item.contentId);
    const at = item.completedAt ?? item.lastAccessedAt;
    if (!content || !at) return [];

    const completed = item.state === 'completed';
    const verbs = ACTIVITY_VERBS[content.type];

    return [
      {
        id: `act_${item.id}`,
        title: content.title,
        // Fiil kodlu kalsın diye cümle şablonla birleştirilmez: `verb · yüzde` ayrı bir koddur.
        description: completed
          ? item.scorePercent === null
            ? verbs.completed
            : withPercent(verbs.completed, item.scorePercent)
          : withPercent(verbs.started, item.completionPercent),
        at,
        icon: (completed
          ? 'circle-check-big'
          : CONTENT_TYPE_ICONS[content.type]) as ActivityEntry['icon'],
        tone: completed ? ('success' as const) : ('info' as const),
        actor: tx('server.activity.you', 'Sen'),
      },
    ];
  });

  const fromAudit = buildRecentActivity(scope.db, (event) =>
    scope.attempts.some((attempt) => attempt.id === event.targetId),
  );

  return [...fromContent, ...fromAudit]
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .slice(0, 8);
}

/* ── Başarımlar ──────────────────────────────────────────────────────────── */

function buildAchievementCards(
  learning: StudentLearningContext,
  completedContent: readonly ContentProgress[],
  paths: readonly LearningPath[],
): AchievementCard[] {
  const contentById = new Map(learning.contents.map((content) => [content.id, content] as const));

  const completedQuizCount = completedContent.filter((item) => {
    const content = contentById.get(item.contentId);
    return content !== undefined && isAssessmentContent(content.type);
  }).length;

  const streak = calculateStreak(
    learning.progress
      .map((item) => item.lastAccessedAt)
      .filter((value): value is string => value !== null),
    learning.nowMs,
  );

  const masteredOutcomeCount = learning.courses
    .flatMap((entry) => [...entry.mastery.values()])
    .filter((score) => score >= LEARNING_THRESHOLDS.highMastery).length;

  return buildAchievements({
    completedCount: completedContent.length,
    completedQuizCount,
    currentStreak: streak.currentStreak,
    completedCourseCount: paths.filter((path) => path.completionPercent >= 100).length,
    masteredOutcomeCount,
  }).map((achievement) => ({
    ...achievement,
    icon: achievement.icon as AppIconName,
  }));
}

/* ── Kazanım vurguları ───────────────────────────────────────────────────── */

/**
 * Zayıf/güçlü kazanımlar KISA BİR YÖNLENDİRME ile birlikte döner —
 * öğrenci "ne yapmalıyım" sorusuna kartın üzerinde cevap bulur.
 */
function buildOutcomeHighlights(
  scope: DashboardScope,
  learning: StudentLearningContext,
  kind: 'weak' | 'strong',
): OutcomeHighlight[] {
  const courseCodeByOutcome = new Map(
    learning.courses.flatMap((entry) =>
      entry.outcomes.map((outcome) => [outcome.id, entry.course.code] as const),
    ),
  );

  const ranked = [...scope.mastery].sort((a, b) =>
    kind === 'weak' ? a.score - b.score : b.score - a.score,
  );

  return ranked.slice(0, 5).map((score) => {
    // Yönlendirme hedefi: o kazanımın tamamlanmamış ilk içeriği.
    const target = learning.contents.find(
      (content) =>
        content.outcomeId === score.outcomeId &&
        learning.progressByContent.get(content.id)?.state !== 'completed',
    );

    return {
      outcomeId: score.outcomeId,
      outcomeCode: score.outcomeCode,
      outcomeTitle: score.outcomeTitle,
      courseCode: courseCodeByOutcome.get(score.outcomeId) ?? '',
      masteryScore: score.score,
      advice: adviceFor(kind, score.score, target?.title ?? null),
      targetContentId: target?.id ?? null,
    };
  });
}

function adviceFor(kind: 'weak' | 'strong', score: number, targetTitle: string | null): string {
  if (kind === 'weak') {
    if (score < LEARNING_THRESHOLDS.lowMastery) {
      return targetTitle
        ? tx(
            'server.dashboard.student.focus.weakStart',
            `Temeli güçlendirmek için "${targetTitle}" ile başla.`,
            { targetTitle },
          )
        : tx(
            'server.dashboard.student.focus.weakRestudy',
            'Bu kazanımın anlatım içeriklerini baştan çalış.',
          );
    }
    return targetTitle
      ? tx(
          'server.dashboard.student.focus.developingStep',
          `Pekiştirmek için "${targetTitle}" adımını tamamla.`,
          { targetTitle },
        )
      : tx('server.dashboard.student.focus.developingQuiz', 'Kısa sınavlarla pekiştirme yap.');
  }

  if (score >= LEARNING_THRESHOLDS.highMastery) {
    return targetTitle
      ? tx(
          'server.dashboard.student.focus.strongNext',
          `Bu kazanımda güçlüsün; "${targetTitle}" ile bir sonraki adıma geç.`,
          { targetTitle },
        )
      : tx(
          'server.dashboard.student.focus.strongDone',
          'Bu kazanımı tamamladın; sıradaki kazanıma geçebilirsin.',
        );
  }
  return tx(
    'server.dashboard.student.focus.keepGoing',
    'İyi gidiyorsun; düzenli tekrarla seviyeni koru.',
  );
}

/* ── Diğer bloklar ───────────────────────────────────────────────────────── */

function buildQuickActions(
  learning: StudentLearningContext,
  recommendationCount: number,
  activeSessionToken: string | null,
): QuickAction[] {
  const actions: QuickAction[] = [];

  if (activeSessionToken) {
    actions.push({
      /*
       * Sınav listesine götürür, oturuma DOĞRUDAN değil.
       *
       * Önceki bağlantı `/exam-session/:token` idi; böyle bir rota yok
       * (gerçek yol `/session/:token`) ve düğme 404'e düşüyordu. Doğru yola
       * çevirmek de yeterli olmazdı: oturum bekleme odasından açılır — süre,
       * kural özeti ve devam jetonu orada doğrulanır. Sınav listesi her satırı
       * bekleme odasına bağlar, akış bütün kalır.
       */
      id: 'resume-exam',
      label: tx('server.quickActions.resumeExam.label', 'Sınava devam et'),
      description: tx('server.quickActions.resumeExam.description', 'Devam eden oturumun var'),
      icon: 'timer',
      link: '/my-exams',
      badge: null,
      tone: 'danger',
    });
  }

  actions.push(
    {
      id: 'learning-path',
      label: tx('server.quickActions.learningPath.label', 'Öğrenme yolum'),
      description: tx('server.quickActions.learningPath.description', 'Sıradaki adımların'),
      icon: 'workflow',
      link: '/learning/path',
      badge: null,
      tone: 'primary',
    },
    {
      id: 'recommendations',
      label: tx('server.quickActions.recommendations.label', 'Önerilen içerikler'),
      description: tx('server.quickActions.recommendations.description', 'Sana özel öneriler'),
      icon: 'sparkles',
      link: '/learning/path',
      badge: recommendationCount > 0 ? recommendationCount : null,
      tone: 'info',
    },
    {
      id: 'content-library',
      label: tx('server.quickActions.contentLibrary.label', 'İçerik kütüphanesi'),
      description: tx(
        'server.quickActions.contentLibrary.description',
        `${learning.contents.length} yayındaki içerik`,
        { contentsCount: learning.contents.length },
      ),
      icon: 'library',
      link: '/contents',
      badge: null,
      tone: 'neutral',
    },
  );

  return actions;
}

function buildProgress(
  scope: DashboardScope,
  learning: StudentLearningContext,
  completedCount: number,
): ProgressCard[] {
  const proficient = scope.mastery.filter(
    (score) => score.band === 'mastered' || score.band === 'proficient',
  ).length;

  const weekAgo = scope.now - 7 * DAY_MS;
  const weeklyMinutes = learning.progress
    .filter((item) => item.lastAccessedAt !== null && Date.parse(item.lastAccessedAt) >= weekAgo)
    .reduce((sum, item) => sum + item.spentMinutes, 0);
  const totalMinutes = learning.progress.reduce((sum, item) => sum + item.spentMinutes, 0);

  return [
    {
      key: 'outcome-coverage',
      label: tx('server.dashboard.student.progress.outcomes', 'Kazanım kapsaması'),
      value: proficient,
      max: Math.max(1, scope.mastery.length),
      caption: tx(
        'server.dashboard.student.progress.outcomesCaption',
        `${proficient} / ${scope.mastery.length} kazanım yeterli seviyede`,
        { proficient, masteryCount: scope.mastery.length },
      ),
      tone: percent(proficient, Math.max(1, scope.mastery.length)) >= 60 ? 'success' : 'warning',
    },
    {
      key: 'content-completion',
      label: tx('server.dashboard.student.progress.content', 'İçerik tamamlama'),
      value: completedCount,
      max: Math.max(1, learning.contents.length),
      caption: tx(
        'server.dashboard.student.progress.contentCaption',
        `${completedCount} / ${learning.contents.length} içerik tamamlandı`,
        { completedCount, contentsCount: learning.contents.length },
      ),
      tone: 'primary',
    },
    {
      key: 'study-time',
      label: tx('server.dashboard.student.progress.weeklyGoal', 'Haftalık çalışma hedefi'),
      value: Math.min(WEEKLY_STUDY_GOAL_MINUTES, weeklyMinutes),
      max: WEEKLY_STUDY_GOAL_MINUTES,
      caption: tx(
        'server.dashboard.student.progress.weeklyGoalCaption',
        `Son 7 günde ${weeklyMinutes} dk · toplam ${Math.round(totalMinutes / 60)} saat`,
        { weeklyMinutes, value: Math.round(totalMinutes / 60) },
      ),
      tone: weeklyMinutes >= WEEKLY_STUDY_GOAL_MINUTES * 0.6 ? 'success' : 'warning',
    },
  ];
}

/**
 * Kazanım × hafta ısı haritası.
 *
 * Gerçek cevap zamanlarından üretilir: her kazanım için o haftaya ait denemelerin
 * doğruluk oranı hesaplanır. Veri yoksa hücre `null` kalır (grafik boşluğu gösterir).
 */
function buildMasteryHeatmap(scope: DashboardScope): MatrixData {
  const outcomes = scope.mastery
    .slice()
    .sort((a, b) => a.outcomeCode.localeCompare(b.outcomeCode, 'tr-TR'))
    .slice(0, HEATMAP_OUTCOME_LIMIT);

  const questionById = new Map(
    scope.db
      .collection('questions')
      .all()
      .map((question) => [question.id, question] as const),
  );
  const weekMs = 7 * DAY_MS;
  const windowStart = scope.now - HEATMAP_PERIODS.length * weekMs;

  // (kazanım, hafta) → doğru/toplam sayacı
  const buckets = new Map<string, { correct: number; total: number }>();

  for (const attempt of scope.attempts) {
    const submitted = Date.parse(attempt.submittedAt);
    if (submitted < windowStart) continue;

    const weekIndex = Math.min(
      HEATMAP_PERIODS.length - 1,
      Math.floor((submitted - windowStart) / weekMs),
    );

    for (const answer of attempt.answers) {
      const question = questionById.get(answer.questionId);
      if (!question) continue;

      for (const outcomeId of question.outcomeIds) {
        const key = `${outcomeId}|${weekIndex}`;
        const bucket = buckets.get(key) ?? { correct: 0, total: 0 };
        bucket.total += 1;
        if (answer.maxPoints > 0 && answer.awardedPoints >= answer.maxPoints) bucket.correct += 1;
        buckets.set(key, bucket);
      }
    }
  }

  return {
    columns: HEATMAP_PERIODS,
    rows: outcomes.map((score) => ({
      id: score.outcomeId,
      label: score.outcomeCode,
      title: score.outcomeTitle,
    })),
    cells: outcomes.flatMap((score) =>
      HEATMAP_PERIODS.map((columnLabel, weekIndex) => {
        const bucket = buckets.get(`${score.outcomeId}|${weekIndex}`);
        return {
          rowId: score.outcomeId,
          rowLabel: score.outcomeCode,
          columnLabel,
          value: bucket ? Math.round((bucket.correct / bucket.total) * 100) : null,
          sampleSize: bucket?.total ?? 0,
        };
      }),
    ),
  };
}

function buildRecentContent(
  learning: StudentLearningContext,
  contentById: ReadonlyMap<string, ContentItem>,
  courseCodeById: ReadonlyMap<string, string>,
): RecentContentEntry[] {
  return learning.progress
    .filter((item) => item.lastAccessedAt !== null)
    .sort((a, b) => Date.parse(b.lastAccessedAt!) - Date.parse(a.lastAccessedAt!))
    .slice(0, 5)
    .flatMap((item) => {
      const content = contentById.get(item.contentId);
      if (!content) return [];

      return [
        {
          id: content.id,
          title: content.title,
          courseCode: courseCodeById.get(content.courseId) ?? '',
          format: txEnum('enums.contentType', content.type, CONTENT_TYPE_LABELS[content.type]),
          icon: CONTENT_TYPE_ICONS[content.type] as AppIconName,
          progressPercent: item.completionPercent,
          lastAccessedAt: item.lastAccessedAt!,
          durationMinutes: content.estimatedDurationMinutes,
        },
      ];
    });
}

function buildStatistics(
  scope: DashboardScope,
  averageMastery: number,
  totalMinutes: number,
): StatisticEntry[] {
  const passed = scope.attempts.filter((attempt) => attempt.passed).length;
  const weakest = [...scope.mastery].sort((a, b) => a.score - b.score)[0];

  return [
    {
      label: tx('server.dashboard.student.stats.passRate', 'Geçme oranı'),
      value: tx('server.format.percent', `%${percent(passed, scope.attempts.length)}`, {
        value: percent(passed, scope.attempts.length),
      }),
      hint: tx(
        'server.dashboard.student.stats.passRateHint',
        `${scope.attempts.length} deneme üzerinden`,
        { attemptsCount: scope.attempts.length },
      ),
    },
    {
      label: tx('server.dashboard.student.stats.weakest', 'En zayıf kazanım'),
      value: weakest ? `${weakest.outcomeCode} (${weakest.score})` : '—',
      hint: tx('server.dashboard.student.stats.weakestHint', 'Öncelikli çalışma alanın'),
    },
    {
      label: tx('server.dashboard.student.stats.mastery', 'Ustalık ortalaması'),
      value: tx('server.format.percent', `%${averageMastery}`, { value: averageMastery }),
      hint: tx('server.dashboard.student.stats.masteryHint', 'Tüm kazanımların ortalaması'),
    },
    {
      label: tx('server.dashboard.student.stats.studyTime', 'Toplam çalışma süresi'),
      value: tx(
        'server.dashboard.student.stats.studyTimeValue',
        `${Math.round(totalMinutes / 60)} saat`,
        { value: Math.round(totalMinutes / 60) },
      ),
      hint: tx('server.dashboard.student.stats.studyTimeHint', 'Kayıtlı içerik etkileşimi'),
    },
  ];
}
