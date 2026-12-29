import {
  ApplicationConfig,
  LOCALE_ID,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  inject,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { registerLocaleData } from '@angular/common';
import localeTr from '@angular/common/locales/tr';
import {
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withRouterConfig,
} from '@angular/router';
import { provideLucideIcons } from '@lucide/angular';
import { firstValueFrom } from 'rxjs';

import { authInterceptor } from './core/api/interceptors/auth.interceptor';
import { correlationInterceptor } from './core/api/interceptors/correlation.interceptor';
import { errorMappingInterceptor } from './core/api/interceptors/error-mapping.interceptor';
import { loadingInterceptor } from './core/api/interceptors/loading.interceptor';
import { retryInterceptor } from './core/api/interceptors/retry.interceptor';
import { networkSimulationInterceptor } from './core/api/network-simulation';
import { AuthFacade } from './core/auth/auth.facade';
import { LocalStorageAdapter } from './core/storage/local-storage.adapter';
import { STORAGE_ADAPTER } from './core/storage/storage.token';
import { APP_ICONS } from './shared/icons/app-icons';
import { routes } from './app.routes';

/**
 * Uygulama sağlayıcıları.
 *
 * INTERCEPTOR SIRASI ÖNEMLİDİR (ARCHITECTURE.md §4.1):
 *   auth → correlation → loading → retry → errorMapping → networkSimulation
 *
 * İstek yukarıdan aşağı, yanıt aşağıdan yukarı akar. Bu sıralamayla:
 *   · `errorMapping` ham HTTP hatasını `ApiError`'a çevirir,
 *   · `retry` bu `ApiError`'ın `retryable` bayrağına bakarak karar verir,
 *   · `networkSimulation` zincirin sonunda, ağa çıkmadan önce (yalnızca geliştirici
 *     panelinden açıldıysa) gecikme / hata / çevrimdışı üretir; varsayılan kapalıdır.
 *
 * İstekler gerçek backend'e gider (`/api` → NestJS; geliştirmede `proxy.conf.json`,
 * üretimde nginx). Mock backend kaldırıldı — bkz. docs/BackendRoadmap.md.
 */
// Tarih/sayı biçimlendirmesi Türkçe yapılır; `DatePipe` yerel veri olmadan hata verir.
registerLocaleData(localeTr, 'tr');

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    { provide: LOCALE_ID, useValue: 'tr' },

    provideRouter(
      routes,
      withComponentInputBinding(),
      withInMemoryScrolling({ scrollPositionRestoration: 'top', anchorScrolling: 'enabled' }),
      withRouterConfig({ paramsInheritanceStrategy: 'always' }),
    ),

    provideHttpClient(
      withInterceptors([
        authInterceptor,
        correlationInterceptor,
        loadingInterceptor,
        retryInterceptor,
        errorMappingInterceptor,
        networkSimulationInterceptor,
      ]),
    ),

    provideLucideIcons(...APP_ICONS),

    // Depolama somut sınıfa değil, arayüze bağlanır (DIP). Testte bellek gerçeklemesi verilir.
    { provide: STORAGE_ADAPTER, useClass: LocalStorageAdapter },

    // Açılışta depodaki oturum sunucuda doğrulanır; guard'lar doğru state ile çalışır.
    provideAppInitializer(() => firstValueFrom(inject(AuthFacade).restoreSession())),
  ],
};
