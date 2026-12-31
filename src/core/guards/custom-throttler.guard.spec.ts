/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked, MockInstance } from 'vitest';
import { type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { CustomThrottlerGuard } from './custom-throttler.guard';
import {
  ThrottlerStorage,
  type ThrottlerRequest,
  type ThrottlerLimitDetail,
  getOptionsToken,
} from '@nestjs/throttler';
import {
  ACCESS_TOKEN_VERIFIER,
  type AccessTokenVerifier,
} from '@/core/auth/interfaces/access-token-verifier.interface';

interface MockRequest {
  ip: string;
  user?: {
    sub: string;
  };
}

describe('CustomThrottlerGuard', () => {
  let guard: CustomThrottlerGuard;
  let moduleRef: TestingModule;
  let accessTokenVerifier: Mocked<AccessTokenVerifier>;

  beforeEach(async () => {
    accessTokenVerifier = { verify: vi.fn().mockResolvedValue(null) };
    moduleRef = await Test.createTestingModule({
      providers: [
        CustomThrottlerGuard,
        {
          provide: getOptionsToken(),
          useValue: {
            throttlers: [],
          },
        },
        {
          provide: ThrottlerStorage,
          useValue: {
            increment: vi.fn(),
          },
        },
        {
          provide: Reflector,
          useValue: {
            getAllAndOverride: vi.fn(),
          },
        },
        {
          provide: ACCESS_TOKEN_VERIFIER,
          useValue: accessTokenVerifier,
        },
      ],
    }).compile();

    guard = moduleRef.get<CustomThrottlerGuard>(CustomThrottlerGuard);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  describe('throwThrottlingException', () => {
    it('should set headers and throw ThrottlerException', async () => {
      const mockResponse = {
        header: vi.fn(),
      };

      const mockContext = {
        switchToHttp: vi.fn().mockReturnValue({
          getRequest: vi.fn().mockReturnValue({}),
          getResponse: vi.fn().mockReturnValue(mockResponse),
        }),
      } as unknown as ExecutionContext;

      const detail: ThrottlerLimitDetail = {
        timeToExpire: 5, // Already in seconds in v6
        limit: 10,
        ttl: 60,
        key: 'test-key',
        totalHits: 1,
        tracker: '127.0.0.1',
        isBlocked: true,
        timeToBlockExpire: 8,
      };

      await expect(
        guard['throwThrottlingException'](mockContext, detail),
      ).rejects.toThrow();

      // The block (8 s), not the window (5 s), is what the client waits out
      expect(mockResponse.header).toHaveBeenCalledWith(
        'X-RateLimit-Remaining',
        '0',
      );
      expect(mockResponse.header).toHaveBeenCalledWith(
        'X-RateLimit-Reset',
        '8',
      );
      expect(mockResponse.header).toHaveBeenCalledWith('Retry-After', '8');
    });

    it('should not set headers if response is not an HTTP response', async () => {
      const mockContext = {
        switchToHttp: vi.fn().mockReturnValue({
          getRequest: vi.fn().mockReturnValue({}),
          getResponse: vi.fn().mockReturnValue(undefined),
        }),
      } as unknown as ExecutionContext;

      const detail: ThrottlerLimitDetail = {
        timeToExpire: 5,
        limit: 10,
        ttl: 60,
        key: 'test-key',
        totalHits: 1,
        tracker: '127.0.0.1',
        isBlocked: false,
        timeToBlockExpire: 0,
      };

      await expect(
        guard['throwThrottlingException'](mockContext, detail),
      ).rejects.toThrow();
    });
  });

  describe('handleRequest', () => {
    let mockContext: ExecutionContext;
    let mockRequest: MockRequest;
    let superHandleRequestSpy: MockInstance;

    beforeEach(() => {
      mockRequest = {
        ip: '127.0.0.1',
      };

      mockContext = {
        switchToHttp: vi.fn().mockReturnValue({
          getRequest: vi.fn().mockReturnValue(mockRequest),
          getResponse: vi.fn(),
        }),
        getType: vi.fn().mockReturnValue('http'),
      } as unknown as ExecutionContext;

      superHandleRequestSpy = vi
        .spyOn(
          Object.getPrototypeOf(Object.getPrototypeOf(guard)),
          'handleRequest',
        )
        .mockResolvedValue(true);
    });

    afterEach(() => {
      if (superHandleRequestSpy) {
        superHandleRequestSpy.mockRestore();
      }
    });

    it('should skip authenticated throttler if user is not authenticated', async () => {
      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'authenticated', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: function (
          _req: Record<string, unknown>,
          _context: ExecutionContext,
        ): Promise<string> | string {
          throw new Error('Function not implemented.');
        },
        generateKey: function (
          _context: ExecutionContext,
          _trackerString: string,
          _throttlerName: string,
        ): string {
          throw new Error('Function not implemented.');
        },
      };

      const result = await guard['handleRequest'](requestProps);

      expect(result).toBe(true);
      expect(superHandleRequestSpy).not.toHaveBeenCalled();
    });

    it('should track by user sub for authenticated throttler when user is authenticated', async () => {
      mockRequest.user = { sub: 'user-123' };

      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'authenticated', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: function (
          _req: Record<string, unknown>,
          _context: ExecutionContext,
        ): Promise<string> | string {
          throw new Error('Function not implemented.');
        },
        generateKey: function (
          _context: ExecutionContext,
          _trackerString: string,
          _throttlerName: string,
        ): string {
          throw new Error('Function not implemented.');
        },
      };

      const result = await guard['handleRequest'](requestProps);

      expect(result).toBe(true);
      expect(requestProps.getTracker).toBeDefined();
      const tracker = await requestProps.getTracker(mockRequest, mockContext);
      expect(tracker).toBe('user:user-123');
      expect(superHandleRequestSpy).toHaveBeenCalledWith(requestProps);
    });

    it('should skip global throttler if user is authenticated', async () => {
      mockRequest.user = { sub: 'user-123' };

      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'global', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: function (
          _req: Record<string, unknown>,
          _context: ExecutionContext,
        ): Promise<string> | string {
          throw new Error('Function not implemented.');
        },
        generateKey: function (
          _context: ExecutionContext,
          _trackerString: string,
          _throttlerName: string,
        ): string {
          throw new Error('Function not implemented.');
        },
      };

      const result = await guard['handleRequest'](requestProps);

      expect(result).toBe(true);
      expect(superHandleRequestSpy).not.toHaveBeenCalled();
    });

    it('should identify the caller through the AccessTokenVerifier if user is not yet populated', async () => {
      accessTokenVerifier.verify.mockResolvedValue({
        sub: 'user-789',
        email: 'user@example.com',
        roles: [],
        permissions: [],
      });

      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'authenticated', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: function (
          _req: Record<string, unknown>,
          _context: ExecutionContext,
        ): Promise<string> | string {
          throw new Error('Function not implemented.');
        },
        generateKey: function (
          _context: ExecutionContext,
          _trackerString: string,
          _throttlerName: string,
        ): string {
          throw new Error('Function not implemented.');
        },
      };

      const result = await guard['handleRequest'](requestProps);

      expect(result).toBe(true);
      expect(requestProps.getTracker).toBeDefined();
      const tracker = await requestProps.getTracker(mockRequest, mockContext);
      expect(tracker).toBe('user:user-789');
      expect(accessTokenVerifier.verify).toHaveBeenCalledWith(mockRequest);
      expect(mockRequest.user).toEqual(
        expect.objectContaining({ sub: 'user-789' }),
      );
      expect(superHandleRequestSpy).toHaveBeenCalledWith(requestProps);
    });

    it('should track by IP for other throttlers', async () => {
      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'global', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: function (
          _req: Record<string, unknown>,
          _context: ExecutionContext,
        ): Promise<string> | string {
          throw new Error('Function not implemented.');
        },
        generateKey: function (
          _context: ExecutionContext,
          _trackerString: string,
          _throttlerName: string,
        ): string {
          throw new Error('Function not implemented.');
        },
      };

      const result = await guard['handleRequest'](requestProps);

      expect(result).toBe(true);
      expect(requestProps.getTracker).toBeDefined();
      const tracker = await requestProps.getTracker(mockRequest, mockContext);
      expect(tracker).toBe('127.0.0.1');
      expect(superHandleRequestSpy).toHaveBeenCalledWith(requestProps);
    });

    it('should stay anonymous when the verifier rejects the token (invalid, revoked or missing)', async () => {
      accessTokenVerifier.verify.mockResolvedValue(null);

      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'authenticated', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: vi.fn(),
        generateKey: vi.fn(),
      };

      const result = await guard['handleRequest'](requestProps);
      expect(result).toBe(true);
      expect(mockRequest.user).toBeUndefined();
      expect(superHandleRequestSpy).not.toHaveBeenCalled();
    });

    it('should not verify the token again when req.user is already set', async () => {
      mockRequest.user = { sub: 'user-123' };

      const requestProps: ThrottlerRequest = {
        context: mockContext,
        limit: 10,
        ttl: 60,
        throttler: { name: 'authenticated', limit: 10, ttl: 60 },
        blockDuration: 0,
        getTracker: vi.fn(),
        generateKey: vi.fn(),
      };

      await guard['handleRequest'](requestProps);
      expect(accessTokenVerifier.verify).not.toHaveBeenCalled();
    });
  });
});
