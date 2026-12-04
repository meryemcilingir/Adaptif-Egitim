/**
 * Demo verisini veritabanına yükler.
 *
 * Veri, frontend mock'unun ÜRETTİĞİ setin aynısıdır (`buildSeed()`): kimlikler,
 * isimler, e-postalar birebir eşleşir. Böylece mock'tan backend'e taşınan her
 * adımda ekranlar aynı kayıtları göstermeye devam eder.
 *
 * Çalıştırma: `npm run db:seed` (ya da `npx prisma db seed`).
 * Var olan veriyi SİLER ve baştan yazar — yalnızca geliştirme ortamı içindir.
 */
import 'dotenv/config';

import { PrismaPg } from '@prisma/adapter-pg';
import bcrypt from 'bcryptjs';

import { buildSeed } from '../../src/app/core/api/mock/seed/build-seed';
import { PrismaClient } from '../src/generated/prisma/client.js';

const prisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }),
});

const toDate = (value: string | null | undefined): Date | null => (value ? new Date(value) : null);

interface PublishableDates {
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly publishedAt: string | null;
  readonly archivedAt: string | null;
}

async function main(): Promise<void> {
  console.log('Seed verisi üretiliyor (frontend buildSeed)...');
  const seed = buildSeed();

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

  console.log(
    `Tamam: ${seed.users.length} kullanıcı, ${seed.roleDefinitions.length} rol, ` +
      `${seed.loginEvents.length} giriş kaydı, ${seed.auditEvents.length} denetim kaydı, ` +
      `${seed.programs.length} program, ${seed.courses.length} ders, ` +
      `${seed.outcomes.length} kazanım, ${seed.contents.length} içerik.`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
