# Adaptif Eğitim — Backend

NestJS 12 + PostgreSQL 17 + Prisma 7. Frontend'in mock API'sini adım adım gerçek
sunucuya taşır. İlerleme ve sıra: [`docs/BackendRoadmap.md`](../docs/BackendRoadmap.md).

## İlk kurulum

```bash
cd backend
npm install
cp .env.example .env          # Windows PowerShell: Copy-Item .env.example .env
docker compose up -d          # PostgreSQL (localhost:5432)
npm run db:migrate            # tabloları oluşturur
npm run db:seed               # frontend'in demo verisini yükler
npm run start:dev             # http://localhost:3000/api
```

Ardından proje kökünde `npm start`: Angular dev sunucusu `/api` isteklerini
`proxy.conf.json` ile backend'e iletir. Taşınmış uçlar
(`src/app/core/api/backend-routes.ts`) backend'e, kalanlar hâlâ mock'a gider.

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

## Yapı

```
src/
├── auth/        JWT, AuthGuard (global), @Public / @RequirePermissions / @CurrentCaller, veri kapsamı
├── users/       kullanıcı erişimi
├── system/      sistem ayarları, rol tanımları
├── audit/       denetim kaydı yazıcısı
├── common/      hata sözleşmesi ({ code, message, details, fieldErrors }) ve filtre
└── prisma/      veritabanı istemcisi
prisma/
├── schema.prisma
└── seed.ts      frontend `buildSeed()` → veritabanı
```

## Kurallar

- Her uç varsayılan olarak **korumalıdır**; açık uçlar `@Public()` ile işaretlenir.
- İzin kontrolü controller'da `@RequirePermissions(...)`, kayıt bazlı kontrol `assertWithinScope()` ile yapılır.
- Hatalar `common/errors/api-exception.ts` yardımcılarıyla fırlatılır (`validation`, `forbidden`, `businessRule`...). Mock'taki `mock-errors.ts` ile aynı adlar ve mesajlar.
- Cevap gövdeleri mock handler'larının döndürdüğüyle **birebir** aynı olmalı; frontend değişmeden çalışmalı.
