# Backend Yol Haritası

> Frontend'in mock API'si (`src/app/core/api/mock`) gerçek bir NestJS backend'e taşınıyor.
> **Sıra kesindir ve değiştirilmez.** Bir adım bitmeden sonrakine geçilmez; her adım
> kullanıcı "devam et" dediğinde başlar.

**Teknoloji:** NestJS 11 + PostgreSQL + Prisma — kod `backend/` klasöründe.
**Sözleşme:** `src/app/core/api/api-endpoints.ts` (URL'ler) + `core/api/mock/handlers/**` (davranış).
Backend, mock'un cevap gövdelerini, hata biçimini (`{ code, message, details, fieldErrors }`) ve
başlıklarını (`Authorization`, `X-Active-Role`, `X-Correlation-Id`) birebir korur.

## Geçiş yöntemi

`src/app/core/api/backend-routes.ts` içindeki `REAL_BACKEND_PREFIXES` listesine giren yollar
mock'a uğramadan gerçek backend'e gider (`proxy.conf.json` → `http://localhost:3000`).
Her adım bittiğinde ilgili önek listeye eklenir. Liste tüm `/api`'yi kapsadığında
`mockBackendInterceptor` ve `FakeDb` tamamen kaldırılır.

## Adımlar

| # | Adım | Mock kaynağı | Durum |
|---|------|--------------|-------|
| 1 | **Auth ve kullanıcılar**: giriş, oturum, rol değiştirme, çıkış, sunucu saati, JWT, izin/kapsam guard'ları, audit yazıcı, seed | `auth.handlers.ts`, `mock-auth.ts`, `audit-writer.ts` | ✅ Tamamlandı (2026-12-04) |
| 2 | Katalog: program, ders, kazanım (önkoşul grafiği), içerik, dönem/cohort/kadro referansları | `handlers/catalog/**`, `crud/**` | ⏳ Sıradaki |
| 3 | Soru bankası ve inceleme akışı (versiyon, yorum, onay/red/revizyon) | `assessment/question*.ts` | ⬜ |
| 4 | Blueprint ve sınav (doğrulama, otomatik soru seçimi, yayın) | `assessment/blueprint*.ts`, `exam*.ts` | ⬜ |
| 5 | Sınav oturumu ve notlandırma (sunucu saati, autosave, puanlama, rubrik) | `session/**`, `grading/**` | ⬜ |
| 6 | Öğrenme yolu ve öneriler | `learning/**` | ⬜ |
| 7 | Analitik raporları ve paneller | `analytics/**`, `dashboard/**` | ⬜ |
| 8 | Yönetim: kullanıcı/rol/dönem yönetimi, ayarlar, bildirim, kampanya, arama, audit listesi | `admin/**`, `notification*.ts`, `audit.handlers.ts` | ⬜ |
| 9 | Son: mock'un kaldırılması, dosya depolama, docker-compose ile tam kurulum, deploy | — | ⬜ |

## Adım notları

### 1 — Auth ve kullanıcılar
- `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/switch-role`,
  `POST /api/auth/logout`, `GET /api/auth/server-time`.
- Parolalar bcrypt ile saklanır (demo parolası: `demo1234`).
- Token gerçek JWT'dir (`sub` = kullanıcı, `role` = aktif rol, 12 saat geçerli).
- Her istekte kullanıcı veritabanından okunur: askıya alınan / arşivlenen hesap token'ı olsa
  bile anında dışarıda kalır. (Başarısız girişlerle kilitlenen hesap yeni giriş yapamaz,
  açık oturumu ise mock'taki gibi sürer.) İzinler rol tanımlarından hesaplanır.
- Hazır altyapı (sonraki adımlar kullanacak): `@RequirePermissions()`, `@CurrentUser()`,
  `@Public()`, `AuditService`, `isWithinScope()`, global hata filtresi.
- Bu adımda yalnızca `users`, `role_definitions`, `system_settings`, `login_events`,
  `audit_events` tabloları var. Kullanıcının `courseIds/cohortIds/programId` alanları
  şimdilik dizi/metin olarak tutulur; ilgili tablolar 2. adımda gelince ilişki kurulur.
