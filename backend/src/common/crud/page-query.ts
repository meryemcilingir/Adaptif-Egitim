import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

import type { PageRequest, SortDirection } from '../../shared/core/api/page-request.js';

/**
 * Sorgu parametrelerinden `PageRequest` — mock'taki `parsePageRequest` ile
 * birebir aynı kurallar (frontend `toHttpParams` ile simetrik):
 * `page`, `size`, `search`, `sort=alan,yön`, `filter.<ad>=a,b`.
 */
export function parsePageRequest(query: URLSearchParams): PageRequest {
  const filters: Record<string, string | readonly string[]> = {};

  for (const [key, value] of query.entries()) {
    if (!key.startsWith('filter.')) continue;
    const name = key.slice('filter.'.length);
    filters[name] = value.includes(',') ? value.split(',') : value;
  }

  const [field, direction] = query.get('sort')?.split(',') ?? [];

  return {
    page: positiveInt(query.get('page'), 1),
    size: Math.min(positiveInt(query.get('size'), 20), MAX_PAGE_SIZE),
    search: query.get('search') ?? '',
    sort: field ? { field, direction: direction === 'desc' ? 'desc' : ('asc' satisfies SortDirection) } : null,
    filters,
  };
}

/**
 * Tek istekte dönebilecek en fazla kayıt. Mock sınır koymuyordu; gerçek
 * sunucuda `size=1000000` ile tüm tabloyu çekmek engellenir. Frontend en fazla 100 ister.
 */
export const MAX_PAGE_SIZE = 500;

function positiveInt(raw: string | null, fallback: number): number {
  const value = Number(raw ?? fallback);
  return Number.isInteger(value) && value > 0 ? value : fallback;
}

/** Ham sorgu dizesi (`?a=1&a=2` gibi tekrarları korur). */
export function rawQuery(request: Request): URLSearchParams {
  const index = request.originalUrl.indexOf('?');
  return new URLSearchParams(index >= 0 ? request.originalUrl.slice(index + 1) : '');
}

/** Controller parametresi: `@Page() page: PageRequest`. */
export const Page = createParamDecorator(
  (_: unknown, context: ExecutionContext): PageRequest =>
    parsePageRequest(rawQuery(context.switchToHttp().getRequest<Request>())),
);
