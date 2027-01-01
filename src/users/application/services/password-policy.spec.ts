/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { PinoLogger } from 'nestjs-pino';
import {
  BusinessRuleError,
  ServiceUnavailableError,
} from '@/core/errors/domain.error';
import { ErrorCode } from '@/core/errors/error-codes';
import type { BreachedPasswordChecker } from '@/users/domain/breached-password-checker';
import { PasswordPolicy } from './password-policy';

const CONTEXT = { email: 'Jane.Doe@Example.com', name: 'Jane Doe' };
const GOOD = 'correct horse battery';
const BREACHED_MESSAGE =
  'This password has appeared in a data breach; choose a different one';

describe('PasswordPolicy', () => {
  let config: Record<string, unknown>;
  let checker: Mocked<BreachedPasswordChecker>;
  let logger: Mocked<Pick<PinoLogger, 'warn'>>;
  let policy: PasswordPolicy;

  beforeEach(() => {
    config = {
      PASSWORD_MIN_LENGTH: 15,
      PASSWORD_MAX_LENGTH: 64,
      PASSWORD_BREACH_CHECK_ENABLED: true,
      PASSWORD_BREACH_CHECK_FAIL_OPEN: true,
    };
    const configService = {
      get: (key: string) => config[key],
      getOrThrow: (key: string) => config[key],
    } as unknown as ConfigService;
    checker = { isBreached: vi.fn().mockResolvedValue(false) };
    logger = { warn: vi.fn() };
    policy = new PasswordPolicy(
      configService,
      checker,
      logger as unknown as PinoLogger,
    );
  });

  const rejection = (password: string) =>
    policy.assertAcceptable(password, CONTEXT).then(
      () => undefined,
      (error: unknown) => error,
    );

  it('should accept a password of the minimum length with no composition (PWD-01.4)', async () => {
    await expect(
      policy.assertAcceptable('a'.repeat(15), CONTEXT),
    ).resolves.toBeUndefined();
    expect(checker.isBreached).toHaveBeenCalledWith('a'.repeat(15));
  });

  it('should accept the maximum length, spaces included', async () => {
    await expect(
      policy.assertAcceptable(' '.repeat(4) + 'b'.repeat(60), CONTEXT),
    ).resolves.toBeUndefined();
  });

  it.each([
    [
      'one character short',
      'a'.repeat(14),
      'Password must be at least 15 characters',
    ],
    [
      'one character long',
      'a'.repeat(65),
      'Password must be at most 64 characters',
    ],
  ])(
    'should refuse a password %s with 400 APP-300 (PWD-01.1/01.2)',
    async (_l, password, message) => {
      const error = await rejection(password);
      expect(error).toBeInstanceOf(BusinessRuleError);
      expect(error).toMatchObject({
        message,
        code: ErrorCode.BUSINESS_RULE_VIOLATION,
      });
      expect(checker.isBreached).not.toHaveBeenCalled();
    },
  );

  it('should count code points, so 15 emoji are 15 characters (PWD-01.3)', async () => {
    // 30 UTF-16 units, 15 code points
    await expect(
      policy.assertAcceptable('😀'.repeat(15), CONTEXT),
    ).resolves.toBeUndefined();
    config.PASSWORD_MAX_LENGTH = 15;
    await expect(
      policy.assertAcceptable('😀'.repeat(15), CONTEXT),
    ).resolves.toBeUndefined();
  });

  it('should read the limits from the env', async () => {
    config.PASSWORD_MIN_LENGTH = 8;
    await expect(
      policy.assertAcceptable('abcdefgh', CONTEXT),
    ).resolves.toBeUndefined();
  });

  it.each([
    ['the email', '  JANE.DOE@example.COM '],
    ['the local part of the email', ' Jane.Doe '],
    ['the name', 'jane doe'],
  ])(
    'should refuse a password equal to %s, ignoring case (PWD-02.1)',
    async (_l, password) => {
      config.PASSWORD_MIN_LENGTH = 8;
      const error = await rejection(password);
      expect(error).toBeInstanceOf(BusinessRuleError);
      expect(error).toMatchObject({
        message: 'Password must not match your email or name',
      });
      expect(checker.isBreached).not.toHaveBeenCalled();
    },
  );

  it('should accept a password that only contains the name', async () => {
    await expect(
      policy.assertAcceptable('jane doe is my name', CONTEXT),
    ).resolves.toBeUndefined();
  });

  it('should refuse a breached password without its count (PWD-03.2)', async () => {
    checker.isBreached.mockResolvedValue(true);
    const error = await rejection(GOOD);
    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(error).toMatchObject({
      message: BREACHED_MESSAGE,
      code: ErrorCode.BUSINESS_RULE_VIOLATION,
    });
  });

  it('should not call the checker when the breach check is off (PWD-03.4)', async () => {
    config.PASSWORD_BREACH_CHECK_ENABLED = false;
    checker.isBreached.mockResolvedValue(true);
    await expect(
      policy.assertAcceptable(GOOD, CONTEXT),
    ).resolves.toBeUndefined();
    expect(checker.isBreached).not.toHaveBeenCalled();
  });

  it('should accept and warn, without the password, when the check fails open (PWD-03.3)', async () => {
    checker.isBreached.mockRejectedValue(new Error('timeout'));
    await expect(
      policy.assertAcceptable(GOOD, CONTEXT),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      { err: 'timeout' },
      'Password breach check unavailable; password accepted',
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain(GOOD);
  });

  it('should answer 503 APP-004 when the check fails closed (PWD-03.3)', async () => {
    config.PASSWORD_BREACH_CHECK_FAIL_OPEN = false;
    checker.isBreached.mockRejectedValue(new Error('timeout'));
    const error = await rejection(GOOD);
    expect(error).toBeInstanceOf(ServiceUnavailableError);
    expect(error).toMatchObject({
      message: 'Password breach check unavailable; try again later',
      code: ErrorCode.SERVICE_UNAVAILABLE,
    });
    expect(logger.warn).not.toHaveBeenCalled();
  });
});
