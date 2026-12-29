import { Attempt } from '../../../../features/adaptive-learning/models/attempt.model';
import { Course } from '../../../../features/adaptive-learning/models/course.model';
import { Exam } from '../../../../features/adaptive-learning/models/exam.model';
import { ItemAnalysis } from '../../../../features/adaptive-learning/models/item-analysis.model';
import {
  Notification,
  NotificationKind,
} from '../../../../features/adaptive-learning/models/notification.model';
import { examRuntimeStatus } from '../../../../features/adaptive-learning/domain/exam-runtime';
import { MockUser } from '../db/db-schema';
import { SeedContext } from './seed-context';

/**
 * Bildirim akışı.
 *
 * Bildirimler uydurulmaz: gerçek kayıtlardan (yaklaşan sınav, bekleyen değerlendirme,
 * açıklanan sonuç, işaretlenen madde) türetilir. Böylece bildirime tıklandığında
 * gidilen ekranda gerçekten ilgili veri bulunur.
 */
export function seedNotifications(
  ctx: SeedContext,
  users: readonly MockUser[],
  courses: readonly Course[],
  exams: readonly Exam[],
  attempts: readonly Attempt[],
  itemAnalyses: readonly ItemAnalysis[],
): Notification[] {
  const notifications: Notification[] = [];
  const t = ctx.text.bind(ctx);
  const courseById = new Map(courses.map((course) => [course.id, course]));

  const push = (
    userId: string,
    kind: NotificationKind,
    title: string,
    message: string,
    link: string | null,
    createdAt: string,
    read = false,
  ): void => {
    notifications.push({
      id: ctx.id('ntf'),
      userId,
      kind,
      title,
      message,
      link,
      read,
      createdAt,
    });
  };

  const upcomingExams = exams
    .filter((exam) => examRuntimeStatus(exam, Date.parse(ctx.date(0))) === 'scheduled')
    .sort((a, b) => Date.parse(a.opensAt) - Date.parse(b.opensAt));

  // ── Öğrenciler ─────────────────────────────────────────────────────────
  for (const student of users.filter((user) => user.roles.includes('STUDENT'))) {
    const studentExams = upcomingExams.filter((exam) =>
      exam.cohortIds.some((id) => student.cohortIds.includes(id)),
    );

    for (const exam of studentExams.slice(0, 2)) {
      push(
        student.id,
        'exam_scheduled',
        exam.title,
        t(
          `${courseById.get(exam.courseId)?.name ?? 'Ders'} · ${exam.questions.length} soru, ${exam.durationMinutes} dakika.`,
          `${courseById.get(exam.courseId)?.name ?? 'Course'} · ${exam.questions.length} questions, ${exam.durationMinutes} minutes.`,
        ),
        // Öğrenci kendi sınav ekranına gider; `/exams` sınav YAZIM ekranıdır.
        '/my-exams',
        ctx.pastDate(1, 8),
        ctx.rng.bool(0.4),
      );
    }

    const released = attempts.filter(
      (attempt) => attempt.studentId === student.id && attempt.state === 'RELEASED',
    );
    for (const attempt of released.slice(0, 2)) {
      push(
        student.id,
        'result_released',
        t('Sınav sonucun açıklandı', 'Your exam result is out'),
        t(
          `${attempt.examTitle} · ${attempt.totalScore}/${attempt.maxScore} puan.`,
          `${attempt.examTitle} · ${attempt.totalScore}/${attempt.maxScore} points.`,
        ),
        `/student/${student.id}/analytics`,
        attempt.releasedAt ?? attempt.submittedAt,
        ctx.rng.bool(0.6),
      );
    }

    push(
      student.id,
      'recommendation_ready',
      t('Çalışma planın güncellendi', 'Your study plan was updated'),
      t(
        'Son sınav sonuçlarına göre önerilen içerik sıran yeniden hesaplandı.',
        'Your recommended content order was recalculated from your latest exam results.',
      ),
      '/learning/dashboard',
      ctx.pastDate(0, 3),
      ctx.rng.bool(0.3),
    );
  }

  // ── Eğitmenler ─────────────────────────────────────────────────────────
  for (const instructor of users.filter((user) => user.roles.includes('INSTRUCTOR'))) {
    const pending = attempts.filter(
      (attempt) =>
        attempt.state === 'PENDING_MANUAL' && instructor.courseIds.includes(attempt.courseId),
    );

    if (pending.length > 0) {
      push(
        instructor.id,
        'grading_pending',
        t(
          `${pending.length} deneme değerlendirme bekliyor`,
          pending.length === 1 ? '1 attempt is waiting to be graded' : `${pending.length} attempts are waiting to be graded`,
        ),
        t(
          'Açık uçlu cevaplar rubrik üzerinden puanlanmalı.',
          'Open-ended answers need to be graded with the rubric.',
        ),
        '/grading',
        ctx.pastDate(0, 4),
      );
    }

    const instructorExams = upcomingExams.filter((exam) =>
      instructor.courseIds.includes(exam.courseId),
    );
    for (const exam of instructorExams.slice(0, 2)) {
      push(
        instructor.id,
        'exam_reminder',
        t(`${exam.title} yaklaşıyor`, `${exam.title} is coming up`),
        t(
          'Sınav ayarlarını ve soru dağılımını son kez gözden geçirin.',
          'Give the exam settings and question mix a final check.',
        ),
        '/exams',
        ctx.pastDate(1, 6),
        ctx.rng.bool(0.5),
      );
    }
  }

  // ── Ölçme uzmanları ────────────────────────────────────────────────────
  const flagged = itemAnalyses.filter((analysis) => analysis.flags.length > 0);
  for (const specialist of users.filter((user) => user.roles.includes('ASSESSMENT_SPECIALIST'))) {
    if (flagged.length > 0) {
      push(
        specialist.id,
        'item_flagged',
        t(
          `${flagged.length} madde inceleme bekliyor`,
          flagged.length === 1 ? '1 item needs review' : `${flagged.length} items need review`,
        ),
        t(
          'Zorluk veya ayırt edicilik eşiği dışında kalan sorular tespit edildi.',
          'Some questions fall outside the difficulty or discrimination thresholds.',
        ),
        '/item-analysis',
        ctx.pastDate(0, 5),
      );
    }

    for (const analysis of flagged.slice(0, 2)) {
      push(
        specialist.id,
        'item_flagged',
        t(`${analysis.questionCode} gözden geçirilmeli`, `${analysis.questionCode} should be reviewed`),
        t(
          `Ayırt edicilik ${analysis.discrimination}, zorluk ${analysis.difficultyIndex}.`,
          `Discrimination ${analysis.discrimination}, difficulty ${analysis.difficultyIndex}.`,
        ),
        '/item-analysis',
        ctx.pastDate(1, 12),
        ctx.rng.bool(0.5),
      );
    }
  }

  // ── Program yöneticileri ve gözlemciler ────────────────────────────────
  for (const manager of users.filter((user) => user.roles.includes('PROGRAM_MANAGER'))) {
    for (const course of courses.filter((item) => item.state === 'REVIEW').slice(0, 3)) {
      push(
        manager.id,
        'outcome_published',
        t(`${course.code} yayın onayı bekliyor`, `${course.code} is waiting for publish approval`),
        t(
          `${course.name} incelemede; kazanım kapsaması kontrol edilmeli.`,
          `${course.name} is in review; check its outcome coverage.`,
        ),
        '/courses',
        ctx.pastDate(1, 10),
      );
    }

    push(
      manager.id,
      'system',
      t('Cohort raporu hazır', 'Cohort report ready'),
      t(
        'Dönem ortası cohort karşılaştırma raporu güncellendi.',
        'The mid-term cohort comparison report was updated.',
      ),
      '/cohort-analytics',
      ctx.pastDate(0, 2),
    );
  }

  for (const observer of users.filter((user) => user.roles.includes('OBSERVER'))) {
    push(
      observer.id,
      'system',
      t('İzleme raporu güncellendi', 'Monitoring report updated'),
      t(
        'Yetkili olduğunuz cohort’ların ilerleme özeti yenilendi.',
        'The progress summary of the cohorts you can view was refreshed.',
      ),
      '/cohort-analytics',
      ctx.pastDate(0, 3),
    );
  }

  // ── Platform yöneticileri ──────────────────────────────────────────────
  for (const admin of users.filter((user) => user.roles.includes('PLATFORM_ADMIN'))) {
    push(
      admin.id,
      'system',
      t('Denetim kaydı arşivlendi', 'Audit log archived'),
      t(
        'Son 30 günün denetim kayıtları başarıyla arşivlendi.',
        'Audit records from the last 30 days were archived.',
      ),
      '/audit-log',
      ctx.pastDate(0, 2),
    );
    push(
      admin.id,
      'session_terminated',
      t('Bir sınav oturumu sonlandırıldı', 'An exam session was terminated'),
      t(
        'Bağlantı kaybı nedeniyle sonlandırılan oturum incelenmeli.',
        'A session ended by a lost connection should be reviewed.',
      ),
      '/audit-log',
      ctx.pastDate(1, 5),
      true,
    );
  }

  return notifications.sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
}
