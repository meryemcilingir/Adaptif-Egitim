import { Injectable } from '@angular/core';
import { Translation, TranslocoLoader } from '@jsverse/transloco';
import { Observable, from } from 'rxjs';

/**
 * Çeviri dosyalarını `public/i18n/` altından yükler.
 *
 * · Kök çeviriler: `i18n/<dil>.json` (kabuk, menü, ortak bileşenler, hatalar).
 * · Kapsamlı çeviriler: `i18n/<kapsam>/<dil>.json` — ilgili özellik açılınca yüklenir.
 *
 * `HttpClient` BİLEREK kullanılmaz: istek, API için kurulmuş interceptor zincirine
 * (yükleme çubuğu, yeniden deneme, geliştirici panelindeki ağ simülasyonu) girmesin.
 * Simülasyon "çevrimdışı" iken bile arayüz metinleri yüklenebilmelidir.
 */
@Injectable({ providedIn: 'root' })
export class AppTranslocoLoader implements TranslocoLoader {
  getTranslation(path: string): Observable<Translation> {
    return from(
      fetch(`i18n/${path}.json`).then((response) => {
        if (!response.ok) throw new Error(`i18n: could not load ${path}.json (${response.status})`);
        return response.json() as Promise<Translation>;
      }),
    );
  }
}
