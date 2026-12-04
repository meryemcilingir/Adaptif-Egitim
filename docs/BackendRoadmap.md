# Backend Yol Haritası

> Frontend'in mock API'si (`src/app/core/api/mock`) gerçek bir NestJS backend'e taşınıyor.
> **Sıra kesindir ve değiştirilmez.** Bir adım bitmeden sonrakine geçilmez; her adım
> kullanıcı "devam et" dediğinde başlar.

**Teknoloji:** NestJS 12 + PostgreSQL 17 + Prisma 7 — kod `backend/` klasöründe.
**Sözleşme:** `src/app/core/api/api-endpoints.ts` (URL'ler) + `core/api/mock/handlers/**` (davranış).
Backend, mock'un cevap gövdelerini, hata biçimini (`{ code, message, details, fieldErrors }`) ve
başlıklarını (`Authorization`, `X-Active-Role`, `X-Correlation-Id`) birebir korur.

## Geçiş yöntemi

- **Yönlendirme:** `src/app/core/api/backend-routes.ts → REAL_BACKEND_ROUTES` listesindeki uçlar
  (metot + yol deseni, ör. `GET /api/courses/:id`) mock'a uğramadan gerçek backend'e gider
  (`proxy.conf.json` → `http://localhost:3000`). Önek değil tek tek uç listelenir: aynı önek
  altında farklı adımlara ait uçlar var (`/api/contents/:id` katalog, `/api/contents/:id/detail`
  öğrenme). Liste tüm `/api`'yi kapsadığında `mockBackendInterceptor` ve `FakeDb` kaldırılır.
- **Ortak kod:** `backend/scripts/sync-shared.mjs` frontend'in saf iş kurallarını, modellerini,
  izin matrisini, sorgu motorunu, alan doğrulayıcısını ve hata sınıfını `backend/src/shared/`
  altına aktarır (git'e girmez, her build/test öncesi yeniden üretilir). Kural ve mesajlar
  iki tarafta tek kaynaktan gelir. Yeni bir adımda gereken saf dosya `ENTRIES` listesine eklenir.
- **Eşdeğerlik testi:** `backend/scripts/parity.ts` aynı okuma isteklerini her rolle hem mock
  handler'lara (tarayıcısız, seed verisiyle) hem backend'e gönderir ve cevapları alan alan
  karşılaştırır. Her adımda yeni uçlar `PATHS` listesine eklenir; adım ancak 0 farkla biter.

## Adımlar

| # | Adım | Mock kaynağı | Durum |
|---|------|--------------|-------|
| 1 | **Auth ve kullanıcılar**: giriş, oturum, rol değiştirme, çıkış, sunucu saati, JWT, izin/kapsam guard'ları, audit yazıcı, seed | `auth.handlers.ts`, `mock-auth.ts`, `audit-writer.ts` | ✅ Tamamlandı (2026-12-04) |
| 2 | **Katalog**: program, ders, kazanım (önkoşul grafiği), içerik, dönem/cohort/kadro referansları | `handlers/catalog/**`, `crud/**`, `catalog.handlers.ts` | ✅ Tamamlandı (2026-12-04) |
| 3 | **Soru bankası** ve inceleme akışı (versiyon, yorum, onay/red/revizyon) | `assessment/question*.ts` | ✅ Tamamlandı (2026-12-04) |
| 4 | Blueprint ve sınav (doğrulama, otomatik soru seçimi, yayın) | `assessment/blueprint*.ts`, `exam*.ts` | ⏳ Sıradaki |
| 5 | Sınav oturumu ve notlandırma (sunucu saati, autosave, puanlama, rubrik) | `session/**`, `grading/**` | ⬜ |
| 6 | Öğrenme yolu ve öneriler | `learning/**` | ⬜ |
| 7 | Analitik raporları ve paneller | `analytics/**`, `dashboard/**` | ⬜ |
| 8 | Yönetim: kullanıcı/rol/dönem yönetimi, ayarlar, bildirim, kampanya, arama, audit listesi | `admin/**`, `notification*.ts`, `audit.handlers.ts` | ⬜ |
| 9 | Son: mock'un kaldırılması, dosya depolama, docker-compose ile tam kurulum, deploy | — | ⬜ |

## Geçiş dönemi kısıtları (bilinçli)

- **Veri iki yerde:** Taşınan modüller Postgres'i, henüz taşınmayanlar tarayıcıdaki `FakeDb`'yi
  kullanır. Seed iki tarafta aynı olduğu için OKUMA tutarlıdır. Ama backend'de yapılan bir
  değişiklik (ör. yeni ders) mock'taki ekranlara yansımaz; mock'taki bir doğrulama (ör. soru
  formunda "ders bulunamadı") yeni kaydı tanımayabilir. İlgili modül taşınınca kendiliğinden düzelir.
- **Sonraki adımlara bırakılan bütünlük kuralları** (ilgili tablo henüz backend'de yok):
  - ~~3. adımda: kazanım silinirken "bağlı soru varsa silinemez"~~ — 3. adımda eklendi.
  - 6. adımda: içerik silinirken "öğrenci ilerlemesi varsa silinemez" kuralı (`ContentsService`).
    Yalnızca taslak içerik silinebildiği ve öğrenci taslağı göremediği için şu an fiilen sağlanıyor.
- **Önden oluşturulan veri tabloları:** `exams` ve `item_analyses` tabloları 3. adımda oluşturuldu
  ve seed'le dolduruldu, çünkü soru detayı (kullanım listesi, istatistik) ve "sorunlu sorular"
  filtresi bu veriyi OKUR. Bu tabloların **uçları** kendi adımlarında taşınır (sınav → 4,
  madde analizi → 7). O adımlarda şema gerekirse genişletilir.

## Adım notları

### 1 — Auth ve kullanıcılar
- `POST /api/auth/login`, `GET /api/auth/session`, `POST /api/auth/switch-role`,
  `POST /api/auth/logout`, `GET /api/auth/server-time`.
- Parolalar bcrypt ile saklanır (demo parolası: `demo1234`).
- Token gerçek JWT'dir (`sub` = kullanıcı, `role` = aktif rol, 12 saat geçerli).
- Her istekte kullanıcı veritabanından okunur: askıya alınan / arşivlenen hesap token'ı olsa
  bile anında dışarıda kalır. (Başarısız girişlerle kilitlenen hesap yeni giriş yapamaz,
  açık oturumu ise mock'taki gibi sürer.) İzinler rol tanımlarından hesaplanır.
- Altyapı: `@Public()`, `@RequirePermissions()`, `@RequireAnyPermission()`, `@CurrentCaller()`,
  `AuditService`, `isWithinScope()`, global hata filtresi.

### 2 — Katalog
- Uçlar: `programs`, `courses`, `outcomes`, `contents` için liste/detay/oluştur/güncelle/sil/durum
  geçişi; `outcomes/graph`, `outcomes/graph/validate`, `outcomes/:id/prerequisites` (GET/PUT);
  `terms`, `cohorts`, `staff`.
- Ortak davranış `common/crud/` altında: `CrudService` (mock `createCrudHandlers`), `EntityStore`
  (ISO metin ↔ timestamp, veritabanı seviyesinde iyimser kilit), `createCrudController`.
- Liste uçları veriyi Postgres'ten alır, arama/filtre/sıralama/sayfalamayı mock'un sorgu
  motoruyla (`query-engine.ts`, ortak kod) yapar: Türkçe karakter duyarsız arama ve Türkçe
  sıralama birebir korunur. Katalog küçük (yüzlerce satır) olduğu için uygundur. **Büyük
  tablolarda** (deneme, ilerleme, ustalık, denetim kayıtları — 5–8. adımlar) sorgu SQL'e çevrilecek.
- Temel sıra kimliğe göre artandır (= seed sırası); eşit anahtarlı kayıtlar mock'la aynı sırada döner.
- Sayaçlar (ders/kazanım/içerik/öğrenci sayıları) her değişiklikten sonra SQL ile gerçek veriden
  yeniden hesaplanır (`CatalogCounters`).
- Mock'tan fark (iyileştirme): kazanımı ya da içeriği olan ders/kazanım silinmeye çalışıldığında
  veritabanı hatası (500) yerine anlaşılır bir 422 mesajı döner; yeni kimliklerde çakışma olmaz.
- Doğrulama: 38 backend birim testi, 204/204 eşdeğerlik (6 rol × 34 istek), yazma uçları için
  uçtan uca kontroller (oluştur, benzersiz kod, sürüm çakışması, geçiş kuralları, döngü, yetki, kapsam, sayaçlar).

### 3 — Soru bankası
- Uçlar: ortak CRUD + yayın akışı; `detail`, `versions` (GET/POST), `versions/compare`, `duplicate`,
  `favorite`, `soft-delete`, `restore`, `submit-review`, `resubmit-review`, `approve`,
  `request-revision`, `reject`, `comments`, `bulk`, `export`, `import/preview`.
- Tablolar: `questions` (cevap yapıları JSON), `question_versions` (değişmez snapshot, soru+sürüm
  tekil), `question_comments`; ayrıca okunan `exams`, `item_analyses`.
- **Zengin metin:** Soru gövdesi kaydedilmeden önce frontend'le ortak izin listesiyle temizlenir.
  Sunucuda `DOMParser` jsdom ile sağlanır (`common/html/rich-text.ts`); onsuz ortak kod bütün
  biçimlendirmeyi silerdi.
- **Güvenlik düzeltmeleri (mock'ta da vardı):**
  - Temizleyici, sökülen izinsiz etiketin İÇİNDEKİ etiketleri denetlemiyordu:
    `<div><img onerror=…></div>` olduğu gibi geçiyordu (XSS). Frontend kaynağında düzeltildi,
    iki tarafın testine eklendi.
  - Toplu yayınlama/arşivleme/taslağa alma `question:write` ile açıktı; eğitmen ölçme uzmanının
    yayın kararını toplu işlemle verebiliyordu. Artık `question:publish` ister; yetkisiz satırlar
    gerekçesiyle `failed` listesine girer (arayüz değişmeden çalışır).
- Mock'tan diğer farklar: toplu silme de denetim kaydına yazılır; toplu yayında `publishedAt`
  doldurulur; inceleme kararlarında eşzamanlı değişiklik 409 ile reddedilir (iki uzman aynı
  soruya aynı anda karar veremez).
- Doğrulama: 43 backend birim testi, 330/330 eşdeğerlik, frontend 485 test; inceleme akışı uçtan
  uca (eğitmen yazar → uzman revizyon ister → eğitmen düzeltir → uzman onaylar → yayın →
  snapshot → yeni versiyon; XSS temizliği, yetki ve kapsam kontrolleri).
