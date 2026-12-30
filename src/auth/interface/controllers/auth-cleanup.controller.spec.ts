/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import 'reflect-metadata';
import { Test, type TestingModule } from '@nestjs/testing';
import { API_KEY_ENV_KEY } from '@/core/auth/decorators/api-key.decorator';
import { IS_PUBLIC_KEY } from '@/core/auth/decorators/public.decorator';
import { AuthCleanupService } from '@/auth/application/services/auth-cleanup.service';
import { AuthCleanupController } from './auth-cleanup.controller';

describe('AuthCleanupController', () => {
  let controller: AuthCleanupController;
  let authCleanupService: Mocked<AuthCleanupService>;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthCleanupController],
      providers: [
        {
          provide: AuthCleanupService,
          useValue: {
            runCleanup: vi.fn(),
          },
        },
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

    expect(isPublic).toBe(true);
    expect(envKey).toBe('CLEANUP_API_KEY');
  });

  it('should trigger authCleanupService.runCleanup and return deletedCount', async () => {
    authCleanupService.runCleanup.mockResolvedValue(4);

    const result = await controller.cleanup();

    expect(authCleanupService.runCleanup).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ deletedCount: 4 });
  });
});
