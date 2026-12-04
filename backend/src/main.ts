import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';

import { AppModule } from './app.module.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // Frontend tüm uçları `/api` altında çağırır (api-endpoints.ts → API_PREFIX).
  app.setGlobalPrefix('api');
  // Ters vekil (Angular dev proxy, nginx) arkasında gerçek istemci IP'si denetim kaydına girsin.
  app.set('trust proxy', 'loopback');
  app.enableCors({
    origin: process.env.CORS_ORIGIN?.split(',') ?? 'http://localhost:4200',
    allowedHeaders: ['Authorization', 'Content-Type', 'X-Active-Role', 'X-User-Id', 'X-Correlation-Id'],
  });
  app.enableShutdownHooks();

  const port = Number(process.env.PORT ?? 3000);
  await app.listen(port);
  Logger.log(`API http://localhost:${port}/api adresinde çalışıyor`, 'Bootstrap');
}

await bootstrap();
