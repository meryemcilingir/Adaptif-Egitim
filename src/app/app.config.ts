import {
  ApplicationConfig,
  LOCALE_ID,
  provideAppInitializer,
  provideBrowserGlobalErrorListeners,
  inject,
  isDevMode,
} from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import {
  TitleStrategy,
  provideRouter,
  withComponentInputBinding,
  withInMemoryScrolling,
  withRouterConfig,
} from '@angular/router';
import { provideLucideIcons } from '@lucide/angular';
import { provideTransloco, provideTranslocoTranspiler } from '@jsverse/transloco';
import { firstValueFrom } from 'rxjs';

import { authInterceptor } from './core/api/interceptors/auth.interceptor';
import { correlationInterceptor } from './core/api/interceptors/correlation.interceptor';
import { errorMappingInterceptor } from './core/api/interceptors/error-mapping.interceptor';
import { loadingInterceptor } from './core/api/interceptors/loading.interceptor';
import { retryInterceptor } from './core/api/interceptors/retry.interceptor';
import { networkSimulationInterceptor } from './core/api/network-simulation';
import { AuthFacade } from './core/auth/auth.facade';
import { activeLocale } from './core/i18n/active-lang';
import { AVAILABLE_LANGS, FALLBACK_LANG } from './core/i18n/i18n.config';
import { I18n } from './core/i18n/i18n.service';
import { I18nTitleStrategy } from './core/i18n/i18n-title.strategy';
import { AppTranslocoLoader } from './core/i18n/transloco-loader';
import { LocalStorageAdapter } from './core/storage/local-storage.adapter';
import { STORAGE_ADAPTER } from './core/storage/storage.token';
import { APP_ICONS } from './shared/icons/app-icons';
// Yan etki: `tr-TR` yerel verisini kaydeder (bkz. locale-format.ts).
import './shared/utils/locale-format';
import { routes } from './app.routes';
import { PluralTranspiler } from './core/i18n/plural-transpiler';
import { serverTextInterceptor } from './core/api/interceptors/server-text.interceptor';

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
export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    /*
     * Çok dillilik (Transloco). Çeviriler `public/i18n/` altında, dil başına JSON;
     * özellik kapsamları kendi klasörlerinde, ilgili ekran açılınca yüklenir.
     * Etkin dil `I18n` servisindedir — doğrudan `TranslocoService.setActiveLang`
     * çağrılmaz (saklama, `<html lang>` ve signal güncellemesi atlanırdı).
     */
    provideTransloco({
      config: {
        availableLangs: [...AVAILABLE_LANGS],
        defaultLang: FALLBACK_LANG,
        fallbackLang: FALLBACK_LANG,
        reRenderOnLangChange: true,
        prodMode: !isDevMode(),
        missingHandler: { logMissingKey: isDevMode(), useFallbackTranslation: false },
      },
      loader: AppTranslocoLoader,
    }),
    // İngilizce çoğul biçimleri (`{count, plural, one {…} other {…}}`) — bkz. plural-transpiler.ts
    provideTranslocoTranspiler(PluralTranspiler),

    /*
     * `LOCALE_ID` açılıştaki dilden alınır. Çalışma zamanında DEĞİŞMEZ; dil
     * değişimine uyması gereken her biçimlendirme `appDate` / `appNumber` /
     * `appPercent` pipe'larını ya da `I18n.locale()`'ı kullanır.
     */
    {
      provide: LOCALE_ID,
      useFactory: () => {
        inject(I18n);
        return activeLocale();
      },
    },
    { provide: TitleStrategy, useClass: I18nTitleStrategy },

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
        serverTextInterceptor,
        networkSimulationInterceptor,
      ]),
    ),

    provideLucideIcons(...APP_ICONS),

    // Depolama somut sınıfa değil, arayüze bağlanır (DIP). Testte bellek gerçeklemesi verilir.
    { provide: STORAGE_ADAPTER, useClass: LocalStorageAdapter },

    // Açılışta depodaki oturum sunucuda doğrulanır; guard'lar doğru state ile çalışır.
    provideAppInitializer(() => firstValueFrom(inject(AuthFacade).restoreSession())),

    // İlk dilin kök çevirisi yüklenmeden ekran çizilmez (anahtar adları görünmesin).
    provideAppInitializer(() => inject(I18n).init()),
  ],
};
