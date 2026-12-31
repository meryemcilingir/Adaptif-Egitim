/**
 * Eşdeğerlik testi: aynı istek mock'a ve gerçek backend'e gönderilir, cevaplar karşılaştırılır.
 *
 * Mock handler'ları tarayıcı olmadan, frontend'in demo verisiyle (`buildSeed()`)
 * bellekte çalıştırılır. Backend ise aynı seed'le doldurulmuş veritabanından cevap
 * verir. İki cevap alan alan aynı olmalıdır — "frontend hiçbir şey fark etmez"
 * iddiasının kanıtı budur.
 *
 * Yalnızca OKUMA istekleri karşılaştırılır (yazma istekleri iki tarafı ayrıştırır).
 * Çalıştırmadan önce: `npm run db:seed` ve backend açık olmalı.
 *
 *   npx tsx scripts/parity.ts              # tüm durumlar
 *   npx tsx scripts/parity.ts outcomes     # adı "outcomes" içerenler
 */
import 'dotenv/config';
import { createHmac } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';

import { buildSeed } from '../../src/app/core/api/mock/seed/build-seed';
import { parseSeedLang } from '../../src/app/core/api/mock/seed/seed-lang';
import { Collection } from '../../src/app/core/api/mock/db/collection';
import { MOCK_HANDLERS } from '../../src/app/core/api/mock/handlers/handler-registry';
import { isWithinScope, resolveCaller } from '../../src/app/core/api/mock/mock-auth';
import { MockHttpError } from '../../src/app/core/api/mock/mock-errors';
import { MockRouter, parsePageRequest } from '../../src/app/core/api/mock/mock-router';
import type { Role } from '../../src/app/core/auth/permission.model';

const API = process.env.API_URL ?? 'http://localhost:3000';

const ACCOUNTS: Readonly<Record<string, string>> = {
  student: 'student@adaptif.dev',
  instructor: 'instructor@adaptif.dev',
  specialist: 'specialist@adaptif.dev',
  manager: 'manager@adaptif.dev',
  observer: 'observer@adaptif.dev',
  admin: 'admin@adaptif.dev',
};

/** [hesap, yol] — her yol her hesapla denenir; yetkisizlikte iki tarafın da aynı hatayı vermesi beklenir. */
const PATHS: readonly string[] = [
  // 2. adım — katalog
  '/api/programs?page=1&size=25',
  '/api/programs?page=1&size=5&search=yazilim&sort=courseCount,desc',
  '/api/programs?page=2&size=3&filter.state=PUBLISHED,DRAFT',
  '/api/courses?page=1&size=100',
  '/api/courses?page=1&size=10&sort=name,asc&filter.level=advanced',
  '/api/courses?page=1&size=10&search=veri&filter.category=core',
  '/api/outcomes?page=1&size=50',
  '/api/outcomes?page=1&size=20&filter.hasPrerequisite=true&sort=prerequisiteCount,desc',
  '/api/outcomes?page=3&size=10&filter.difficulty=hard&filter.level=apply,analyze',
  '/api/outcomes/graph',
  '/api/contents?page=1&size=100',
  '/api/contents?page=2&size=25&filter.type=video&sort=estimatedDurationMinutes,asc',
  '/api/contents?page=1&size=25&search=giris&filter.state=PUBLISHED',
  '/api/terms',
  '/api/cohorts',
  '/api/staff',
  '/api/staff?role=INSTRUCTOR',

  // 3. adım — soru bankası
  '/api/questions?page=1&size=100',
  '/api/questions?page=2&size=25&sort=points,desc',
  '/api/questions?page=1&size=25&search=dogru&filter.type=multiple_choice,single_choice',
  '/api/questions?page=1&size=50&filter.state=PUBLISHED&filter.difficulty=hard',
  '/api/questions?page=1&size=50&filter.flaggedOnly=true',
  '/api/questions?page=1&size=50&filter.favoriteOnly=true',
  '/api/questions?page=1&size=50&filter.reviewStatus=UNDER_REVIEW,REVISION_REQUESTED',

  // 4. adım — blueprint ve sınav
  '/api/blueprints?page=1&size=100',
  '/api/blueprints?page=1&size=10&sort=totalQuestions,desc&filter.cohortOnly=true',
  '/api/blueprints?page=1&size=10&search=vize&filter.state=PUBLISHED',
  '/api/exams?page=1&size=100',
  '/api/exams?page=1&size=10&sort=opensAt,desc',
  '/api/exams?page=2&size=10&sort=questionCount,asc&filter.state=PUBLISHED,DRAFT',
  '/api/exams?page=1&size=10&search=final',

  // 5. adım — denemeler, değerlendirme, öğrenci geçmişi
  '/api/attempts?page=1&size=100',
  '/api/attempts?page=2&size=25&sort=scorePercent,desc&filter.state=GRADED,RELEASED',
  '/api/grading/queue?page=1&size=50',
  '/api/grading/queue?page=1&size=10&sort=studentName,asc&filter.state=PENDING_MANUAL',
  '/api/grading/conflicts?page=1&size=50&sort=state,desc',
  '/api/my/exam-history',

  // 6. adım — öğrenme
  '/api/learning/path',
  '/api/learning/recommendations',
  '/api/learning/recommendations?limit=3',

  // 7. adım — analitik ve paneller (her rol kendi panelini alır)
  '/api/analytics/dashboard',
  '/api/analytics/mastery',
  '/api/analytics/cohort',
  '/api/analytics/item-analysis?page=1&size=50',
  '/api/analytics/item-analysis?page=1&size=10&filter.flags=low_discrimination,too_easy',
  '/api/analytics/recommendations',
  '/api/analytics/overview',
  '/api/analytics/overview?preset=last7',
  '/api/analytics/outcomes?page=1&size=50',
  '/api/analytics/outcomes?page=1&size=10&sort=coveragePercent,desc',
  '/api/analytics/mastery-matrix',
  '/api/analytics/difficulty',
  '/api/analytics/trends',
  '/api/analytics/trends?preset=last90',
  '/api/analytics/recommendation-performance',
  '/api/analytics/velocity',
  '/api/analytics/performers',
  '/api/analytics/saved-reports',
  '/api/analytics/yok',

  // 8. adım — yönetim (yalnızca yönetici yetkili; diğer roller 403 almalı), bildirim, denetim
  '/api/users?page=1&size=50',
  '/api/users?page=1&size=10&search=ozturk&filter.role=STUDENT&sort=email,desc',
  '/api/users?page=1&size=25&filter.state=INVITED,SUSPENDED',
  '/api/admin/roles',
  '/api/admin/terms',
  '/api/admin/settings',
  '/api/admin/notification-campaigns?page=1&size=25',
  '/api/admin/overview',
  '/api/admin/health',
  '/api/admin/search?q=veri',
  '/api/admin/search?q=a',
  '/api/notifications',
  '/api/audit-events?page=1&size=50',
  '/api/audit-events?page=1&size=10&filter.module=course,question&filter.result=success',
  '/api/audit-events/timeline?limit=30',
  '/api/audit-events/timeline?limit=10&module=exam',
];

/** Seed'deki kimliklerden türetilen detay yolları (ilk birkaç kayıt). */
function detailPaths(seed: ReturnType<typeof buildSeed>): string[] {
  return [
    ...seed.programs.slice(0, 2).map((item) => `/api/programs/${item.id}`),
    ...seed.courses.slice(0, 3).map((item) => `/api/courses/${item.id}`),
    ...seed.outcomes.slice(0, 3).map((item) => `/api/outcomes/${item.id}`),
    ...seed.outcomes.slice(0, 3).map((item) => `/api/outcomes/${item.id}/prerequisites`),
    `/api/outcomes/graph?courseId=${seed.courses[0]!.id}`,
    `/api/cohorts?programId=${seed.programs[0]!.id}`,
    ...seed.contents.slice(0, 3).map((item) => `/api/contents/${item.id}`),
    '/api/programs/yok',
    // Soru: yayında olan, incelemede olan ve versiyonu çok olan örnekler.
    ...pickQuestions(seed).flatMap((id) => [
      `/api/questions/${id}`,
      `/api/questions/${id}/detail`,
      `/api/questions/${id}/versions`,
    ]),
    ...multiVersionQuestion(seed),
    '/api/questions/yok/detail',
    ...seed.blueprints.slice(0, 4).flatMap((item) => [`/api/blueprints/${item.id}`, `/api/blueprints/${item.id}/detail`]),
    ...pickExams(seed).flatMap((id) => [`/api/exams/${id}`, `/api/exams/${id}/detail`, `/api/exams/${id}/validate`]),
    '/api/exams/yok/detail',
    ...pickAttempts(seed).flatMap((id) => [`/api/attempts/${id}`, `/api/attempts/${id}/detail`]),
    ...seed.exams.filter((exam) => exam.state === 'PUBLISHED').slice(0, 3).map((exam) => `/api/exams/${exam.id}/waiting-room`),
    // Öğrencinin gördüğü yayındaki içerikler (kilitli ve açık örnekler) + başka öğrencinin yolu.
    ...seed.contents.filter((content) => content.state === 'PUBLISHED').slice(0, 6).map((content) => `/api/contents/${content.id}/detail`),
    `/api/learning/path?courseId=${seed.courses[0]!.id}`,
    `/api/learning/path?studentId=${seed.users.find((user) => user.roles.includes('STUDENT'))!.id}`,
    // Analitik: belirli öğrenci/grup raporları, filtreler, karşılaştırma.
    ...seed.users.filter((user) => user.roles.includes('STUDENT')).slice(0, 2).map((user) => `/api/analytics/students/${user.id}`),
    ...seed.cohorts.slice(0, 2).map((cohort) => `/api/analytics/cohorts/${cohort.id}`),
    `/api/analytics/overview?programId=${seed.programs[0]!.id}&courseId=${seed.courses[0]!.id}`,
    `/api/analytics/difficulty?courseId=${seed.courses[0]!.id}`,
    `/api/analytics/mastery?studentId=${seed.users.find((user) => user.roles.includes('STUDENT'))!.id}`,
    `/api/analytics/compare?kind=cohort&ids=${seed.cohorts.slice(0, 2).map((cohort) => cohort.id).join(',')}`,
    `/api/analytics/compare?kind=student&ids=${seed.users.filter((user) => user.roles.includes('STUDENT')).slice(0, 2).map((user) => user.id).join(',')}`,
    '/api/analytics/compare?kind=student&ids=tek',
    ...seed.users.slice(0, 3).flatMap((user) => [`/api/users/${user.id}`, `/api/users/${user.id}/detail`]),
    '/api/users/yok',
  ];
}

/** Her durumdan bir deneme + demo öğrencisinin denemeleri. */
function pickAttempts(seed: ReturnType<typeof buildSeed>): string[] {
  const picked = new Set<string>();
  for (const state of ['AUTO_GRADED', 'PENDING_MANUAL', 'GRADED', 'RELEASED', 'UNDER_REVIEW']) {
    const attempt = seed.attempts.find((item) => item.state === state);
    if (attempt) picked.add(attempt.id);
  }
  const student = seed.users.find((user) => user.email === ACCOUNTS['student']);
  for (const attempt of seed.attempts.filter((item) => item.studentId === student?.id).slice(0, 3)) picked.add(attempt.id);
  return [...picked];
}

/** Her durumdan (taslak, yayında, arşiv…) ve blueprint'li/blueprint'siz birer sınav. */
function pickExams(seed: ReturnType<typeof buildSeed>): string[] {
  const picked = new Set<string>();
  for (const state of ['DRAFT', 'REVIEW', 'PUBLISHED', 'ARCHIVED']) {
    const exam = seed.exams.find((item) => item.state === state);
    if (exam) picked.add(exam.id);
  }
  const withoutBlueprint = seed.exams.find((item) => item.blueprintId === null);
  if (withoutBlueprint) picked.add(withoutBlueprint.id);
  return [...picked];
}

function pickQuestions(seed: ReturnType<typeof buildSeed>): string[] {
  const states = ['PUBLISHED', 'REVIEW', 'DRAFT', 'ARCHIVED'];
  return states
    .map((state) => seed.questions.find((question) => question.state === state && question.deletedAt === null)?.id)
    .filter((id): id is string => id !== undefined);
}

function multiVersionQuestion(seed: ReturnType<typeof buildSeed>): string[] {
  const counts = new Map<string, number>();
  for (const version of seed.questionVersions) counts.set(version.questionId, (counts.get(version.questionId) ?? 0) + 1);
  const id = [...counts.entries()].find(([, count]) => count >= 2)?.[0];
  return id ? [`/api/questions/${id}/versions/compare?from=1&to=2`] : [];
}

/**
 * Seed birkaç sınavı gerçek saate göre "şu an açık" yapar. Veritabanı hangi saatle
 * doldurulduysa ( → ) mock verisi de o saatle üretilir.
 */
function seedAtDatabaseClock(): ReturnType<typeof buildSeed> {
  const clock = Number(readFileSync(new URL('../.seed-clock', import.meta.url), 'utf8'));
  if (!Number.isFinite(clock)) throw new Error('.seed-clock okunamadı — önce npm run db:seed çalıştırın.');
  // Veritabanı hangi dilde doldurulduysa mock da o dilde üretilir (eski kurulumlarda dosya yoktur: tr).
  const langFile = new URL('../.seed-lang', import.meta.url);
  const lang = parseSeedLang(existsSync(langFile) ? readFileSync(langFile, 'utf8') : undefined);
  const original = Date.now;
  Date.now = () => clock;
  try {
    const translations =
      lang === 'en'
        ? (JSON.parse(
            readFileSync(new URL('../../public/i18n/en.json', import.meta.url), 'utf8'),
          ) as Record<string, unknown>)
        : undefined;
    return buildSeed(lang, { translations });
  } finally {
    Date.now = original;
  }
}

interface Result {
  readonly status: number;
  readonly body: unknown;
}

async function main(): Promise<void> {
  const filter = process.argv[2] ?? '';
  const seed = seedAtDatabaseClock();
  const collections = new Map(
    Object.entries(seed).map(([name, rows]) => [name, new Collection(name, rows as never[], () => {})]),
  );
  const db = { collection: (name: string) => collections.get(name)! } as never;
  const router = new MockRouter().register(MOCK_HANDLERS);

  const users = seed.users;
  const paths = [...PATHS, ...detailPaths(seed)].filter((path) => path.includes(filter));
  let failures = 0;
  let total = 0;

  for (const [account, email] of Object.entries(ACCOUNTS)) {
    const user = users.find((item) => item.email === email)!;
    const role = user.roles[0] as Role;
    const token = mintToken(user.id, role);

    for (const path of paths) {
      total++;
      const [mock, real] = [mockRequest(router, db, path, user.id, role), await backendRequest(path, token)];
      const difference = diff(normalize(expectedDeviation(account, path, mock)), normalize(real));
      if (difference) {
        failures++;
        console.log(`✗ ${account.padEnd(10)} GET ${path}\n    ${difference}`);
      }
    }
  }

  console.log(`\n${total - failures}/${total} eşdeğer${failures ? ` — ${failures} FARK` : ''}`);
  process.exitCode = failures ? 1 : 0;
}

function mockRequest(router: MockRouter, db: never, url: string, userId: string, role: Role): Result {
  const [path, queryString = ''] = url.split('?');
  const query = new URLSearchParams(queryString);
  const headers = new Map([
    ['authorization', `Bearer mock.${userId}.${role}`],
    ['x-active-role', role],
  ]);
  const request = { headers: { get: (name: string) => headers.get(name.toLowerCase()) ?? null } } as never;
  const matched = router.match('GET', path!);
  if (!matched) return { status: 404, body: null };

  try {
    const caller = resolveCaller(request, db);
    const response = matched.handler.handle({
      db: path === '/api/admin/search' && caller ? scopedSearchDb(db, caller) : db,
      request,
      params: matched.params,
      query,
      page: parsePageRequest(query),
      body: null,
      caller,
      now: Date.now(),
    }) as Result;
    return { status: response.status, body: response.body };
  } catch (error) {
    if (error instanceof MockHttpError) return { status: error.status, body: error.toBody() };
    throw error;
  }
}

/**
 * Geliştirme anahtarıyla (`.env` → `JWT_SECRET`) imzalı oturum jetonu.
 *
 * Giriş ucu ÇAĞRILMAZ: her giriş denetim kaydı ve giriş olayı yazar; test
 * kendi verisini değiştirip "192 değil 195 denetim kaydı" gibi sahte farklar
 * üretirdi. Jeton, backend'in `TokenService`'iyle aynı biçimdedir (HS256).
 */
function mintToken(userId: string, role: string): string {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET bulunamadı (backend/.env).');
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = `${encode({ alg: 'HS256', typ: 'JWT' })}.${encode({ sub: userId, role, iat, exp: iat + 3600 })}`;
  return `${unsigned}.${createHmac('sha256', secret).update(unsigned).digest('base64url')}`;
}

async function backendRequest(path: string, token: string): Promise<Result> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Uç bulunamadı (mock: eşleşme yok) ile kayıt bulunamadı ayrımı mesaj düzeyinde yapılmaz. */
/**
 * BİLİNÇLİ farklar — mock'taki bir açığın backend'de kapatıldığı yerler.
 *
 * Fark görmezden gelinmez: mock cevabına beklenen düzeltme uygulanır ve backend'in
 * TAM OLARAK bu sonucu verdiği doğrulanır. Böylece düzeltmenin kendisi de test edilir.
 *
 *  · BR-49 — öğrenci, sonucu açıklanmamış denemesinde puan/doğru cevap/not almaz.
 */
function expectedDeviation(account: string, path: string, result: Result): Result {
  if (account !== 'student' || result.status !== 200 || !path.startsWith('/api/attempts')) return result;

  const redactAttempt = (attempt: Record<string, any>) =>
    attempt.state === 'RELEASED'
      ? attempt
      : {
          ...attempt,
          totalScore: 0,
          scorePercent: 0,
          passed: false,
          scoreHistory: [],
          answers: attempt.answers.map((answer: Record<string, unknown>) => ({
            ...answer,
            awardedPoints: 0,
            correct: null,
            feedback: '',
            rubricScores: [],
            gradedBy: null,
          })),
        };

  const body = result.body as Record<string, any>;
  if (Array.isArray(body.items)) return { ...result, body: { ...body, items: body.items.map(redactAttempt) } };
  if (body.attempt) {
    if (body.attempt.state === 'RELEASED') return result;
    return {
      ...result,
      body: {
        ...body,
        attempt: redactAttempt(body.attempt),
        answers: body.answers.map((answer: Record<string, unknown>) => ({
          ...answer,
          expectedAnswer: '',
          awardedPoints: 0,
          correct: null,
          feedback: '',
          rubricScores: [],
          graderScores: [],
        })),
        rubrics: [],
        conflicts: [],
        regrades: [],
      },
    };
  }
  return { ...result, body: redactAttempt(body) };
}

/**
 * BİLİNÇLİ fark — genel arama: mock sınav ve soru sonuçlarını kapsam dışında da
 * döndürüyordu (eğitmen başka derslerin soru metinlerini görebiliyordu). Backend
 * bu iki koleksiyonu kullanıcının kapsamına daraltır; mock'a da AYNI daraltılmış
 * veri verilir ve sonucun birebir aynı olduğu doğrulanır.
 */
function scopedSearchDb(db: never, caller: NonNullable<ReturnType<typeof resolveCaller>>): never {
  const source = db as { collection(name: string): { all(): readonly Record<string, unknown>[] } };
  const narrowed = new Map<string, Collection<never>>([
    [
      'exams',
      new Collection(
        'exams',
        source.collection('exams').all().filter((exam) =>
          isWithinScope(caller, { courseId: exam['courseId'] as string, cohortIds: exam['cohortIds'] as string[] }),
        ) as never[],
        () => {},
      ),
    ],
    [
      'questions',
      new Collection(
        'questions',
        source.collection('questions').all().filter((question) => isWithinScope(caller, { courseId: question['courseId'] as string })) as never[],
        () => {},
      ),
    ],
  ]);
  return { collection: (name: string) => narrowed.get(name) ?? source.collection(name) } as never;
}

/** Duvar saatine bağlı alanlar karşılaştırılmaz (iki taraf farklı milisaniyede cevaplar). */
const CLOCK_FIELDS = new Set(['serverNow', 'remainingMs', 'generatedAt', 'checkedAt']);

/**
 * Mock'ta hiç eşleşmeyen yol (`body === null`) ile backend'in 404 gövdesi
 * mesaj düzeyinde karşılaştırılmaz; yalnızca durum kodu.
 */
function normalize(result: Result): Result {
  return result.status === 404 ? { status: 404, body: { code: 'NOT_FOUND' } } : result;
}

/** İlk farkı okunur biçimde döner; aynıysa `null`. */
function diff(expected: unknown, actual: unknown, path = ''): string | null {
  if (Object.is(expected, actual)) return null;
  if (typeof expected !== typeof actual || expected === null || actual === null || typeof expected !== 'object') {
    return `${path || '(kök)'}: mock=${preview(expected)} backend=${preview(actual)}`;
  }
  if (Array.isArray(expected) !== Array.isArray(actual)) return `${path}: dizi/nesne uyuşmuyor`;

  if (Array.isArray(expected)) {
    const other = actual as unknown[];
    if (expected.length !== other.length) return `${path}.length: mock=${expected.length} backend=${other.length}`;
    for (let i = 0; i < expected.length; i++) {
      const found = diff(expected[i], other[i], `${path}[${i}]`);
      if (found) return found;
    }
    return null;
  }

  const a = expected as Record<string, unknown>;
  const b = actual as Record<string, unknown>;
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (CLOCK_FIELDS.has(key)) continue;
    const found = diff(a[key], b[key], path ? `${path}.${key}` : key);
    if (found) return found;
  }
  return null;
}

function preview(value: unknown): string {
  const text = JSON.stringify(value) ?? String(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

await main();
