import { CallHandler, ExecutionContext, Injectable, NestInterceptor } from '@nestjs/common';
import { Observable, map } from 'rxjs';

import { localizeTree } from '../../shared/core/api/server-text.js';

/**
 * Yanıt sınırı: derleyicilerin `tx()` ile kurduğu metinleri düz metne çevirir ve
 * kodlarını nesnelerin `text` haritasına yazar (bkz. `src/app/core/api/server-text.ts`).
 * Arayüz metni bu koddan etkin dilde gösterir; Türkçe metin yedek olarak kalır.
 */
@Injectable()
export class ServerTextInterceptor implements NestInterceptor {
  intercept(_context: ExecutionContext, next: CallHandler): Observable<unknown> {
    return next.handle().pipe(map((body: unknown) => localizeTree(body)));
  }
}
