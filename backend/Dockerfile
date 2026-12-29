# Adaptif Eğitim — backend imajı.
#
# Derleme bağlamı DEPO KÖKÜDÜR (docker-compose.yml): backend, frontend'in saf iş
# kurallarını (`src/app/...`) derleme sırasında `sync-shared` ile içeri aktarır ve
# seed, frontend'in demo verisini (`buildSeed`) kullanır.
#
# Temel imaj Google aynasından çekilir (Docker Hub bazı ağlarda erişilemiyor).
ARG NODE_IMAGE=mirror.gcr.io/library/node:24-alpine

FROM ${NODE_IMAGE} AS build
WORKDIR /app

# Frontend kaynağı: ortak kod ve seed için (yalnızca src/app gerekir).
COPY src/app ./src/app
# Kök çeviri tabloları: `SEED_LANG=en` seed'i, kuralların ürettiği metni (öneri gerekçeleri) bunlardan yazar.
COPY public/i18n/en.json public/i18n/tr.json ./public/i18n/

WORKDIR /app/backend
COPY backend/package.json backend/package-lock.json ./
COPY backend/prisma ./prisma
COPY backend/prisma.config.ts ./
COPY backend/scripts ./scripts
# postinstall: prisma generate + sync-shared.
# `prisma generate` veritabanına bağlanmaz ama yapılandırma DATABASE_URL'i zorunlu
# tutar; yalnızca BU AŞAMAYA yer tutucu verilir (çalışma imajına geçmez).
ENV DATABASE_URL=postgresql://build:build@localhost:5432/build
RUN npm ci --no-audit --no-fund

COPY backend/tsconfig.json backend/tsconfig.build.json backend/nest-cli.json ./
COPY backend/src ./src
RUN npm run build

# ── Çalışma imajı ────────────────────────────────────────────────────────────
FROM ${NODE_IMAGE}
ENV NODE_ENV=production
WORKDIR /app

# Seed frontend demo verisini kullandığı için src/app ve tsx (devDependency) da imajdadır.
# Bu, imajı büyütür ama tek imajla migration, seed ve sunucu çalıştırılabilir.
COPY --from=build --chown=node:node /app/src/app ./src/app
COPY --from=build --chown=node:node /app/public/i18n ./public/i18n
COPY --from=build --chown=node:node /app/backend ./backend

WORKDIR /app/backend
USER node
EXPOSE 3000

# Önce bekleyen migration'lar uygulanır, sonra sunucu açılır.
CMD ["sh", "-c", "npx prisma migrate deploy && node dist/src/main.js"]
