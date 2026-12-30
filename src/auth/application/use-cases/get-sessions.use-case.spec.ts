import type { Mock } from 'vitest';
import { Test, type TestingModule } from '@nestjs/testing';
import { GetSessionsUseCase } from './get-sessions.use-case';
import {
  SESSION_REPOSITORY,
  type SessionRepository,
} from '@/auth/domain/repositories';
import { Session } from '@/auth/domain/entities/session.entity';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

describe('GetSessionsUseCase', () => {
  let useCase: GetSessionsUseCase;
  let findActiveByUserIdMock: Mock<(...args: [string]) => Promise<Session[]>>;

  beforeEach(async () => {
    findActiveByUserIdMock = vi.fn<(...args: [string]) => Promise<Session[]>>();
    const sessionRepository: Partial<SessionRepository> = {
      findActiveByUserId: findActiveByUserIdMock,
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        GetSessionsUseCase,
        { provide: SESSION_REPOSITORY, useValue: sessionRepository },
      ],
    }).compile();

    useCase = module.get<GetSessionsUseCase>(GetSessionsUseCase);
  });

  it('should list active sessions with isCurrent flag matching currentSessionId', async () => {
    const expiresAt = new Date(Date.now() + 60_000);
    const createdAt = new Date('2026-12-26T08:00:00.000Z');
    const lastUsedAt = new Date('2026-12-26T09:00:00.000Z');
    findActiveByUserIdMock.mockResolvedValue([
      Session.create(
        {
          userId: 'user-1',
          currentJti: 'jti-1',
          deviceName: 'MacBook',
          ipAddress: '127.0.0.1',
          userAgent: 'Chrome',
          createdAt,
          lastUsedAt,
          expiresAt,
        },
        new UniqueEntityId('sess-1'),
      ),
      Session.create(
        {
          userId: 'user-1',
          currentJti: 'jti-2',
          expiresAt,
        },
        new UniqueEntityId('sess-2'),
      ),
    ]);

    const result = await useCase.execute('user-1', 'sess-1');

    expect(findActiveByUserIdMock).toHaveBeenCalledWith('user-1');
    expect(result).toHaveLength(2);
    expect(result[0]).toEqual({
      id: 'sess-1',
      deviceName: 'MacBook',
      ipAddress: '127.0.0.1',
      userAgent: 'Chrome',
      lastUsedAt,
      createdAt,
      expiresAt,
      isCurrent: true,
    });
    expect(result[1].id).toBe('sess-2');
    expect(result[1].isCurrent).toBe(false);
  });

  it('should return empty array when user has no active sessions', async () => {
    findActiveByUserIdMock.mockResolvedValue([]);
    const result = await useCase.execute('user-1');
    expect(result).toEqual([]);
  });
});
