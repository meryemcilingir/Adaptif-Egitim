import { HttpException } from '@nestjs/common';

/**
 * Frontend'in TEK hata sözleşmesi (`src/app/core/api/api-error.ts`).
 *
 * Gövde her zaman `{ code, message, details, fieldErrors }` biçimindedir;
 * frontend'in error-mapping interceptor'ı bunu doğrudan `ApiError`'a çevirir.
 * Yardımcılar mock'taki `mock-errors.ts` ile aynı ad, durum kodu ve varsayılan
 * mesajları taşır — taşınan handler'lar aynı çağrıları yapabilsin diye.
 */

export type ApiErrorCode =
  | 'UNAUTHORIZED'
  | 'FORBIDDEN'
  | 'NOT_FOUND'
  | 'VALIDATION'
  | 'VERSION_CONFLICT'
  | 'RATE_LIMITED'
  | 'BUSINESS_RULE'
  | 'UNKNOWN';

export interface FieldError {
  readonly field: string;
  readonly message: string;
}

export interface ApiErrorBody {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly fieldErrors: readonly FieldError[];
}

export class ApiException extends HttpException {
  constructor(
    status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
    readonly fieldErrors: readonly FieldError[] = [],
  ) {
    super(message, status);
  }

  toBody(): ApiErrorBody {
    return {
      code: this.code,
      message: this.message,
      details: this.details,
      fieldErrors: this.fieldErrors,
    };
  }
}

export const unauthorized = (message = 'Oturum bulunamadı veya süresi dolmuş.'): ApiException =>
  new ApiException(401, 'UNAUTHORIZED', message);

export const forbidden = (
  message = 'Bu işlem için yetkiniz bulunmuyor.',
  details: Record<string, unknown> = {},
): ApiException => new ApiException(403, 'FORBIDDEN', message, details);

export const notFound = (entity = 'Kayıt'): ApiException =>
  new ApiException(404, 'NOT_FOUND', `${entity} bulunamadı.`);

export const validation = (message: string, fieldErrors: readonly FieldError[] = []): ApiException =>
  new ApiException(400, 'VALIDATION', message, {}, fieldErrors);

export const conflict = (message: string, details: Record<string, unknown> = {}): ApiException =>
  new ApiException(409, 'VERSION_CONFLICT', message, details);

export const businessRule = (message: string, details: Record<string, unknown> = {}): ApiException =>
  new ApiException(422, 'BUSINESS_RULE', message, details);
