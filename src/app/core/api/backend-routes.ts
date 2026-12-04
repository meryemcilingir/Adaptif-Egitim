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
