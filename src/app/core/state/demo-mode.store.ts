import { Injectable, inject, signal } from '@angular/core';

import { ApiClient } from '../api/api-client';
import { API } from '../api/api-endpoints';
import { STORAGE_ADAPTER, STORAGE_KEYS } from '../storage/storage.token';

/**
 * Sunucunun demo modu (`DEMO_MODE=true`).
 *
 * Bilgi herkese açık `auth/server-time` ucundan bir kez okunur; demo modunda bazı
 * yönetim işlemleri sunucuda 403 `DEMO_DISABLED` ile reddedilir. Kabuk bunu küçük,
 * kapatılabilir bir notla duyurur; kapatma tercihi saklanır.
 */
@Injectable({ providedIn: 'root' })
export class DemoModeStore {
  private readonly api = inject(ApiClient);
  private readonly storage = inject(STORAGE_ADAPTER);

  private readonly enabledState = signal(false);
  private readonly dismissedState = signal(
    this.storage.get<boolean>(STORAGE_KEYS.demoNoteDismissed) === true,
  );
  private loaded = false;

  readonly enabled = this.enabledState.asReadonly();
  readonly dismissed = this.dismissedState.asReadonly();

  load(): void {
    if (this.loaded) return;
    this.loaded = true;
    this.api
      .get<{ serverTime: string; demoMode?: boolean }>(API.auth.serverTime, undefined, {
        skipLoading: true,
      })
      .subscribe({
        next: (response) => this.enabledState.set(response.demoMode === true),
        // Bilgi alınamazsa not gösterilmez; işlemler zaten sunucuda korunur.
        error: () => undefined,
      });
  }

  dismiss(): void {
    this.dismissedState.set(true);
    this.storage.set(STORAGE_KEYS.demoNoteDismissed, true);
  }
}
