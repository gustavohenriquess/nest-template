/* eslint-disable @typescript-eslint/unbound-method */
/* eslint-disable @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-assignment */
import type { Mocked } from 'vitest';
import 'reflect-metadata';
import { EVENT_LISTENER_METADATA } from '@nestjs/event-emitter';
import { type PinoLogger } from 'nestjs-pino';
import { type LoginAuditRepository } from '@/auth/domain/repositories';
import {
  LOGIN_ATTEMPTED_EVENT,
  LoginAttemptedEvent,
} from '@/auth/domain/events';
import { LoginAuditListener } from './login-audit.listener';

describe('LoginAuditListener', () => {
  let listener: LoginAuditListener;
  let loginAuditRepository: Mocked<LoginAuditRepository>;
  let logger: Mocked<Pick<PinoLogger, 'info' | 'error' | 'warn' | 'debug'>>;

  beforeEach(() => {
    loginAuditRepository = {
      logAttempt: vi.fn(),
    };
    logger = {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
    };
    listener = new LoginAuditListener(
      loginAuditRepository,
      logger as unknown as PinoLogger,
    );
  });

  it('should register handleLoginAttempted as an async @OnEvent listener', () => {
    const handler = Object.getOwnPropertyDescriptor(
      LoginAuditListener.prototype,
      'handleLoginAttempted',
    )?.value;
    const metadata = Reflect.getMetadata(EVENT_LISTENER_METADATA, handler);

    expect(metadata).toEqual([
      {
        event: LOGIN_ATTEMPTED_EVENT,
        options: { async: true },
      },
    ]);
  });

  it('should persist a SUCCESS login audit event with full payload', async () => {
    loginAuditRepository.logAttempt.mockResolvedValue(undefined);
    const event = new LoginAttemptedEvent({
      userId: 'user-123',
      ipAddress: '192.168.0.1',
      userAgent: 'Mozilla/5.0',
      status: 'SUCCESS',
      jti: 'jti-123',
    });

    await listener.handleLoginAttempted(event);

    expect(loginAuditRepository.logAttempt).toHaveBeenCalledTimes(1);
    expect(loginAuditRepository.logAttempt).toHaveBeenCalledWith({
      userId: 'user-123',
      ipAddress: '192.168.0.1',
      userAgent: 'Mozilla/5.0',
      status: 'SUCCESS',
      jti: 'jti-123',
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('should persist a FAILED login audit event normalizing omitted fields to null', async () => {
    loginAuditRepository.logAttempt.mockResolvedValue(undefined);
    const event = new LoginAttemptedEvent({
      status: 'FAILED',
    });

    expect(event.userId).toBeNull();
    expect(event.ipAddress).toBeNull();
    expect(event.userAgent).toBeNull();
    expect(event.jti).toBeNull();

    await listener.handleLoginAttempted(event);

    expect(loginAuditRepository.logAttempt).toHaveBeenCalledTimes(1);
    expect(loginAuditRepository.logAttempt).toHaveBeenCalledWith({
      userId: null,
      ipAddress: null,
      userAgent: null,
      status: 'FAILED',
      jti: null,
    });
    expect(logger.error).not.toHaveBeenCalled();
  });

  it('should catch database Error failures and log without throwing', async () => {
    const dbError = new Error('Database unreachable');
    loginAuditRepository.logAttempt.mockRejectedValue(dbError);
    const event = new LoginAttemptedEvent({
      userId: 'user-123',
      ipAddress: '192.168.0.1',
      userAgent: 'Mozilla/5.0',
      status: 'SUCCESS',
      jti: 'jti-123',
    });

    await expect(listener.handleLoginAttempted(event)).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      {
        err: dbError,
        userId: 'user-123',
        status: 'SUCCESS',
        jti: 'jti-123',
      },
      'Failed to persist login audit record: Database unreachable',
    );
  });

  it('should catch non-Error rejections and log without throwing', async () => {
    loginAuditRepository.logAttempt.mockRejectedValue('Connection timeout');
    const event = new LoginAttemptedEvent({
      status: 'FAILED',
    });

    await expect(listener.handleLoginAttempted(event)).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledWith(
      {
        err: 'Connection timeout',
        userId: null,
        status: 'FAILED',
        jti: null,
      },
      'Failed to persist login audit record: Unknown error',
    );
  });
});
