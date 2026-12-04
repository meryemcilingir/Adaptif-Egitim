# Adaptif Eğitim — Backend

NestJS 12 + PostgreSQL 17 + Prisma 7. Uygulamanın tüm API'si (158 uç). Mock API'den nasıl
taşındığı ve mimari kararlar: [`docs/BackendRoadmap.md`](../docs/BackendRoadmap.md).
Tüm sistemi Docker'la çalıştırmak için kök dizindeki README'ye bakın.

## İlk kurulum

```bash
cd backend
cp .env.example .env          # ÖNCE: kurulumdaki `prisma generate` DATABASE_URL ister
npm install                   #       (Windows PowerShell: Copy-Item .env.example .env)
docker compose up -d          # PostgreSQL (localhost:5432)
npm run db:migrate            # tabloları oluşturur
npm run db:seed               # frontend'in demo verisini yükler
npm run start:dev             # http://localhost:3000/api
```

Ardından proje kökünde `npm start`: Angular dev sunucusu `/api` isteklerini
`proxy.conf.json` ile backend'e iletir.

Üretimde API, zayıf `JWT_SECRET` (32 karakterden kısa ya da varsayılan) ile **açılmaz**.
Ters vekil arkasında `TRUST_PROXY` ayarlanır (Docker'da `uniquelocal`).

Demo girişi: herhangi bir demo hesabı, parola `demo1234`.

## Komutlar

| Komut | Ne yapar |
|-------|----------|
| `npm run start:dev` | İzleme modunda sunucu |
| `npm run build` / `npm run start:prod` | Derleme / derlenmiş sunucu |
| `npm test` | Birim testleri (vitest) |
| `npm run db:migrate` | Şema değişikliğinden migration üretir ve uygular |
| `npm run db:seed` | Veritabanını SİLİP demo verisiyle yeniden doldurur |
| `npm run db:studio` | Prisma Studio (veritabanı tarayıcısı) |
| `npm run sync:shared` | Frontend'in saf iş kurallarını `src/shared/`'a aktarır (build/test öncesi otomatik) |
| `npx tsx scripts/parity.ts` | Eşdeğerlik testi: aynı istekler mock'a ve backend'e gider, cevaplar karşılaştırılır (backend açık ve seed taze olmalı) |

## Yapı

```
src/
├── auth/        JWT, AuthGuard (global), @Public / @RequirePermissions / @CurrentCaller, veri kapsamı
├── users/       kullanıcı erişimi
├── system/      sistem ayarları, rol tanımları
├── audit/       denetim kaydı yazıcısı
├── catalog/     program, ders, kazanım (önkoşul grafiği), içerik, referans listeleri
├── common/      hata sözleşmesi ve filtre; crud/ → ortak CRUD + yayın akışı
├── prisma/      veritabanı istemcisi
└── shared/      ÜRETİLİR (git'e girmez): frontend'den aktarılan saf kod — elle düzenlenmez
scripts/
├── sync-shared.mjs  frontend → src/shared aktarımı
└── parity.ts        mock ↔ backend eşdeğerlik testi
prisma/
├── schema.prisma
└── seed.ts      frontend `buildSeed()` → veritabanı
```

## Kurallar

- Her uç varsayılan olarak **korumalıdır**; açık uçlar `@Public()` ile işaretlenir.
- İzin kontrolü controller'da `@RequirePermissions(...)`, kayıt bazlı kontrol `assertWithinScope()` ile yapılır.
- Hatalar `common/errors/api-exception.ts` yardımcılarıyla fırlatılır (`validation`, `forbidden`, `businessRule`...). Mock'taki `mock-errors.ts` ile aynı adlar ve mesajlar.
- Cevap gövdeleri mock handler'larının döndürdüğüyle **birebir** aynı olmalı; frontend değişmeden çalışmalı.
