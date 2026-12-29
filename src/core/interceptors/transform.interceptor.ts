import {
  Injectable,
  NestInterceptor,
  ExecutionContext,
  CallHandler,
  HttpStatus,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { Observable } from 'rxjs';
import { map } from 'rxjs/operators';
import { RESPONSE_META_KEY } from '../decorators/response-meta.decorator';
import {
  formatSuccessResponse,
  TransformResponse,
} from './transform-response.helper';

interface RequestWithMeta extends Request {
  customMeta?: Record<string, unknown>;
}

/* istanbul ignore next */
@Injectable()
export class TransformInterceptor<T> implements NestInterceptor<
  T,
  TransformResponse<T> | undefined
> {
  constructor(private readonly reflector: Reflector) {}

  intercept(
    context: ExecutionContext,
    next: CallHandler,
  ): Observable<TransformResponse<T> | undefined> {
    if (context.getType() !== 'http') {
      return next.handle() as Observable<TransformResponse<T>>;
    }

    const http = context.switchToHttp();
    const request = http.getRequest<RequestWithMeta & { isCached?: boolean }>();
    const response =
      typeof http.getResponse === 'function'
        ? http.getResponse<Response>()
        : undefined;
    const customMeta = this.reflector.getAllAndOverride<
      Record<string, unknown>
    >(RESPONSE_META_KEY, [context.getHandler(), context.getClass()]);

    request.customMeta = customMeta;

    return next.handle().pipe(
      map((result: T | { data: T; meta: Record<string, unknown> }) => {
        // Read after the handler: @HttpCode and res.status() are applied by then
        const statusCode: number = response?.statusCode ?? HttpStatus.OK;
        // 204 has no body: never wrap it in the envelope
        if (statusCode === Number(HttpStatus.NO_CONTENT)) {
          return undefined;
        }

        let data = result as T;
        let dynamicMeta = {};

        // The controller returned an object with data and meta (e.g. pagination)
        if (
          result &&
          typeof result === 'object' &&
          'data' in result &&
          'meta' in result
        ) {
          data = (result as { data: T }).data;
          dynamicMeta = (result as { meta: Record<string, unknown> }).meta;
        }

        const metaWithCache = {
          ...customMeta,
          ...dynamicMeta,
          cached: !!request.isCached,
        };
        request.customMeta = metaWithCache;
        return formatSuccessResponse(
          data,
          request.url,
          request.query,
          metaWithCache,
          statusCode,
        );
      }),
    );
  }
}
