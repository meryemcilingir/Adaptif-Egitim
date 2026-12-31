import { ApiErrorCode, FieldError } from '../api-error';
import { TextRef, textRefOf, tx } from '../server-text';

/**
 * Handler'ların hata üretmek için fırlattığı tip.
 * Interceptor bunu `HttpErrorResponse`'a çevirir; error-mapping.interceptor de
 * oradan `ApiError`'a. Böylece mock, gerçek bir sunucu gibi davranmış olur.
 */
export class MockHttpError extends Error {
  /** Mesaj `tx()` ile kurulduysa kodu: istemci mesajı bu koddan çevirir. */
  readonly messageRef: TextRef | undefined;

  constructor(
    readonly status: number,
    readonly code: ApiErrorCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
    readonly fieldErrors: readonly FieldError[] = [],
  ) {
    super(String(message));
    this.messageRef = textRefOf(message);
    this.name = 'MockHttpError';
  }

  /**
   * Hata gövdesi. `message` Türkçe yedektir; `messageKey` + `messageParams`
   * (varsa) arayüzün etkin dilde gösterdiği metnin kodudur. Alan hataları da öyle.
   */
  toBody(): Record<string, unknown> {
    return {
      code: this.code,
      message: this.message,
      ...keyOf(this.messageRef),
      details: this.details,
      fieldErrors: this.fieldErrors.map((error) => ({
        ...error,
        message: String(error.message),
        ...keyOf(textRefOf(error.message)),
      })),
    };
  }
}

function keyOf(ref: TextRef | undefined): {
  messageKey?: string;
  messageParams?: TextRef['params'];
} {
  if (!ref) return {};
  return ref.params
    ? { messageKey: ref.code, messageParams: ref.params }
    : { messageKey: ref.code };
}

export const unauthorized = (
  message = tx('server.errors.sessionMissing', 'Oturum bulunamadı veya süresi dolmuş.'),
): MockHttpError => new MockHttpError(401, 'UNAUTHORIZED', message);

export const forbidden = (
  message = tx('server.errors.forbidden', 'Bu işlem için yetkiniz bulunmuyor.'),
  details: Record<string, unknown> = {},
): MockHttpError => new MockHttpError(403, 'FORBIDDEN', message, details);

/** `entity` bir `tx()` metniyse ("Kullanıcı") mesaj da çevrilebilir olur. */
export const notFound = (entity = tx('server.entities.record', 'Kayıt')): MockHttpError =>
  new MockHttpError(
    404,
    'NOT_FOUND',
    tx('server.errors.notFound', `${String(entity)} bulunamadı.`, { entity }),
  );

export const validation = (
  message: string,
  fieldErrors: readonly FieldError[] = [],
): MockHttpError => new MockHttpError(400, 'VALIDATION', message, {}, fieldErrors);

export const conflict = (message: string, details: Record<string, unknown> = {}): MockHttpError =>
  new MockHttpError(409, 'VERSION_CONFLICT', message, details);

export const businessRule = (
  message: string,
  details: Record<string, unknown> = {},
): MockHttpError => new MockHttpError(422, 'BUSINESS_RULE', message, details);

export const rateLimited = (): MockHttpError =>
  new MockHttpError(
    429,
    'RATE_LIMITED',
    tx('server.errors.rateLimited', 'Çok fazla istek gönderildi. Lütfen bekleyin.'),
  );

export const serverError = (): MockHttpError =>
  new MockHttpError(
    500,
    'UNKNOWN',
    tx('server.errors.unavailable', 'Sunucu geçici olarak yanıt veremiyor.'),
  );
