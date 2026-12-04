# Backend Yol Haritası

> Frontend'in mock API'si (`src/app/core/api/mock`) gerçek bir NestJS backend'e taşınıyor.
> **Sıra kesindir ve değiştirilmez.** Bir adım bitmeden sonrakine geçilmez; her adım
> kullanıcı "devam et" dediğinde başlar.

**Teknoloji:** NestJS 12 + PostgreSQL 17 + Prisma 7 — kod `backend/` klasöründe.
**Sözleşme:** `src/app/core/api/api-endpoints.ts` (URL'ler) + `core/api/mock/handlers/**` (davranış).
Backend, mock'un cevap gövdelerini, hata biçimini (`{ code, message, details, fieldErrors }`) ve
başlıklarını (`Authorization`, `X-Active-Role`, `X-Correlation-Id`) birebir korur.

## Geçiş yöntemi

- **Yönlendirme (geçiş dönemi, 1–8. adımlar):** `backend-routes.ts` listesindeki uçlar (metot + yol
  deseni) mock'a uğramadan backend'e gidiyordu. 9. adımda tüm uçlar taşınmış olduğu için liste,
  `mockBackendInterceptor` ve `FakeDb` başlatması uygulamadan KALDIRILDI. Uygulama artık yalnızca
  gerçek backend'le konuşur (geliştirmede `proxy.conf.json`, Docker'da nginx).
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
| 4 | **Blueprint ve sınav** (doğrulama, otomatik soru seçimi, yayın) | `assessment/blueprint*.ts`, `exam*.ts` | ✅ Tamamlandı (2026-12-04) |
| 5 | Sınav oturumu ve notlandırma (sunucu saati, autosave, puanlama, rubrik) | `session/**`, `grading/**` | ✅ Tamamlandı (2026-12-05) |
| 6 | **Öğrenme yolu ve öneriler** | `learning/**` | ✅ Tamamlandı (2026-12-05) |
| 7 | **Analitik raporları ve paneller** | `analytics/**`, `dashboard/**` | ✅ Tamamlandı (2026-12-05) |
| 8 | **Yönetim**: kullanıcı/rol/dönem yönetimi, ayarlar, bildirim, kampanya, arama, audit listesi | `admin/**`, `notification*.ts`, `audit.handlers.ts` | ✅ Tamamlandı (2026-12-05) |
| 9 | **Son**: mock'un uygulamadan kaldırılması, docker-compose ile tam kurulum (dosya depolama ve yayına alma: bkz. not 9) | — | ✅ Tamamlandı (2026-12-05) |

## Geçiş dönemi kısıtları (bilinçli)

- **Veri iki yerde:** Taşınan modüller Postgres'i, henüz taşınmayanlar tarayıcıdaki `FakeDb`'yi
  kullanır. Seed iki tarafta aynı olduğu için OKUMA tutarlıdır. Ama backend'de yapılan bir
  değişiklik (ör. yeni ders) mock'taki ekranlara yansımaz; mock'taki bir doğrulama (ör. soru
  formunda "ders bulunamadı") yeni kaydı tanımayabilir. İlgili modül taşınınca kendiliğinden düzelir.
- **Sonraki adımlara bırakılan bütünlük kuralları** (ilgili tablo henüz backend'de yok):
  - ~~3. adımda: kazanım silinirken "bağlı soru varsa silinemez"~~ — 3. adımda eklendi.
  - ~~6. adımda: içerik silinirken "öğrenci ilerlemesi varsa silinemez"~~ — 6. adımda eklendi.
  Bu listede bekleyen kural kalmadı.
- **Önden oluşturulan veri tabloları** (yalnızca OKUNUR; uçları kendi adımında taşınır):
  - `notifications`, `notification_campaigns` (7. adımda) — paneller okur → uçlar 8. adımda.
  - (Önceki önden tablolar — `exams`, `attempts`, `item_analyses` — uçlarıyla birlikte tamamlandı.)
- **Ekleme sırası (`seq`):** `content_progress`, `mastery_scores`, `recommendations`, `login_events`,
  `audit_events`, `notifications` tablolarında kimlikler seed sırasıyla aynı sıralanmaz (`prg_1000` <
  `prg_101`). Mock bu kayıtları ekleme sırasıyla işler; sıraya bağlı sonuçlar (ilk 10 kazanım, trend
  yüzdeleri) değişmesin diye temel sıra `seq` sütunudur. `seq` hiçbir API cevabına girmez.
- **Seed saati:** Seed birkaç sınavı "şu an açık" olsun diye gerçek saate göre üretir. Kullanılan
  saat `backend/.seed-clock` dosyasına yazılır; eşdeğerlik testi mock verisini aynı saatle üretir.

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

### 4 — Blueprint ve sınav
- Uçlar: `blueprints` ortak CRUD + `:id/detail`; `exams` ortak CRUD + `:id/detail`, `:id/validate`,
  `:id/auto-select`, `:id/questions` (PUT), `:id/duplicate`.
- Doğrulama motoru (`exam-validation.ts`), otomatik soru seçici (`question-selector.ts`), blueprint
  özeti ve çalışma durumu frontend'le ortak. Mock'un `exam-context.ts` dosyası hedefli sorgularla
  yeniden yazıldı (`assessment/exam-context.ts`); mock tüm koleksiyonları tarıyordu.
- Blueprint'in yayın kilidi bilinçli olarak farklıdır: yayındaki plan düzenlenebilir, yalnızca arşiv
  kilitlidir (`CrudConfig.updateGuard`). Sınavlar plan satırlarını seçim anında kopyaladığı için
  plan değişikliği mevcut sınavları etkilemez.
- Mock'tan farklar: soru listesi kaydı ve otomatik seçim eşzamanlı değişikliğe karşı 409 ile korunur;
  sınav tarihleri ISO biçimine normalize edilir.
- Doğrulama: 480/480 eşdeğerlik, frontend 486 test; uçtan uca plan → sınav → otomatik seçim →
  doğrulama → yayın (engellenen ve başarılı yol), yayın sonrası kilit, kopyalama, sıralama, yetki.

### 5 — Sınav oturumu ve notlandırma
- Uçlar: `exams/:id/waiting-room`, `exams/:id/session` (200 mevcut / 201 yeni), `sessions/:token` (GET),
  `answers`, `flag`, `heartbeat`, `position`, `submit`, `my/exam-history`; `grading/queue`,
  `grading/conflicts`, `attempts` (liste, detay), `grade`, `regrade`, `resolve-conflict`, `release`.
- Tablolar: `exam_sessions`, `answer_drafts` (oturum+soru tekil), `rubrics`.
- Ortak kod: `session-context.ts` (doğru cevap ayıklama, BR-47) ve `grading-context.ts` frontend'den;
  `fake-db.ts` yerine arayüz taslağı (`STUBS`). Backend bu derleyicilere istek başına yalnızca
  gereken satırlarla kurulmuş bellek-içi veritabanı verir (`common/request-db.ts`).
- Deneme listesi ve kuyruklarda veri kapsamı SQL'de uygulanır (büyük tablo).
- **Düzeltilen açıklar (mock'ta vardı):**
  - Sınava kayıt kontrolü yoktu: her öğrenci yayındaki her sınava, `exam:read` olan her rol de oturum
    açabiliyordu. Artık `session:start` + öğrencinin sınav grubunda olması gerekir.
  - Süre sonrası cevap kabulü yalnızca istemcinin bildirdiği saate bakıyordu. Artık sunucuya ulaşma anı da
    sınırlı (bitiş + 2 dk çevrimdışı eşitleme payı, `OFFLINE_SYNC_GRACE_MS`).
  - Oturum anahtarı tahmin edilebilirdi; artık rastgele.
  - Teslim tek işlem ve koşullu güncellemeyle: eşzamanlı çift teslim tek deneme üretir (BR-48).
    Aynı anda iki autosave birbirini ezmez. Süresi dolup terk edilen oturumları süpürücü kapatır.
  - `regrade`, `resolve-conflict`, `release` veri kapsamı denetlemiyordu (başka dersin eğitmeni
    puan değiştirebiliyordu).
  - Öğrenci, açıklanmamış sonucunda puanı ve **doğru cevapları** alabiliyordu (sınav açıkken
    paylaşılabilirdi). Artık sunucuda çıkarılır; arayüz de puanı yalnızca RELEASED'da gösterir (BR-49).
  - Sınav ekranı ve otomatik puanlama sorunun GÜNCEL hâlini kullanıyordu; artık sınavın bağlı olduğu
    sürümün kopyası kullanılır (BR-03).
- Eşdeğerlik testi bilinçli farkları açıkça modeller (`expectedDeviation`): mock cevabına beklenen
  düzeltme uygulanır ve backend'in tam bu sonucu verdiği doğrulanır. Saat alanları karşılaştırılmaz.
- Doğrulama: 606/606 eşdeğerlik, frontend 487 test; uçtan uca oturum (başlat, autosave, sürüm çakışması,
  eşzamanlı kayıt, işaret, bağlantı, çift teslim) + değerlendirme (kapsam, sürüm, puanlama, açıklama)
  ve BR-03 senaryosu.

### 6 — Öğrenme yolu ve öneriler
- Uçlar: `learning/path`, `learning/recommendations`, `contents/:id/detail`, `contents/:id/progress` (PUT),
  `contents/bulk`.
- Tablolar: `content_progress` (içerik+öğrenci tekil), `mastery_scores`. Öğrenme yolu ve öneriler
  saklanmaz; istek anında türetilir.
- `learning-context.ts` ortak koda alındı; backend her istekte yalnızca O ÖĞRENCİNİN satırlarını
  (grup dersleri, içerikleri, ilerlemesi, ustalık puanları, yaklaşan sınavlar) SQL ile çekip bu
  derleyiciye verir. 7. adımda öğrenci paneli de aynı derleyiciyi kullanacak.
- "İlerlemesi olan içerik silinemez" kuralı eklendi (2. adımdan kalan son kural).
- **Düzeltilen açıklar (mock'ta vardı):**
  - Öğrenci, kayıtlı olmadığı derslerin içeriklerine de ilerleme yazabiliyordu.
  - İçerik toplu yayını "kazanımı yayında olmalı" kuralını atlıyor ve denetim kaydı yazmıyordu. Toplu
    işlemler artık tekil işlemle aynı `CrudService` kurallarından geçer (yayın, silme, denetim, sayaçlar).
- İlerleme süresi veritabanında atomik artırımla birikir (iki sekme birbirinin süresini ezmez).
- Doğrulama: 672/672 eşdeğerlik (`generatedAt` saat alanı karşılaştırılmaz), frontend 487 test; uçtan uca
  ilerleme (kapsam, birikim, tamamlama), silme kuralı, toplu işlem kuralları ve denetim kaydı.

### 7 — Analitik raporları ve paneller
- Uçlar: `analytics/dashboard` (her rolün paneli), `mastery`, `cohort`, `item-analysis`, `recommendations`,
  `overview`, `students/:id`, `cohorts/:id`, `outcomes`, `mastery-matrix`, `difficulty`, `trends`,
  `recommendation-performance`, `velocity`, `performers`, `compare`; `saved-reports` (liste/oluştur/güncelle/sil).
- Tablolar: `recommendations` (öneri geçmişi), `saved_reports`; panellerin okuduğu `notifications`,
  `notification_campaigns` (uçları 8. adımda).
- **Yöntem:** Rapor ve panel hesapları (~5.500 satır) frontend mock'undan ortak kod olarak gelir ve
  backend'de AYNEN çalışır (`analytics/analytics.service.ts`). `mock-auth` ve `mock-router` da ortak
  koda alındı; Angular'dan yalnızca tip olarak alınan `HttpRequest` için taslak modül yazılır
  (`sync-shared` → `PACKAGE_STUBS`). Her rapor kendi izin, veri kapsamı ve küçük grup gizliliği
  (BR-17) kontrolünü yapar; Nest guard'ı ayrıca oturumu zorunlu kılar.
- Veri `AnalyticsDataset`'ten gelir: ilgili tablolar okunur (parola özeti ASLA girmez) ve raporlara
  bellek-içi veritabanı olarak verilir. Bir sayfa açılırken gelen istekler 5 sn'lik pencerede aynı
  kümeyi paylaşır (`ANALYTICS_DATASET_TTL_MS`).
- **Teknik borç (bilinçli):** Yöntem veri boyutuyla doğrusal büyür. Ölçüm (yaklaşık 13 bin satır):
  küme yükleme ~620 ms (soğuk), sonraki istekler 30–50 ms. Yüz binlerce deneme/ilerleme kaydında
  raporlar SQL toplamlarına (materialized view) taşınmalıdır; o zaman rapor başına yalnızca gereken
  özet satırları okunur. Sözleşme (URL'ler ve cevap biçimleri) değişmez.
- Kayıtlı raporlar doğrudan Nest ile yazıldı; başkasının raporu "bulunamadı" döner.
- Eşdeğerlik testi artık giriş ucunu çağırmaz, jetonu geliştirme anahtarıyla üretir (giriş denetim
  kaydı yazıp veriyi değiştiriyordu).
- Doğrulama: 846/846 eşdeğerlik (6 rol × panel ve 16 rapor, filtrelerle), frontend 488 test; uçtan uca
  yetki (öğrenci/eğitmen kısıtları) ve kayıtlı rapor akışı.

### 8 — Yönetim
- Uçlar: `users` (liste/detay/oluştur/güncelle/sil, askıya al/etkinleştir/arşivle/geri al, parola sıfırla,
  kilit aç); `admin/roles`, `admin/terms`, `admin/settings`, `admin/notification-campaigns` (+ önizleme,
  gönder); `admin/overview`, `admin/health`, `admin/search`; `notifications` (akış, okundu); `audit-events`
  (liste, zaman çizelgesi, istemci olayı).
- Yazma uçları backend'de DOĞRUDAN yazıldı (güvenlik açısından en hassas bölüm). Saf kurallar ortak koddan:
  rol doğrulama/kilitli izinler, dönem kuralları, ayar doğrulama, parola politikası, bildirim hedefleme.
  Salt okunur genel bakış, sağlık ve arama 7. adımdaki gibi ortak kodla, veri kümesi üzerinde çalışır.
- **Düzeltilen açıklar (mock'ta vardı):**
  - Geçici parola `Math.random` ile tahmin edilebilir kalıpta üretilip DÜZ METİN saklanıyordu. Artık
    kriptografik rastgele, en az 12 karakter; yalnızca bcrypt özeti saklanır, parola bir kez yanıtta döner.
  - "Son platform yöneticisi" kuralı rol düzenlemede uygulanmıyordu (tek yönetici kendi rolünü kaldırıp
    sistemi kilitleyebilirdi). Ayrıca kişi kendi yönetici rolünü kaldıramaz.
  - Kalıcı silme bağlı kayıtları (ders, içerik, program, deneme) denetlemiyordu; artık reddedip arşivlemeyi önerir.
  - Ayarlarda tip denetimi yoktu (`"true"` metni boolean alana yazılırdı).
  - Kampanyaya eşzamanlı iki "gönder" bildirimi iki kez gönderirdi; artık tek işlem + koşullu güncelleme.
  - `POST /audit-events` her kullanıcıya açıktı: sahte denetim kaydı yazılabiliyordu. Artık yalnızca
    istemcinin gerçekten ürettiği `permission.denied` kabul edilir; aktör/zaman/IP sunucudan, `success=false`.
  - Genel arama sınav ve soru sonuçlarını kapsam dışında da döndürüyordu (eğitmen başka derslerin soru
    metinlerini görebiliyordu); artık kapsama daraltılır.
- `AnalyticsDataset` analitik modülünden dışa aktarılır; yönetim aynı kümeyi (aynı önbelleği) kullanır.
- **Mock'taki tüm uçlar taşındı** — frontend testi (`backend-routes.spec.ts`) bunu doğrular.
- Doğrulama: 984/984 eşdeğerlik (arama kapsam düzeltmesi testte modellendi), frontend 489 test; uçtan uca
  34 kontrol (kullanıcı yaşam döngüsü, parola, yönetici kilidi, roller, ayarlar, dönemler, kampanya
  gönderimi, bildirimler, denetim kaydı).

### 9 — Mock'un kaldırılması ve tam kurulum
- **Frontend:** `mockBackendInterceptor`, `FakeDb` başlatması, IndexedDB deposu ve geçiş dönemi
  yönlendirme listesi uygulamadan kaldırıldı. Üretim paketinde mock kodu yoktur (derleme çıktısında
  doğrulandı). Açılışta yalnızca oturum sunucuda doğrulanır.
- **`core/api/mock` klasörü neden duruyor?** Uygulamada çalışmaz; ama (1) backend'in ortak kod kaynağıdır
  (`sync-shared`: iş kuralları, rapor/panel hesapları, sorgu motoru, doğrulayıcı), (2) demo verisi
  oradan üretilir (seed), (3) eşdeğerlik testi onu referans alır. İleride bu kod nötr bir
  `packages/shared` klasörüne taşınabilir; davranış değişmez.
- **Ağ simülasyonu:** Şartnamedeki yavaş servis / hata / çevrimdışı senaryoları için geliştirici
  paneli (`/dev-tools`) artık gerçek backend önünde çalışan `networkSimulationInterceptor`'ı yönetir
  (varsayılan KAPALI, yalnızca o tarayıcıyı etkiler). Başlıktaki çevrimdışı uyarısı tarayıcının gerçek
  bağlantı durumunu da izler. "Demo veriyi sıfırla" düğmesi kaldırıldı (gerçek veritabanını tarayıcıdan
  silmek tehlikeli); yerine `npm run db:seed` / `docker compose --profile seed run --rm seed`.
- **Docker:** kökte `docker-compose.yml` → `db` (PostgreSQL, dışarıya kapalı), `api` (açılışta
  `prisma migrate deploy`, sağlık kontrolü), `web` (Angular + nginx; `/api`'yi API'ye iletir),
  isteğe bağlı `seed` profili. Temel imajlar Google aynasından (Docker Hub bu ağda erişilemiyor).
- **Üretim sertleştirmesi:** zayıf/varsayılan `JWT_SECRET` ile API açılmaz; `TRUST_PROXY` yalnızca özel
  ağdaki vekile güvenir (sahte `X-Forwarded-For` yok sayılır — doğrulandı); `x-powered-by` kapalı;
  nginx güvenlik başlıkları her yanıtta (nginx'in `add_header` kalıtım tuzağı `security-headers.conf`
  ile aşıldı); veritabanı parolası ve JWT anahtarı zorunlu `.env` değişkenleri.
- **Bilinçli olarak YAPILMADI:**
  - **Dosya depolama:** Frontend'de dosya yükleme ekranı YOK; içerik ve ekler URL olarak girilir.
    Depolama eklemek yeni bir özelliktir (yükleme ucu + S3/MinIO + arayüz); kullanıcı kararı bekliyor.
  - **Yayına alma (deploy):** hangi platforma/hesaba yapılacağı kullanıcı kararıdır. Docker imajları
    herhangi bir Docker çalıştıran sunucuya (VPS, Render, Railway, Fly.io…) olduğu gibi gider.
- **Bilinen sınırlar:** API imajı ~900 MB (seed ve migration araçları için geliştirme bağımlılıkları
  içinde); ayrı ince bir çalışma imajı + ayrı seed imajı ile küçültülebilir. Analitik raporlar için
  7. adımdaki ölçeklenme notu geçerlidir.
- Doğrulama: frontend 484 test, backend 43 test, 984/984 eşdeğerlik; Docker'daki tam sistemde nginx
  üzerinden 4 uçtan uca senaryo (soru inceleme, sınav oluşturma, sınav oturumu + notlandırma, yönetim)
  ve güvenlik başlığı / SPA / sahte IP / kapalı veritabanı kontrolleri.
