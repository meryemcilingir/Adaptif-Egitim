/**
 * Gerçek backend'e taşınmış uç noktalar (docs/BackendRoadmap.md).
 *
 * Bu listedeki istekler mock'a UĞRAMAZ; ağa çıkar ve geliştirme sunucusunun
 * proxy'si (`proxy.conf.json`) üzerinden NestJS backend'e gider.
 *
 * Neden önek değil de tek tek uç? Aynı önek altında farklı adımlara ait uçlar
 * var: `/api/contents/:id` katalogdur (2. adım) ama `/api/contents/:id/detail`
 * öğrenme modülüdür (6. adım). Önekle yönlendirmek henüz yazılmamış uçları
 * backend'e gönderip bozardı. Desen sözdizimi mock router'ınkiyle aynıdır.
 *
 * Liste tüm `/api`'yi kapsadığında mock backend tamamen kaldırılır.
 */
export const REAL_BACKEND_ROUTES: readonly string[] = [
  // 1. adım — kimlik doğrulama
  'POST /api/auth/login',
  'GET /api/auth/session',
  'POST /api/auth/switch-role',
  'POST /api/auth/logout',
  'GET /api/auth/server-time',

  // 2. adım — katalog
  ...crudRoutes('/api/programs'),
  'GET /api/outcomes/graph',
  'POST /api/outcomes/graph/validate',
  'GET /api/outcomes/:id/prerequisites',
  'PUT /api/outcomes/:id/prerequisites',
  ...crudRoutes('/api/outcomes'),
  ...crudRoutes('/api/courses'),
  ...crudRoutes('/api/contents'),
  'GET /api/terms',
  'GET /api/cohorts',
  'GET /api/staff',

  // 3. adım — soru bankası ve inceleme akışı
  'POST /api/questions/bulk',
  'POST /api/questions/export',
  'POST /api/questions/import/preview',
  'GET /api/questions/:id/detail',
  'GET /api/questions/:id/versions',
  'POST /api/questions/:id/versions',
  'GET /api/questions/:id/versions/compare',
  'POST /api/questions/:id/duplicate',
  'PUT /api/questions/:id/favorite',
  'POST /api/questions/:id/soft-delete',
  'POST /api/questions/:id/restore',
  'POST /api/questions/:id/submit-review',
  'POST /api/questions/:id/resubmit-review',
  'POST /api/questions/:id/approve',
  'POST /api/questions/:id/request-revision',
  'POST /api/questions/:id/reject',
  'POST /api/questions/:id/comments',
  ...crudRoutes('/api/questions'),

  // 4. adım — blueprint ve sınav
  'GET /api/blueprints/:id/detail',
  ...crudRoutes('/api/blueprints'),
  'GET /api/exams/:id/detail',
  'GET /api/exams/:id/validate',
  'POST /api/exams/:id/auto-select',
  'PUT /api/exams/:id/questions',
  'POST /api/exams/:id/duplicate',
  ...crudRoutes('/api/exams'),

  // 5. adım — sınav oturumu, denemeler ve değerlendirme
  'GET /api/exams/:id/waiting-room',
  'POST /api/exams/:id/session',
  'GET /api/sessions/:token',
  'PUT /api/sessions/:token/answers',
  'PUT /api/sessions/:token/flag',
  'POST /api/sessions/:token/heartbeat',
  'PUT /api/sessions/:token/position',
  'POST /api/sessions/:token/submit',
  'GET /api/my/exam-history',
  'GET /api/grading/queue',
  'GET /api/grading/conflicts',
  'GET /api/attempts',
  'GET /api/attempts/:id',
  'GET /api/attempts/:id/detail',
  'PUT /api/attempts/:id/grade',
  'POST /api/attempts/:id/regrade',
  'POST /api/attempts/:id/resolve-conflict',
  'POST /api/attempts/:id/release',

  // 6. adım — öğrenme yolu, öneriler, içerik detayı/ilerlemesi
  'GET /api/learning/path',
  'GET /api/learning/recommendations',
  'GET /api/contents/:id/detail',
  'PUT /api/contents/:id/progress',
  'POST /api/contents/bulk',

  // 7. adım — analitik raporları ve rol panelleri
  'GET /api/analytics/dashboard',
  'GET /api/analytics/mastery',
  'GET /api/analytics/cohort',
  'GET /api/analytics/item-analysis',
  'GET /api/analytics/recommendations',
  'GET /api/analytics/overview',
  'GET /api/analytics/students/:id',
  'GET /api/analytics/cohorts/:id',
  'GET /api/analytics/outcomes',
  'GET /api/analytics/mastery-matrix',
  'GET /api/analytics/difficulty',
  'GET /api/analytics/trends',
  'GET /api/analytics/recommendation-performance',
  'GET /api/analytics/velocity',
  'GET /api/analytics/performers',
  'GET /api/analytics/compare',
  'GET /api/analytics/saved-reports',
  'POST /api/analytics/saved-reports',
  'PUT /api/analytics/saved-reports/:id',
  'DELETE /api/analytics/saved-reports/:id',

  // 8. adım — yönetim, bildirimler, denetim kaydı
  'GET /api/users',
  'POST /api/users',
  'GET /api/users/:id/detail',
  'GET /api/users/:id',
  'PUT /api/users/:id',
  'DELETE /api/users/:id',
  'POST /api/users/:id/disable',
  'POST /api/users/:id/enable',
  'POST /api/users/:id/archive',
  'POST /api/users/:id/restore',
  'POST /api/users/:id/reset-password',
  'POST /api/users/:id/unlock',
  'GET /api/admin/roles',
  'POST /api/admin/roles',
  'PUT /api/admin/roles/:id',
  'POST /api/admin/roles/:id/duplicate',
  'POST /api/admin/roles/:id/archive',
  'GET /api/admin/terms',
  'POST /api/admin/terms',
  'PUT /api/admin/terms/:id',
  'POST /api/admin/terms/:id/archive',
  'GET /api/admin/settings',
  'PUT /api/admin/settings',
  'GET /api/admin/notification-campaigns',
  'POST /api/admin/notification-campaigns/preview',
  'POST /api/admin/notification-campaigns',
  'PUT /api/admin/notification-campaigns/:id',
  'POST /api/admin/notification-campaigns/:id/send',
  'DELETE /api/admin/notification-campaigns/:id',
  'GET /api/admin/overview',
  'GET /api/admin/health',
  'GET /api/admin/search',
  'GET /api/notifications',
  'POST /api/notifications/read-all',
  'POST /api/notifications/:id/read',
  'GET /api/audit-events',
  'GET /api/audit-events/timeline',
  'POST /api/audit-events',
];

/** Ortak CRUD + yayın iş akışı uçları (mock `createCrudHandlers` ile aynı küme). */
function crudRoutes(basePath: string): readonly string[] {
  return [
    `GET ${basePath}`,
    `POST ${basePath}`,
    `GET ${basePath}/:id`,
    `PUT ${basePath}/:id`,
    `DELETE ${basePath}/:id`,
    `POST ${basePath}/:id/transition`,
  ];
}

const COMPILED = REAL_BACKEND_ROUTES.map((route) => {
  const [method, path] = route.split(' ') as [string, string];
  const source = path
    .split('/')
    .map((segment) =>
      segment.startsWith(':') ? '[^/]+' : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/');
  return { method, pattern: new RegExp(`^${source}$`) };
});

export function isRealBackendRoute(method: string, url: string): boolean {
  const path = url.split('?')[0] ?? url;
  return COMPILED.some((route) => route.method === method && route.pattern.test(path));
}
