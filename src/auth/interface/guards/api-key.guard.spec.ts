import type { Mock } from 'vitest';
import { type ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { type ConfigService } from '@nestjs/config';
import { type Reflector } from '@nestjs/core';
import { ApiKeyGuard } from './api-key.guard';

describe('ApiKeyGuard', () => {
  let guard: ApiKeyGuard;
  let reflector: { getAllAndOverride: Mock };
  let configService: { get: Mock };

  const createMockContext = (headers: Record<string, unknown>) =>
    ({
      getHandler: () => vi.fn(),
      getClass: () => vi.fn(),
      switchToHttp: () => ({
        getRequest: () => ({ headers }),
      }),
    }) as unknown as ExecutionContext;

  beforeEach(() => {
    reflector = {
      getAllAndOverride: vi.fn(),
    };
    configService = {
      get: vi.fn(),
    };
    guard = new ApiKeyGuard(
      reflector as unknown as Reflector,
      configService as unknown as ConfigService,
    );
  });

  it('should allow access when x-api-key matches configured env var', () => {
    reflector.getAllAndOverride.mockReturnValue('CLEANUP_API_KEY');
    configService.get.mockReturnValue('valid-cleanup-api-key-1234');
    const context = createMockContext({
      'x-api-key': 'valid-cleanup-api-key-1234',
    });

    expect(guard.canActivate(context)).toBe(true);
    expect(configService.get).toHaveBeenCalledWith('CLEANUP_API_KEY');
  });

  it('should skip routes without @ApiKey()', () => {
    reflector.getAllAndOverride.mockReturnValue(undefined);

    expect(guard.canActivate(createMockContext({}))).toBe(true);
    expect(configService.get).not.toHaveBeenCalled();
  });

  it('should throw UnauthorizedException when the env var name is empty', () => {
    reflector.getAllAndOverride.mockReturnValue('');
    const context = createMockContext({ 'x-api-key': 'any-key' });

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when env var is not configured', () => {
    reflector.getAllAndOverride.mockReturnValue('CLEANUP_API_KEY');
    configService.get.mockReturnValue(undefined);
    const context = createMockContext({
      'x-api-key': 'valid-cleanup-api-key-1234',
    });

    expect(() => guard.canActivate(context)).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when x-api-key header is missing or not a string', () => {
    reflector.getAllAndOverride.mockReturnValue('CLEANUP_API_KEY');
    configService.get.mockReturnValue('valid-cleanup-api-key-1234');

    expect(() => guard.canActivate(createMockContext({}))).toThrow(
      UnauthorizedException,
    );
    expect(() =>
      guard.canActivate(createMockContext({ 'x-api-key': ['key1', 'key2'] })),
    ).toThrow(UnauthorizedException);
  });

  it('should throw UnauthorizedException when x-api-key length or value does not match', () => {
    reflector.getAllAndOverride.mockReturnValue('CLEANUP_API_KEY');
    configService.get.mockReturnValue('valid-cleanup-api-key-1234');

    expect(() =>
      guard.canActivate(createMockContext({ 'x-api-key': 'short' })),
    ).toThrow(UnauthorizedException);

    expect(() =>
      guard.canActivate(
        createMockContext({ 'x-api-key': 'wrong-cleanup-api-key-1234' }),
      ),
    ).toThrow(UnauthorizedException);
  });
});
