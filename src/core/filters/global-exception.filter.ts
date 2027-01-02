import {
  ExceptionFilter,
  Catch,
  ArgumentsHost,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { InjectPinoLogger, PinoLogger } from 'nestjs-pino';
import { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { context, type Exception } from '@opentelemetry/api';
import { getRPCMetadata } from '@opentelemetry/core';
import {
  DomainError,
  NotFoundError,
  BusinessRuleError,
  ConflictError,
  UnauthorizedError,
  ForbiddenError,
  ServiceUnavailableError,
} from '@/core/errors/domain.error';

import { ErrorCode } from '@/core/errors/error-codes';
import { RequestContext } from '@/core/infrastructure/context/request-context';
import { isDatabaseUnavailable } from '@/core/infrastructure/persistence/prisma/database-unavailable';
import { redactUrlQuery } from '@/core/utils/redact-query.helper';

const DATABASE_UNAVAILABLE_RETRY_AFTER_SECONDS = '5';

interface RequestWithMeta extends Request {
  customMeta?: Record<string, unknown>;
}

@Catch()
export class GlobalExceptionFilter implements ExceptionFilter {
  constructor(
    @InjectPinoLogger(GlobalExceptionFilter.name)
    private readonly logger: PinoLogger,
  ) {}

  catch(exception: unknown, host: ArgumentsHost) {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<RequestWithMeta>();

    let status = HttpStatus.INTERNAL_SERVER_ERROR;
    let code: string = ErrorCode.INTERNAL_ERROR;
    let message = 'An unexpected error occurred';
    let logMessage = message;
    let details: unknown = null;

    if (exception instanceof HttpException) {
      status = exception.getStatus();
      const res = exception.getResponse();

      if (typeof res === 'object' && res !== null) {
        const responseObj = res as Record<string, unknown>;
        code =
          (responseObj.error as string) ||
          (responseObj.message as string) ||
          'HTTP_EXCEPTION';
        message = (responseObj.message as string) || exception.message;
        logMessage = message;
        details = responseObj.details || null;
      } else {
        message = res;
        logMessage = message;
        code = exception.name.replace('Exception', '').toUpperCase();
      }
    } else if (exception instanceof DomainError) {
      status = this.mapDomainErrorToStatus(exception);
      code = exception.code;
      message = exception.message;
      logMessage = message;
      if (
        exception instanceof ServiceUnavailableError &&
        exception.retryAfterSeconds !== undefined
      ) {
        response.header('Retry-After', String(exception.retryAfterSeconds));
      }
    } else if (
      exception instanceof Prisma.PrismaClientKnownRequestError &&
      exception.code === 'P2002'
    ) {
      // A unique constraint lost a race against a concurrent request: the
      // use case check passed, but another row won the insert
      status = HttpStatus.CONFLICT;
      code = ErrorCode.CONFLICT;
      message = this.uniqueViolationMessage(exception);
      logMessage = exception.message;
    } else if (isDatabaseUnavailable(exception)) {
      // Pool wait, statement timeout or unreachable database: transient
      status = HttpStatus.SERVICE_UNAVAILABLE;
      code = ErrorCode.SERVICE_UNAVAILABLE;
      message = 'Service temporarily unavailable, please retry';
      logMessage = (exception as Error).message;
      // A hint for clients and load balancers to back off, as the throttler
      // gives on 429, instead of retrying at once against a saturated database
      response.header('Retry-After', DATABASE_UNAVAILABLE_RETRY_AFTER_SECONDS);
    } else if (exception instanceof Error) {
      logMessage = exception.message;
    }

    // Log error for internal tracking (exclude common user errors from levels like 'error' if desired)
    // The query values can carry an e-mail (search), so the log hides them,
    // also where the message repeats the URL (the router 404)
    const logUrl = redactUrlQuery(request.originalUrl);
    logMessage = logMessage.replaceAll(request.originalUrl, logUrl);
    // errorCode lets log searches and alerts match a code (e.g. APP-004).
    // Only a string: the Terminus 503 puts its health report object in
    // `error`, and one object would turn the field into flattened in
    // Elasticsearch, where later string codes are then dropped
    const errorCode = typeof code === 'string' ? { errorCode: code } : {};
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { err: exception, ...errorCode },
        `${request.method} ${logUrl} ${status} - ${logMessage}`,
      );
      this.recordOnServerSpan(exception, code);
    } else {
      this.logger.warn(
        errorCode,
        `${request.method} ${logUrl} ${status} - ${logMessage}`,
      );
    }

    const customMeta = request.customMeta ?? {};
    const filters = request.query ?? {};

    response.status(status).json({
      meta: {
        timestamp: new Date().toISOString(),
        path: request.originalUrl,
        statusCode: status,
        correlationId: RequestContext.correlationId,
        filters,
        ...customMeta,
      },
      error: {
        statusCode: status,
        code,
        message,
        details,
      },
    });
  }

  // The Nest handler span records the exception, but the SERVER span (the
  // trace root, the one trace lists and 5xx alerts look at) only got the
  // status. Without OpenTelemetry there is no RPC metadata and nothing to do
  private recordOnServerSpan(exception: unknown, code: string): void {
    const serverSpan = getRPCMetadata(context.active())?.span;
    serverSpan?.recordException(exception as Exception);
    serverSpan?.setAttribute('app.error.code', code);
  }

  // Names only the violated fields (never the table or constraint). The PG
  // driver adapter reports them under driverAdapterError (as the fields, or
  // since Prisma 7.10 only as the index name); the classic engine uses
  // meta.target
  private uniqueViolationMessage(
    error: Prisma.PrismaClientKnownRequestError,
  ): string {
    const meta = error.meta as
      | {
          target?: unknown;
          driverAdapterError?: {
            cause?: {
              table?: unknown;
              constraint?: { fields?: unknown; index?: unknown };
            };
          };
        }
      | undefined;
    const cause = meta?.driverAdapterError?.cause;
    const fields =
      cause?.constraint?.fields ??
      this.fieldFromIndexName(cause?.table, cause?.constraint?.index) ??
      meta?.target;
    // Only a single field is named (same wording as the use case checks,
    // e.g. "Email is already in use"); composite keys get the generic text
    if (
      Array.isArray(fields) &&
      fields.length === 1 &&
      typeof fields[0] === 'string'
    ) {
      const field = fields[0];
      return `${field.charAt(0).toUpperCase()}${field.slice(1)} is already in use`;
    }
    return 'Resource already exists';
  }

  // Recovers the field from Prisma's default unique index name,
  // "<table>_<field>_key". Composite keys ("<table>_<a>_<b>_key") and custom
  // names are not recognized and fall back to the generic message
  private fieldFromIndexName(
    table: unknown,
    index: unknown,
  ): string[] | undefined {
    if (typeof table !== 'string' || typeof index !== 'string') {
      return undefined;
    }
    const prefix = `${table}_`;
    const suffix = '_key';
    if (!index.startsWith(prefix) || !index.endsWith(suffix)) return undefined;
    const field = index.slice(prefix.length, -suffix.length);
    return /^[A-Za-z][A-Za-z0-9]*$/.test(field) ? [field] : undefined;
  }

  private mapDomainErrorToStatus(error: DomainError): number {
    if (error instanceof NotFoundError) return HttpStatus.NOT_FOUND;
    if (error instanceof BusinessRuleError) return HttpStatus.BAD_REQUEST;
    if (error instanceof ConflictError) return HttpStatus.CONFLICT;
    if (error instanceof UnauthorizedError) return HttpStatus.UNAUTHORIZED;
    if (error instanceof ForbiddenError) return HttpStatus.FORBIDDEN;
    if (error instanceof ServiceUnavailableError) {
      return HttpStatus.SERVICE_UNAVAILABLE;
    }
    return HttpStatus.BAD_REQUEST;
  }
}
