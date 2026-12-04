/**
 * Gerçek backend'e taşınmış uç noktalar (docs/BackendRoadmap.md).
 *
 * Bu öneklerle başlayan istekler mock'a UĞRAMAZ; ağa çıkar ve geliştirme
 * sunucusunun proxy'si (`proxy.conf.json`) üzerinden NestJS backend'e gider.
 * Her yol haritası adımı tamamlandığında ilgili önek buraya eklenir; liste
 * tüm `/api`'yi kapsadığında mock backend tamamen kaldırılır.
 */
export const REAL_BACKEND_PREFIXES: readonly string[] = [
  // 1. adım — kimlik doğrulama
  '/api/auth/',
];

export function isRealBackendRoute(url: string): boolean {
  return REAL_BACKEND_PREFIXES.some((prefix) => url.startsWith(prefix));
}
