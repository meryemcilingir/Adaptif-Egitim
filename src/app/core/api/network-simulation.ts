import { HttpErrorResponse, type HttpEvent, type HttpInterceptorFn } from '@angular/common/http';
import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';
import { type Observable, defer, delay, throwError, timer, switchMap } from 'rxjs';

import { STORAGE_ADAPTER, STORAGE_KEYS } from '../storage/storage.token';
import { API_PREFIX } from './api-endpoints';

/**
 * Ağ simülasyonu — demo ve test için.
 *
 * Şartname "yavaş servis, servis hatası, çevrimdışı, yeniden deneme"
 * senaryolarının canlı gösterilebilmesini ister. Mock backend kaldırıldığında bu
 * yetenek kaybolmasın diye simülasyon GERÇEK backend'in önünde, ayrı bir
 * interceptor olarak çalışır: istek ağa çıkmadan önce gecikme, rastgele 500 ya
 * da ağ hatası (çevrimdışı) üretebilir.
 *
 * Varsayılan olarak TAMAMEN KAPALIDIR (gecikme 0, hata 0). Ayarlar yalnızca bu
 * tarayıcıda saklanır ve yalnızca bu tarayıcıyı etkiler; sunucuya dokunmaz.
 * Geliştirici panelinden (`/dev-tools`, `admin:manage`) yönetilir.
 */
export interface NetworkSimulationSettings {
  readonly latencyMs: number;
  /** 0–1: isteklerin bu oranı 500 ile başarısız olur (retry davranışı). */
  readonly errorRate: number;
  /** Açıkken tüm istekler ağ hatası verir — çevrimdışı / outbox senaryosu. */
  readonly offline: boolean;
}

export const DEFAULT_SIMULATION: NetworkSimulationSettings = {
  latencyMs: 0,
  errorRate: 0,
  offline: false,
};

@Injectable({ providedIn: 'root' })
export class NetworkSimulation {
  private readonly storage = inject(STORAGE_ADAPTER);
  private readonly state = signal<NetworkSimulationSettings>({
    ...DEFAULT_SIMULATION,
    ...(this.storage.get<Partial<NetworkSimulationSettings>>(STORAGE_KEYS.networkSimulation) ?? {}),
  });
  /** Tarayıcının GERÇEK bağlantı durumu. */
  private readonly browserOnline = signal(
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );

  readonly settings = this.state.asReadonly();
  /** Başlıktaki uyarı: gerçek bağlantı koptuysa ya da çevrimdışı simüle ediliyorsa. */
  readonly isOffline = computed(() => this.state().offline || !this.browserOnline());
  readonly isActive = computed(() => {
    const settings = this.state();
    return settings.offline || settings.errorRate > 0 || settings.latencyMs > 0;
  });

  constructor() {
    if (typeof window === 'undefined') return;
    const update = () => this.browserOnline.set(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    inject(DestroyRef).onDestroy(() => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    });
  }

  patch(patch: Partial<NetworkSimulationSettings>): void {
    const next = { ...this.state(), ...patch };
    this.state.set(next);
    this.storage.set(STORAGE_KEYS.networkSimulation, next);
  }

  reset(): void {
    this.state.set(DEFAULT_SIMULATION);
    this.storage.remove(STORAGE_KEYS.networkSimulation);
  }
}

/**
 * Zincirin SON halkası: simülasyon kapalıysa isteği olduğu gibi geçirir.
 * Hatalar gerçek sunucu cevaplarıyla aynı biçimdedir; error-mapping ve retry
 * interceptor'ları onları gerçeğinden ayırt etmez.
 */
export const networkSimulationInterceptor: HttpInterceptorFn = (request, next) => {
  const simulation = inject(NetworkSimulation);
  const { latencyMs, errorRate, offline } = simulation.settings();

  if (!request.url.startsWith(API_PREFIX) || !simulation.isActive()) return next(request);

  const fail = (
    status: number,
    code: string,
    message: string,
    messageKey: string,
  ): Observable<HttpEvent<unknown>> =>
    timer(latencyMs).pipe(
      switchMap(() =>
        throwError(
          () =>
            new HttpErrorResponse({
              status,
              statusText: code,
              url: request.url,
              error: { code, message, messageKey },
            }),
        ),
      ),
    );

  if (offline)
    return fail(0, 'NETWORK', 'No network connection (simulated).', 'simulation.offline');
  if (Math.random() < errorRate) {
    return fail(
      500,
      'UNKNOWN',
      'The server is temporarily unavailable (simulated).',
      'simulation.serverError',
    );
  }

  return defer(() => next(request)).pipe(delay(latencyMs));
};
