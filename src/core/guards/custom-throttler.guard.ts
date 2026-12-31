import { Injectable, Inject, ExecutionContext } from '@nestjs/common';
import {
  ThrottlerGuard,
  ThrottlerRequest,
  ThrottlerStorage,
  ThrottlerLimitDetail,
  ThrottlerException,
  getOptionsToken,
} from '@nestjs/throttler';
import type { ThrottlerModuleOptions } from '@nestjs/throttler';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
} from '@/core/auth/interfaces/access-token-verifier.interface';
import type { UserSession } from '@/core/auth/interfaces/user-session.interface';

interface RequestWithUser extends Request {
  ip: string;
  user?: UserSession;
}

interface ResponseWithHeader {
  header?: (name: string, value: string) => void;
}

@Injectable()
export class CustomThrottlerGuard extends ThrottlerGuard {
  constructor(
    @Inject(getOptionsToken()) options: ThrottlerModuleOptions,
    storageService: ThrottlerStorage,
    reflector: Reflector,
    @Inject(ACCESS_TOKEN_VERIFIER)
    private readonly accessTokenVerifier: AccessTokenVerifier,
  ) {
    super(options, storageService, reflector);
  }

  protected async throwThrottlingException(
    context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const { res } = this.getRequestResponse(context) as unknown as {
      res: ResponseWithHeader;
    };

    if (res && typeof res.header === 'function') {
      // Only called when blocked: the block, not the window, is what the
      // client must wait out, or a retry at Retry-After is refused again
      const secondsRemaining = throttlerLimitDetail.timeToBlockExpire;
      res.header('X-RateLimit-Remaining', '0');
      res.header('X-RateLimit-Reset', secondsRemaining.toString());
      res.header('Retry-After', secondsRemaining.toString());
    }

    await Promise.resolve();
    throw new ThrottlerException('Too Many Requests');
  }

  protected async handleRequest(
    requestProps: ThrottlerRequest,
  ): Promise<boolean> {
    const { context, throttler } = requestProps;
    const { req } = this.getRequestResponse(context) as unknown as {
      req: RequestWithUser;
    };

    let user = req.user;

    // Identify the caller (cookie or Bearer, blacklist checked) because the
    // auth guards have not populated req.user yet
    if (!user) {
      const session = await this.accessTokenVerifier.verify(req);
      if (session) {
        req.user = session;
        user = session;
      }
    }

    // Skip global limit for authenticated users (they are regulated by 'authenticated' instead)
    if (throttler.name === 'global' && user) {
      return true;
    }

    // Skip authenticated limit for unauthenticated users
    if (throttler.name === 'authenticated') {
      if (!user) {
        return true;
      }
      // Track by user ID when authenticated
      const userSub = user.sub;
      requestProps.getTracker = () => `user:${userSub}`;
    } else {
      // For global and other throttlers, track by IP
      const reqIp = req.ip;
      requestProps.getTracker = () => reqIp;
    }

    return super.handleRequest(requestProps);
  }
}
