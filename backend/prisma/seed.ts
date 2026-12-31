/**
 * Demo verisini veritabanına yükler.
 *
 * Veri, frontend mock'unun ÜRETTİĞİ setin aynısıdır (`buildSeed()`): kimlikler,
 * isimler, e-postalar birebir eşleşir. Böylece mock'tan backend'e taşınan her
 * adımda ekranlar aynı kayıtları göstermeye devam eder.
 *
 * Çalıştırma: `npm run db:seed` (ya da `npx prisma db seed`).
 * Dil: `SEED_LANG=en|tr` (varsayılan `tr`). Kimlikler ve demo girişleri iki dilde aynıdır.
 * Var olan veriyi SİLER ve baştan yazar — yalnızca geliştirme ortamı içindir.
 */
import 'dotenv/config';
import { readFileSync, writeFileSync } from 'node:fs';

import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';

import { buildSeed } from '../../src/app/core/api/mock/seed/build-seed';
import { parseSeedLang } from '../../src/app/core/api/mock/seed/seed-lang';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const toDate = (value: string | null | undefined): Date | null => (value ? new Date(value) : null);

/** `fn` çalışırken `Date.now()` sabit döner (seed'in canlı pencereleri için). */
function withFrozenClock<T>(now: number, fn: () => T): T {
  const original = Date.now;
  Date.now = () => now;
  try {
    return fn();
  } finally {
    Date.now = original;
  }
}

/** Prisma JSON sütunu için düz kopya (readonly dizileri/nesneleri kabul ettirir). */
const json = <T>(value: T) => JSON.parse(JSON.stringify(value)) as object;

interface PublishableDates {
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
  readonly archivedAt: string | null;
}

async function main(): Promise<void> {
  // Geçersiz bir değer veritabanına dokunmadan önce hata verir.
  const lang = parseSeedLang(process.env.SEED_LANG);
  console.log(`Seed verisi üretiliyor (frontend buildSeed, SEED_LANG=${lang})...`);
  /*
   * Seed çoğunlukla sabit bir referans tarihe göre üretilir, ama birkaç sınav
   * "şu an açık" olsun diye gerçek saate göre konur. Kullanılan saat kaydedilir:
   * eşdeğerlik testi (`scripts/parity.ts`) mock verisini AYNI saatle üretir.
   */
  const seedClock = Date.now();
  writeFileSync(new URL('../.seed-clock', import.meta.url), String(seedClock));
  writeFileSync(new URL('../.seed-lang', import.meta.url), lang);
  // Kuralların `tx()` ile ürettiği metinler (öneri gerekçeleri) İngilizce seed'de çeviri tablosundan yazılır.
  const translations =
    lang === 'en'
      ? (JSON.parse(
          readFileSync(new URL('../../public/i18n/en.json', import.meta.url), 'utf8'),
        ) as Record<string, unknown>)
      : undefined;
  const seed = withFrozenClock(seedClock, () => buildSeed(lang, { translations }));

  // Aynı parola için tek özet: binlerce kullanıcıyı tek tek hash'lemek dakikalar sürerdi.
  const hashes = new Map<string, string>();
  const hashOf = (password: string): string => {
    let hash = hashes.get(password);
    if (!hash) {
      hash = bcrypt.hashSync(password, 10);
      hashes.set(password, hash);
    }
    return hash;
  };

  console.log('Eski kayıtlar siliniyor...');
  // Yabancı anahtar sırası: önce bağımlı tablolar.
  await prisma.$transaction([
    prisma.questionComment.deleteMany(),
    prisma.questionVersion.deleteMany(),
    prisma.question.deleteMany(),
    prisma.itemAnalysis.deleteMany(),
    prisma.notificationCampaign.deleteMany(),
    prisma.recommendation.deleteMany(),
    prisma.savedReport.deleteMany(),
    prisma.notification.deleteMany(),
    prisma.contentProgress.deleteMany(),
    prisma.masteryScore.deleteMany(),
    prisma.answerDraft.deleteMany(),
    prisma.examSession.deleteMany(),
    prisma.rubric.deleteMany(),
    prisma.attempt.deleteMany(),
    prisma.exam.deleteMany(),
    prisma.examBlueprint.deleteMany(),
    prisma.contentItem.deleteMany(),
    prisma.learningOutcome.deleteMany(),
    prisma.course.deleteMany(),
    prisma.cohort.deleteMany(),
    prisma.program.deleteMany(),
    prisma.term.deleteMany(),
    prisma.auditEvent.deleteMany(),
    prisma.loginEvent.deleteMany(),
    prisma.user.deleteMany(),
    prisma.roleDefinition.deleteMany(),
    prisma.systemSettings.deleteMany(),
  ]);

  await prisma.user.createMany({
    data: seed.users.map((user) => ({
      id: user.id,
      fullName: user.fullName,
      email: user.email,
      username: user.username,
      department: user.department,
      passwordHash: hashOf(user.password),
      avatarUrl: user.avatarUrl,
      roles: [...user.roles],
      primaryRole: user.primaryRole,
      title: user.title,
      programId: user.programId,
      courseIds: [...user.courseIds],
      cohortIds: [...user.cohortIds],
      state: user.state,
      lastLoginAt: toDate(user.lastLoginAt),
      failedLoginCount: user.failedLoginCount,
      archivedAt: toDate(user.archivedAt),
      createdAt: new Date(user.createdAt),
      updatedAt: new Date(user.updatedAt),
      version: user.version,
    })),
  });

  await prisma.roleDefinition.createMany({
    data: seed.roleDefinitions.map((role) => ({
      id: role.id,
      key: role.key,
      name: role.name,
      description: role.description,
      permissions: [...role.permissions],
      system: role.system,
      archivedAt: toDate(role.archivedAt),
      createdAt: new Date(role.createdAt),
      updatedAt: new Date(role.updatedAt),
      version: role.version,
    })),
  });

  await prisma.systemSettings.createMany({
    data: seed.systemSettings.map((settings) => ({
      ...settings,
      updatedAt: new Date(settings.updatedAt),
    })),
  });

  const userIds = new Set(seed.users.map((user) => user.id));

  await prisma.loginEvent.createMany({
    data: seed.loginEvents
      .filter((event) => userIds.has(event.userId))
      .map((event) => ({ ...event, at: new Date(event.at) })),
  });

  await prisma.auditEvent.createMany({
    data: seed.auditEvents.map((event) => ({
      ...event,
      changes: event.changes.map((change) => ({ ...change })),
      createdAt: new Date(event.createdAt),
    })),
  });

  /* ── 2. adım: katalog ─────────────────────────────────────────────── */

  const publishable = <T extends PublishableDates>(item: T) => ({
    ...item,
    createdAt: new Date(item.createdAt),
    updatedAt: new Date(item.updatedAt),
    publishedAt: toDate(item.publishedAt),
    archivedAt: toDate(item.archivedAt),
  });

  await prisma.term.createMany({
    data: seed.terms.map((term) => ({
      ...term,
      startDate: new Date(term.startDate),
      endDate: new Date(term.endDate),
      archivedAt: toDate(term.archivedAt),
      createdAt: new Date(term.createdAt),
      updatedAt: new Date(term.updatedAt),
    })),
  });

  await prisma.program.createMany({ data: seed.programs.map(publishable) });
  await prisma.cohort.createMany({
    data: seed.cohorts.map((cohort) => ({ ...cohort, studentIds: [...cohort.studentIds] })),
  });
  await prisma.course.createMany({
    data: seed.courses.map((course) => ({ ...publishable(course), cohortIds: [...course.cohortIds] })),
  });
  await prisma.learningOutcome.createMany({
    data: seed.outcomes.map((outcome) => ({
      ...publishable(outcome),
      tags: [...outcome.tags],
      prerequisiteIds: [...outcome.prerequisiteIds],
    })),
  });
  await prisma.contentItem.createMany({
    data: seed.contents.map((content) => ({ ...publishable(content), tags: [...content.tags] })),
  });

  /* ── 3. adım: soru bankası (+ detayın okuduğu sınav ve madde analizi verisi) ── */

  await prisma.question.createMany({
    data: seed.questions.map((question) => ({
      ...publishable(question),
      deletedAt: toDate(question.deletedAt),
      outcomeIds: [...question.outcomeIds],
      tags: [...question.tags],
      favoritedBy: [...question.favoritedBy],
      options: json(question.options),
      matchPairs: json(question.matchPairs),
      sequenceItems: json(question.sequenceItems),
      attachments: json(question.attachments),
    })),
  });
  await prisma.questionVersion.createMany({
    data: seed.questionVersions.map((version) => ({
      ...version,
      snapshot: json(version.snapshot),
      publishedAt: new Date(version.publishedAt),
    })),
  });
  await prisma.questionComment.createMany({
    data: seed.questionComments.map((comment) => ({ ...comment, createdAt: new Date(comment.createdAt) })),
  });
  await prisma.exam.createMany({
    data: seed.exams.map((exam) => ({
      ...publishable(exam),
      cohortIds: [...exam.cohortIds],
      opensAt: new Date(exam.opensAt),
      closesAt: new Date(exam.closesAt),
      questions: json(exam.questions),
      rules: json(exam.rules),
    })),
  });
  await prisma.itemAnalysis.createMany({
    data: seed.itemAnalyses.map((analysis) => ({
      ...analysis,
      distractors: json(analysis.distractors),
      flags: [...analysis.flags],
      calculatedAt: new Date(analysis.calculatedAt),
    })),
  });

  /* ── 4. adım: blueprint (+ sınav istatistiğinin okuduğu deneme verisi) ── */

  await prisma.examBlueprint.createMany({
    data: seed.blueprints.map((blueprint) => ({ ...publishable(blueprint), rows: json(blueprint.rows) })),
  });
  await prisma.attempt.createMany({
    data: seed.attempts.map((attempt) => ({
      ...attempt,
      answers: json(attempt.answers),
      scoreHistory: json(attempt.scoreHistory),
      startedAt: new Date(attempt.startedAt),
      submittedAt: new Date(attempt.submittedAt),
      gradedAt: toDate(attempt.gradedAt),
      releasedAt: toDate(attempt.releasedAt),
      createdAt: new Date(attempt.createdAt),
      updatedAt: new Date(attempt.updatedAt),
    })),
  });

  /* ── 5. adım: oturum, cevap taslağı, rubrik ─────────────────────────── */

  await prisma.examSession.createMany({
    // `serverNow` ve `remainingMs` saklanmaz; her okumada sunucu saatinden hesaplanır.
    data: seed.sessions.map(({ serverNow: _now, remainingMs: _remaining, ...session }) => ({
      ...session,
      flaggedQuestionIds: [...session.flaggedQuestionIds],
      visitedQuestionIds: [...session.visitedQuestionIds],
      timeline: json(session.timeline),
      integrity: json(session.integrity),
      startedAt: new Date(session.startedAt),
      expiresAt: new Date(session.expiresAt),
      lastHeartbeatAt: toDate(session.lastHeartbeatAt),
      submittedAt: toDate(session.submittedAt),
      createdAt: new Date(session.createdAt),
      updatedAt: new Date(session.updatedAt),
    })),
  });
  await prisma.answerDraft.createMany({
    data: seed.answerDrafts.map((draft) => ({
      ...draft,
      value: json(draft.value),
      updatedAt: new Date(draft.updatedAt),
      savedAt: toDate(draft.savedAt),
    })),
  });
  await prisma.rubric.createMany({
    data: seed.rubrics.map((rubric) => ({
      ...rubric,
      criteria: json(rubric.criteria),
      createdAt: new Date(rubric.createdAt),
      updatedAt: new Date(rubric.updatedAt),
    })),
  });

  /* ── 6. adım: içerik ilerlemesi ve ustalık puanları ──────────────────── */

  await prisma.contentProgress.createMany({
    data: seed.contentProgress.map((progress) => ({
      ...progress,
      startedAt: toDate(progress.startedAt),
      completedAt: toDate(progress.completedAt),
      lastAccessedAt: toDate(progress.lastAccessedAt),
    })),
  });
  await prisma.masteryScore.createMany({
    data: seed.masteryScores.map((score) => ({
      ...score,
      inputs: json(score.inputs),
      calculatedAt: new Date(score.calculatedAt),
    })),
  });
  console.log(`Öğrenme: ${seed.contentProgress.length} ilerleme, ${seed.masteryScores.length} ustalık puanı.`);

  /* ── 7. adım: öneri geçmişi, kayıtlı raporlar, bildirimler ──────────── */

  await prisma.recommendation.createMany({
    data: seed.recommendations.map((item) => ({
      ...item,
      reasons: json(item.reasons),
      generatedAt: new Date(item.generatedAt),
    })),
  });
  await prisma.savedReport.createMany({
    data: seed.savedReports.map((report) => ({
      ...report,
      filters: json(report.filters),
      widgets: json(report.widgets),
      schedule: report.schedule ? json(report.schedule) : undefined,
      createdAt: new Date(report.createdAt),
      updatedAt: new Date(report.updatedAt),
    })),
  });
  await prisma.notification.createMany({
    data: seed.notifications.map((item) => ({ ...item, createdAt: new Date(item.createdAt) })),
  });
  await prisma.notificationCampaign.createMany({
    data: seed.notificationCampaigns.map((campaign) => ({
      ...campaign,
      scheduledFor: toDate(campaign.scheduledFor),
      sentAt: toDate(campaign.sentAt),
      createdAt: new Date(campaign.createdAt),
      updatedAt: new Date(campaign.updatedAt),
    })),
  });
  console.log(
    `Analitik: ${seed.recommendations.length} öneri, ${seed.savedReports.length} rapor, ${seed.notifications.length} bildirim.`,
  );

  console.log(
    `Ölçme: ${seed.blueprints.length} blueprint, ${seed.attempts.length} deneme, ` +
      `${seed.sessions.length} oturum, ${seed.rubrics.length} rubrik.`,
  );
  console.log(
    `Tamam: ${seed.users.length} kullanıcı, ${seed.roleDefinitions.length} rol, ` +
      `${seed.loginEvents.length} giriş kaydı, ${seed.auditEvents.length} denetim kaydı, ` +
      `${seed.programs.length} program, ${seed.courses.length} ders, ` +
      `${seed.outcomes.length} kazanım, ${seed.contents.length} içerik, ` +
      `${seed.questions.length} soru, ${seed.questionVersions.length} soru versiyonu, ` +
      `${seed.exams.length} sınav, ${seed.itemAnalyses.length} madde analizi.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
