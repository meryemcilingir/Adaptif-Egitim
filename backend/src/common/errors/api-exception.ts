/**
 * Frontend'in TEK hata sözleşmesi: `{ code, message, details, fieldErrors }`.
 *
 * Sınıf ve yardımcılar mock'un kendisinden gelir (`src/shared/core/api/mock/mock-errors.ts`,
 * `npm run sync:shared`). Taşınan her uç mock'takiyle AYNI durum kodunu ve
 * mesajı üretir — iki ayrı kopya tutulmaz. `ApiExceptionFilter` bu sınıfı
 * HTTP cevabına çevirir.
 */
export {
  MockHttpError as HttpError,
  businessRule,
  conflict,
  forbidden,
  notFound,
  unauthorized,
  validation,
} from '../../shared/core/api/mock/mock-errors.js';

export type { ApiErrorCode, FieldError } from '../../shared/core/api/api-error.js';
