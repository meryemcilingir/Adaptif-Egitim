import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module.js';

/** Geliştirme varsayılanları — üretimde bunlarla açılmak güvenlik açığıdır. */
const UNSAFE_SECRETS = new Set(['dev-only-change-me', 'change-me', 'secret']);

/**
 * Üretimde zayıf JWT anahtarıyla AÇILMAZ: anahtarı bilen herkes istediği
 * kullanıcı ve rolle oturum jetonu üretebilirdi (yönetici dahil).
 */
function assertProductionConfig(logger: Logger): void {
  if (process.env.NODE_ENV !== 'production') return;
  const secret = process.env.JWT_SECRET ?? '';
  if (secret.length < 32 || UNSAFE_SECRETS.has(secret)) {
    logger.error('JWT_SECRET üretim için uygun değil: en az 32 karakterlik rastgele bir değer verin.');
    process.exit(1);
  }
}

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  assertProductionConfig(logger);

  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Frontend tüm uçları `/api` altında çağırır (api-endpoints.ts → API_PREFIX).
  app.setGlobalPrefix('api');
  /*
   * Ters vekil arkasında gerçek istemci IP'si denetim kaydına girsin.
   * Geliştirmede Angular proxy aynı makinededir (`loopback`); Docker'da nginx
   * özel ağdadır (`TRUST_PROXY=uniquelocal`). Herkese güvenmek (`true`) YAPILMAZ:
   * istemci `X-Forwarded-For` ile sahte IP yazdırabilirdi.
   */
  app.set('trust proxy', process.env.TRUST_PROXY ?? 'loopback');
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? 'http://localhost:4200',
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Active-Role', 'X-User-Id', 'X-Correlation-Id'],
    // Farklı kökenden çağrıldığında (Render) tarayıcı her istekten önce OPTIONS sorar;
    // cevabı 2 saat önbelleğe alsın ki her istek iki tur sürmesin (Chrome üst sınırı 2 saat).
    maxAge: 7200,
  });
  // Sunucu teknolojisini ilan etmeye gerek yok.
  app.disable('x-powered-by');
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  logger.log(`API http://localhost:${port}/api adresinde çalışıyor`);
}

await bootstrap();
