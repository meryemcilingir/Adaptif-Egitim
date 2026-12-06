import { HttpClient, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { firstValueFrom } from 'rxjs';

import { MemoryStorageAdapter } from '../storage/memory-storage.adapter';
import { STORAGE_ADAPTER } from '../storage/storage.token';
import { NetworkSimulation, networkSimulationInterceptor } from './network-simulation';

function setup() {
  TestBed.configureTestingModule({
    providers: [
      { provide: STORAGE_ADAPTER, useClass: MemoryStorageAdapter },
      provideHttpClient(withInterceptors([networkSimulationInterceptor])),
      provideHttpClientTesting(),
    ],
  });
  return {
    http: TestBed.inject(HttpClient),
    backend: TestBed.inject(HttpTestingController),
    simulation: TestBed.inject(NetworkSimulation),
  };
}

describe('networkSimulationInterceptor', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('varsayılan olarak kapalıdır: istek doğrudan sunucuya gider', async () => {
    const { http, backend, simulation } = setup();
    expect(simulation.isActive()).toBe(false);

    const result = firstValueFrom(http.get('/api/courses'));
    backend.expectOne('/api/courses').flush({ ok: true });
    expect(await result).toEqual({ ok: true });
  });

  it('çevrimdışı simülasyonunda istek ağa çıkmadan ağ hatası (status 0) verir', async () => {
    const { http, backend, simulation } = setup();
    simulation.patch({ offline: true });

    const error = await firstValueFrom(http.get('/api/courses')).catch((caught: { status: number }) => caught);
    expect(error).toMatchObject({ status: 0 });
    backend.expectNone('/api/courses');
    expect(simulation.isOffline()).toBe(true);
  });

  it('hata oranı %100 iken sunucu hatası (500) üretir', async () => {
    const { http, backend, simulation } = setup();
    simulation.patch({ errorRate: 1 });

    const error = await firstValueFrom(http.get('/api/courses')).catch((caught: { status: number }) => caught);
    expect(error).toMatchObject({ status: 500 });
    backend.expectNone('/api/courses');
  });

  it('API dışındaki isteklere dokunmaz', async () => {
    const { http, backend, simulation } = setup();
    simulation.patch({ offline: true });

    const result = firstValueFrom(http.get('/assets/i18n.json'));
    backend.expectOne('/assets/i18n.json').flush({});
    expect(await result).toEqual({});
  });

  it('kapatıldığında ayarlar varsayılana döner', () => {
    const { simulation } = setup();
    simulation.patch({ offline: true, latencyMs: 500, errorRate: 0.5 });
    simulation.reset();
    expect(simulation.settings()).toEqual({ latencyMs: 0, errorRate: 0, offline: false });
  });
});
