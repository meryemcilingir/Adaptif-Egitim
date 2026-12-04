import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { ApiErrorBody, ApiErrorCode, ApiException } from './api-exception.js';

const STATUS_CODES: Readonly<Record<number, ApiErrorCode>> = {
  400: 'VALIDATION',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'VERSION_CONFLICT',
  422: 'BUSINESS_RULE',
  429: 'RATE_LIMITED',
};

/**
 * Bütün hataları frontend sözleşmesine çevirir.
 *
 * Beklenmeyen hatanın ayrıntısı (stack, SQL) istemciye ASLA gönderilmez;
 * yalnızca loglanır. İstemci genel bir mesaj ve 500 alır.
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger('ApiExceptionFilter');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<Response>();
    const { status, body } = this.toBody(exception);
    response.status(status).json(body);
  }

  private toBody(exception: unknown): { status: number; body: ApiErrorBody } {
    if (exception instanceof ApiException) {
      return { status: exception.getStatus(), body: exception.toBody() };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      return {
        status,
        body: {
          code: STATUS_CODES[status] ?? 'UNKNOWN',
          message: status === HttpStatus.NOT_FOUND ? 'Uç nokta bulunamadı.' : exception.message,
          details: {},
          fieldErrors: [],
        },
      };
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: {
        code: 'UNKNOWN',
        message: 'Sunucu geçici olarak yanıt veremiyor.',
        details: {},
        fieldErrors: [],
      },
    };
  }
}
