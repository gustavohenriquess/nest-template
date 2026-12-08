/* eslint-disable @typescript-eslint/unbound-method */
import 'reflect-metadata';
import { GUARDS_METADATA } from '@nestjs/common/constants';
import { Test, TestingModule } from '@nestjs/testing';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { API_KEY_ENV_KEY } from '@/core/auth/decorators/api-key.decorator';
import { IS_PUBLIC_KEY } from '@/core/auth/decorators/public.decorator';
import { ApiKeyGuard } from '@/core/auth/guards/api-key.guard';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { AuthCleanupController } from './auth-cleanup.controller';

describe('AuthCleanupController', () => {
  let controller: AuthCleanupController;
  let authCleanupService: jest.Mocked<AuthCleanupService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthCleanupController],
      providers: [
        {
          provide: AuthCleanupService,
          useValue: {
            runCleanup: jest.fn(),
          },
        },
        {
          provide: ConfigService,
          useValue: {
            get: jest.fn(),
          },
        },
        Reflector,
        ApiKeyGuard,
      ],
    }).compile();

    controller = module.get<AuthCleanupController>(AuthCleanupController);
    authCleanupService = module.get(AuthCleanupService);
  });

  it('should be protected by @ApiKey(CLEANUP_API_KEY)', () => {
    const handler = Object.getOwnPropertyDescriptor(
      AuthCleanupController.prototype,
      'cleanup',
    )?.value as object;

    const isPublic = Reflect.getMetadata(IS_PUBLIC_KEY, handler) as boolean;
    const envKey = Reflect.getMetadata(API_KEY_ENV_KEY, handler) as string;
    const guards = Reflect.getMetadata(GUARDS_METADATA, handler) as unknown[];

    expect(isPublic).toBe(true);
    expect(envKey).toBe('CLEANUP_API_KEY');
    expect(guards).toContain(ApiKeyGuard);
  });

  it('should trigger authCleanupService.runCleanup and return deletedCount', async () => {
    authCleanupService.runCleanup.mockResolvedValue(4);

    const result = await controller.cleanup();

    expect(authCleanupService.runCleanup).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ deletedCount: 4 });
  });
});
