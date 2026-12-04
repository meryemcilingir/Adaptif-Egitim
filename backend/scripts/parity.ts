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
import { buildSeed } from '../../src/app/core/api/mock/seed/build-seed';
import { Collection } from '../../src/app/core/api/mock/db/collection';
import { MOCK_HANDLERS } from '../../src/app/core/api/mock/handlers/handler-registry';
import { resolveCaller } from '../../src/app/core/api/mock/mock-auth';
import { MockHttpError } from '../../src/app/core/api/mock/mock-errors';
import { MockRouter, parsePageRequest } from '../../src/app/core/api/mock/mock-router';
import type { Role } from '../../src/app/core/auth/permission.model';

const API = process.env.API_URL ?? 'http://localhost:3000';
const PASSWORD = 'demo1234';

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
  ];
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

interface Result {
  readonly status: number;
  readonly body: unknown;
}

async function main(): Promise<void> {
  const filter = process.argv[2] ?? '';
  const seed = buildSeed();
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
    const token = await login(email);

    for (const path of paths) {
      total++;
      const [mock, real] = [mockRequest(router, db, path, user.id, role), await backendRequest(path, token)];
      const difference = diff(normalize(mock), normalize(real));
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
    const response = matched.handler.handle({
      db,
      request,
      params: matched.params,
      query,
      page: parsePageRequest(query),
      body: null,
      caller: resolveCaller(request, db),
      now: Date.now(),
    }) as Result;
    return { status: response.status, body: response.body };
  } catch (error) {
    if (error instanceof MockHttpError) return { status: error.status, body: error.toBody() };
    throw error;
  }
}

async function login(email: string): Promise<string> {
  const response = await fetch(`${API}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  });
  if (!response.ok) throw new Error(`Giriş başarısız (${email}): ${response.status}`);
  return ((await response.json()) as { session: { token: string } }).session.token;
}

async function backendRequest(path: string, token: string): Promise<Result> {
  const response = await fetch(`${API}${path}`, { headers: { Authorization: `Bearer ${token}` } });
  const text = await response.text();
  return { status: response.status, body: text ? JSON.parse(text) : null };
}

/** Uç bulunamadı (mock: eşleşme yok) ile kayıt bulunamadı ayrımı mesaj düzeyinde yapılmaz. */
function normalize(result: Result): Result {
  return result.status === 404 && result.body === null
    ? { status: 404, body: { code: 'NOT_FOUND' } }
    : result;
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
