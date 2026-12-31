/* eslint-disable @typescript-eslint/unbound-method */
import type { Mocked } from 'vitest';
import type { ExternalIdentityRepository } from '@/auth/domain/repositories';
import type { LogoutAllUseCase } from '@/auth/application/use-cases/logout-all.use-case';
import { RemoveUntrustedIdentitiesUseCase } from './remove-untrusted-identities.use-case';

describe('RemoveUntrustedIdentitiesUseCase', () => {
  let identities: Mocked<ExternalIdentityRepository>;
  const logoutAll = { execute: vi.fn().mockResolvedValue(undefined) };
  let useCase: RemoveUntrustedIdentitiesUseCase;

  beforeEach(() => {
    vi.clearAllMocks();
    identities = {
      findUserId: vi.fn(),
      findByUser: vi.fn(),
      remove: vi.fn().mockResolvedValue(undefined),
      link: vi.fn(),
    };
    useCase = new RemoveUntrustedIdentitiesUseCase(
      identities,
      logoutAll as unknown as LogoutAllUseCase,
    );
  });

  it('should unlink the identities that never proved the e-mail and end every session', async () => {
    identities.findByUser.mockResolvedValue([
      { provider: 'microsoft', email: 'ana@acme.com' },
      { provider: 'google', email: 'ana@acme.com' },
      { provider: 'google-workspace', email: 'ana@acme.com' },
      { provider: 'apple', email: 'x@privaterelay.appleid.com' },
    ]);

    await useCase.execute('user-1');

    expect(identities.findByUser).toHaveBeenCalledWith('user-1');
    expect(identities.remove).toHaveBeenCalledWith('user-1', [
      'microsoft',
      'google',
    ]);
    expect(logoutAll.execute).toHaveBeenCalledWith({ userId: 'user-1' });
  });

  it('should keep the trusted identities and still end every session', async () => {
    identities.findByUser.mockResolvedValue([
      { provider: 'google', email: 'ana@gmail.com' },
    ]);

    await useCase.execute('user-1');

    expect(identities.remove).not.toHaveBeenCalled();
    expect(logoutAll.execute).toHaveBeenCalledWith({ userId: 'user-1' });
  });
});
