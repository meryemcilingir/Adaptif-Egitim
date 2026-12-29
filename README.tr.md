# 🎓 Adaptif Eğitim Platformu

**Türkçe** · [English](README.md)

**Canlı demo:** https://adaptif-web.onrender.com (ücretsiz sunucu uyuyorsa ilk açılış 30–60 sn sürebilir) · Arayüz Türkçe ve İngilizce kullanılabilir (üst çubuktaki TR/EN düğmesi).

Kurumsal eğitim kurumları için geliştirilen, **Outcome-Based Education (OBE)** ve **Adaptive Learning** yaklaşımını temel alan kapsamlı bir Öğrenme Yönetim Sistemi (LMS).

Platform; program yönetimi, ders yönetimi, içerik yönetimi, ölçme-değerlendirme süreçleri, adaptif öğrenme, gelişmiş analitikler ve rol tabanlı yetkilendirme (RBAC) gibi modern eğitim platformlarında bulunan temel modülleri tek bir sistem altında sunmaktadır.

---

# 🚀 Özellikler

## 👥 Rol Tabanlı Yetkilendirme (RBAC)

Platform 6 farklı kullanıcı rolünü desteklemektedir.

- Platform Yöneticisi
- Program Yöneticisi
- Eğitmen
- Ölçme Uzmanı
- Öğrenci
- Gözlemci

Her rol yalnızca kendi sorumluluğuna ait ekranlara erişebilir.

---

# 📚 Program Yönetimi

- Program oluşturma
- Ders yönetimi
- Learning Outcome (Kazanım) yönetimi
- Outcome Map
- Prerequisite ilişkileri
- Publish Workflow

---

# 📄 İçerik Yönetimi

Desteklenen içerik tipleri:

- Video
- PDF
- Sunum
- Quiz
- Ödev
- Dış bağlantı

Özellikler:

- İçerik CRUD
- Ders bazlı içerik yönetimi
- İçerik filtreleme
- Arama
- Sayfalama (Pagination)

---

# ❓ Soru Bankası

Merkezi soru yönetim sistemi.

Desteklenen özellikler:

- Question CRUD
- Question Versioning
- Question Preview
- Filtreleme
- Arama
- Pagination
- Bulk Operations
- Version History

---

# ✅ Question Review Workflow

Platformda sorular doğrudan sınavlarda kullanılmaz.

Her soru aşağıdaki kalite kontrol sürecinden geçer.

```text
Instructor

↓

Draft

↓

Under Review

↓

Revision Requested

↓

Under Review

↓

Approved

↓

Published

↓

Archived
```

### Eğitmen

- Soru oluşturur
- Soruyu günceller
- İncelemeye gönderir
- Revizyonları uygular

### Ölçme Uzmanı

- Soruyu inceler
- Revizyon ister
- Yorum bırakır
- Onaylar
- Kalite analizi yapar

---

# 📝 Exam Blueprint

Sınavlar rastgele oluşturulmaz.

Önce bir Blueprint hazırlanır.

Blueprint;

- Learning Outcome dağılımını
- Zorluk seviyelerini
- Soru sayılarını
- Outcome Coverage oranını

belirler.

Blueprint tamamlandıktan sonra sistem uygun soruları otomatik seçer.

---

# 🧪 Sınav Sistemi

- Exam Builder
- Blueprint Validation
- Auto Question Selection
- Preview
- Publish Workflow
- Timer
- Autosave
- Offline Support
- Reconnect
- Question Navigation
- Flag Question
- Attempt Management

---

# 📊 Analitik

Platform farklı kullanıcılar için farklı analiz ekranları sunmaktadır.

## Program Yöneticisi

- Overview
- Trends
- Cohort Analytics
- Learning Velocity
- Success Dashboard
- Recommendation Analytics

## Ölçme Uzmanı

- Outcome Analytics
- Mastery Heatmap
- Question Difficulty Analysis
- Item Analysis
- Assessment Quality Reports

## Eğitmen

- Student Progress
- Course Analytics
- Exam Results

## Öğrenci

- Weekly Progress
- Learning Streak
- Personal Analytics
- Learning Path

---

# 🤖 Adaptif Öğrenme

Öğrenci panelinde;

- Continue Learning
- Today's Goal
- Learning Streak
- Recommended For You
- Weekly Progress

kartları bulunmaktadır.

Sistem öğrencinin ilerlemesine göre içerik önerilerinde bulunur.

---

# 🔐 Güvenlik

- Role Based Access Control
- Route Guards
- Permission Based Navigation
- Yetkisiz URL erişim engelleme
- Yetkisiz butonların gizlenmesi

---

# 🎨 Arayüz

- Responsive Design
- Modern Dashboard
- Kendi bileşen kütüphanesi (`shared/components`: tablo, form alanları, diyalog, grafik kartı…) — UI kütüphanesi kullanılmaz
- Lucide ikonları, ApexCharts grafikleri
- Açık / koyu tema
- Türkçe ve İngilizce arayüz (Transloco, çalışma anında dil değişimi)

---

# 🏗️ Proje Mimarisi

Proje **Feature-Based Architecture** kullanılarak geliştirilmiştir.

```
src/app/
├── core/          API istemcisi ve interceptor'lar, oturum/izin, i18n, global store'lar
├── shared/        alandan bağımsız bileşenler, pipe'lar, doğrulayıcılar, yardımcılar
├── layout/        kabuk: kenar menü + üst çubuk
└── features/
    ├── adaptive-learning/   program, ders, kazanım, içerik, soru bankası, ölçme planı,
    │                        sınav ve oturum, değerlendirme, analitik, öğrenme yolu
    ├── administration/      kullanıcılar, roller, dönemler, bildirimler, ayarlar, denetim kaydı
    ├── auth/                giriş ekranı
    └── system/              403, 404, geliştirici paneli
public/i18n/       çeviri dosyaları (en.json, tr.json; özellik kapsamları alt klasörlerde)
backend/           NestJS + Prisma API
```

---

# 🛠️ Kullanılan Teknolojiler

- **Frontend:** Angular 21 (standalone, zoneless, Signals), TypeScript, RxJS, SCSS
- **Çok dillilik:** Transloco — `en` ve `tr`, özellik başına yüklenen JSON dosyaları
- **Backend:** NestJS 12, PostgreSQL 17, Prisma 7 (`backend/`)
- **Kimlik doğrulama:** JWT + bcrypt, rol/izin/veri kapsamı sunucuda denetlenir
- **Çalıştırma:** Docker Compose (PostgreSQL + API + nginx)
- **CI:** GitHub Actions — frontend ve backend derleme + testleri, çeviri anahtarı denetimi
- Feature Based Architecture

---

# ▶️ Çalıştırma

## Tek komutla (Docker)

```bash
cp .env.example .env                              # POSTGRES_PASSWORD ve JWT_SECRET'ı doldurun
docker compose up -d --build                      # http://localhost:8080
docker compose --profile seed run --rm seed       # demo verisini yükler (var olan veriyi siler)
```

`JWT_SECRET` için: `node -e "console.log(require('crypto').randomBytes(48).toString('base64url'))"`.
Zayıf ya da boş anahtarla API açılmaz.

## Geliştirme ortamı

```bash
cd backend && cp .env.example .env && npm install   # .env önce: kurulum DATABASE_URL ister
docker compose up -d                  # yalnızca PostgreSQL (backend/docker-compose.yml)
npm run db:migrate && npm run db:seed
npm run start:dev                     # API: http://localhost:3000/api

cd .. && npm install && npm start     # Uygulama: http://localhost:4200 (/api → proxy → backend)
```

Demo hesaplarının hepsinin parolası `demo1234` (ör. `student@adaptif.dev`, `instructor@adaptif.dev`,
`specialist@adaptif.dev`, `manager@adaptif.dev`, `observer@adaptif.dev`, `admin@adaptif.dev`).

## Demo modu

Canlı demo altı hesabı ve tek bir herkese açık parolayı paylaşır; bu yüzden API demo modunda
çalışabilir: `DEMO_MODE=true` (varsayılan kapalı; `render.yaml` bunu `adaptif-api` için açar).
Demo modunda:

- altı demo hesabında başarısız giriş sayılmaz, kimse bu hesapları kilitleyemez;
- demo hesaplarını silme, askıya alma, arşivleme ve parola sıfırlama kapalıdır;
- altı sistem rolünü değiştirme ve arşivleme kapalıdır;
- sistem ayarlarını kaydetme ve bildirim gönderme kapalıdır.

Kapalı işlemler HTTP 403 ve `DEMO_DISABLED` hata koduyla döner ("Demoda kapalı" olarak
gösterilir). Program, ders, soru, sınav ve kullanıcı oluşturma/düzenleme dahil diğer her şey
olağan şekilde çalışır. API demo modunu bildirdiğinde uygulama küçük, kapatılabilir bir not gösterir.

## Render'a yayına alma

Veritabanı [Neon](https://neon.tech)'dadır (ücretsiz, süre sınırı yok); API ve uygulama Render'dadır.
Kök dizindeki [`render.yaml`](render.yaml) iki parçayı tanımlar: API (`adaptif-api`, Docker) ve
uygulama (`adaptif-web`, statik site). Uygulama API'ye **doğrudan** bağlanır (derlemede
`--define API_ORIGIN`; API tarafında izin `CORS_ORIGIN`); `/api/*` vekili yalnızca yedek olarak durur.

1. Neon'da bir proje açın (bölge: Frankfurt) ve **doğrudan** bağlantı adresini kopyalayın
   (Connect → "Connection pooling" kapalı; `postgresql://...?sslmode=require`).
2. Render panosu → **New → Blueprint** → bu depoyu ve dalı seçin. `DATABASE_URL` sorulduğunda
   Neon adresini yapıştırın → **Apply**. `JWT_SECRET` Render tarafından rastgele üretilir;
   migration'lar API her açıldığında otomatik uygulanır.
3. API'nin adresi `https://adaptif-api.onrender.com` değilse (ad alınmışsa) `render.yaml`'daki
   `API_ORIGIN`'i (buildCommand), rewrite hedefini ve `CORS_ORIGIN`'i gerçek adreslerle güncelleyip push edin.
4. Demo verisini **bir kez** yükleyin (var olan veriyi siler):

   ```bash
   cd backend
   DATABASE_URL="<Neon bağlantı adresi>" npx prisma db seed
   ```

   (PowerShell: `$env:DATABASE_URL="<Neon bağlantı adresi>"; npx prisma db seed`)

Ücretsiz planda API boşta uyur (ilk istek ~1 dk sürer); Neon veritabanı da boşta uyur ama saniyeler içinde uyanır.

Backend ayrıntıları: [`backend/README.md`](backend/README.md) · Taşıma süreci ve mimari kararlar:
[`docs/BackendRoadmap.md`](docs/BackendRoadmap.md).

---

# 👨‍💻 Geliştirme İlkeleri

- Clean Code
- Single Responsibility Principle
- Reusable Components
- Lazy Loading
- Responsive First
- Modular Architecture
- Pagination
- Search
- Filtering
- Input Validation
- Character Limits

---

# 📌 Temel İş Akışı

```text
Program Manager
        │
        ▼
Program & Course Management
        │
        ▼
Instructor
        │
        ▼
Question Draft
        │
        ▼
Measurement Expert Review
        │
        ▼
Approved Question Bank
        │
        ▼
Exam Blueprint
        │
        ▼
Auto Question Selection
        │
        ▼
Published Exam
        │
        ▼
Student
        │
        ▼
Automatic / Manual Grading
        │
        ▼
Analytics
```



# 📄 Lisans

Bu proje eğitim ve geliştirme amacıyla hazırlanmıştır.
