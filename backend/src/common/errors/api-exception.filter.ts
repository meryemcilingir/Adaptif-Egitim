import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { Response } from 'express';

import { tx } from '../../shared/core/api/server-text.js';
import { serverError } from '../../shared/core/api/mock/mock-errors.js';
import { ApiErrorCode, HttpError, notFound } from './api-exception.js';

const STATUS_CODES: Readonly<Record<number, ApiErrorCode>> = {
  400: 'VALIDATION',
  401: 'UNAUTHORIZED',
  403: 'FORBIDDEN',
  404: 'NOT_FOUND',
  409: 'VERSION_CONFLICT',
  422: 'BUSINESS_RULE',
  429: 'RATE_LIMITED',
};

interface ErrorBody {
  readonly code: ApiErrorCode;
  readonly message: string;
  readonly details: Readonly<Record<string, unknown>>;
  readonly fieldErrors: readonly unknown[];
}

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
    if (status === HttpStatus.NO_CONTENT) {
      response.status(status).end();
      return;
    }
    response.status(status).json(body);
  }

  private toBody(exception: unknown): { status: number; body: ErrorBody } {
    if (exception instanceof HttpError) {
      return { status: exception.status, body: exception.toBody() as unknown as ErrorBody };
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      if (status === HttpStatus.NOT_FOUND) {
        return {
          status,
          body: notFound(
            tx('server.entities.endpoint', 'Uç nokta'),
          ).toBody() as unknown as ErrorBody,
        };
      }
      return {
        status,
        body: {
          code: STATUS_CODES[status] ?? 'UNKNOWN',
          message: exception.message,
          details: {},
          fieldErrors: [],
        },
      };
    }

    this.logger.error(exception instanceof Error ? exception.stack : String(exception));

    return {
      status: HttpStatus.INTERNAL_SERVER_ERROR,
      body: serverError().toBody() as unknown as ErrorBody,
    };
  }
}
