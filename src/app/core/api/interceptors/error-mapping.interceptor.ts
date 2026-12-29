import { HttpErrorResponse, HttpInterceptorFn } from '@angular/common/http';
import { catchError, throwError } from 'rxjs';

import { localizeErrorMessage, localizeFieldErrors } from '../../i18n/api-error-i18n';
import { ApiError, ApiErrorCode, FieldError, httpStatusToErrorCode } from '../api-error';

/**
 * Zincirdeki tek hata çevirici. Bu noktadan yukarısı `HttpErrorResponse` görmez.
 * (ARCHITECTURE.md §6)
 *
 * Mesaj BURADA etkin dile çevrilir (`api-error-i18n.ts`): ekranlar `error.message`'ı
 * olduğu gibi gösterir, hiçbiri çeviri kuralını tekrar yazmaz.
 */
export const errorMappingInterceptor: HttpInterceptorFn = (request, next) =>
  next(request).pipe(
    catchError((error: unknown) => {
      if (error instanceof ApiError) return throwError(() => error);
      return throwError(() => toApiError(error, request.headers.get('X-Correlation-Id')));
    }),
  );

interface ServerErrorBody {
  readonly code?: string;
  readonly message?: string;
  readonly messageKey?: string;
  readonly messageParams?: Record<string, unknown>;
  readonly fieldErrors?: readonly FieldError[];
  readonly details?: Record<string, unknown>;
}

function toApiError(error: unknown, correlationId: string | null): ApiError {
  if (!(error instanceof HttpErrorResponse)) {
    return new ApiError({
      code: 'UNKNOWN',
      message: localizeErrorMessage({ code: 'UNKNOWN' }),
      serverMessage: error instanceof Error ? error.message : undefined,
      httpStatus: 0,
      correlationId: correlationId ?? undefined,
    });
  }

  const body = (error.error ?? {}) as ServerErrorBody;
  const code = isKnownCode(body.code) ? body.code : httpStatusToErrorCode(error.status);

  return new ApiError({
    code,
    message: localizeErrorMessage({
      code,
      messageKey: body.messageKey,
      messageParams: body.messageParams,
      serverMessage: body.message,
    }),
    messageKey: body.messageKey,
    messageParams: body.messageParams,
    serverMessage: body.message,
    httpStatus: error.status,
    correlationId: correlationId ?? undefined,
    fieldErrors: body.fieldErrors ? localizeFieldErrors(body.fieldErrors) : undefined,
    details: body.details,
  });
}

const KNOWN_CODES: ReadonlySet<string> = new Set<ApiErrorCode>([
  'NETWORK',
  'TIMEOUT',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'NOT_FOUND',
  'VALIDATION',
  'VERSION_CONFLICT',
  'RATE_LIMITED',
  'BUSINESS_RULE',
  'DEMO_DISABLED',
  'UNKNOWN',
]);

function isKnownCode(code: string | undefined): code is ApiErrorCode {
  return code !== undefined && KNOWN_CODES.has(code);
}
