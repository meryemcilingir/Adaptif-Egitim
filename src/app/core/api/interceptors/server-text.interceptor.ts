import { HttpInterceptorFn, HttpResponse } from '@angular/common/http';
import { map } from 'rxjs';

import { installServerText } from '../../i18n/server-text-i18n';

/**
 * Sunucu metinlerini (`text` haritaları) etkin dile bağlar — bkz. `core/api/server-text.ts`.
 * Yalnızca JSON gövdeli başarılı yanıtlara dokunur; hata gövdeleri error-mapping'de çevrilir.
 */
export const serverTextInterceptor: HttpInterceptorFn = (request, next) =>
  next(request).pipe(
    map((event) => {
      if (event instanceof HttpResponse && event.body && typeof event.body === 'object') {
        installServerText(event.body);
      }
      return event;
    }),
  );
