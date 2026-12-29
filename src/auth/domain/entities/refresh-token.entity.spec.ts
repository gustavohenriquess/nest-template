import { RefreshToken } from '@/auth/domain/entities';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

describe('RefreshToken Entity', () => {
  it('should create a valid refresh token and expose all properties', () => {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const token = RefreshToken.create({
      token: 'some-token-hash',
      userId: 'user-123',
      jti: 'jti-123',
      isRevoked: false,
      expiresAt,
    });

    expect(token).toBeInstanceOf(RefreshToken);
    expect(token.id).toBeInstanceOf(UniqueEntityId);
    expect(token.token).toBe('some-token-hash');
    expect(token.userId).toBe('user-123');
    expect(token.sessionId).toBeNull();
    expect(token.jti).toBe('jti-123');
    expect(token.isRevoked).toBe(false);
    expect(token.expiresAt).toBe(expiresAt);
    expect(token.createdAt).toBeInstanceOf(Date);
    expect(token.isValid).toBe(true);
    // Not rotated yet
    expect(token.rotatedAt).toBeNull();
  });

  it('should expose rotatedAt when the token was revoked by rotation', () => {
    const rotatedAt = new Date('2026-01-01T00:00:00.000Z');
    const token = RefreshToken.create({
      token: 'some-token-hash',
      userId: 'user-123',
      jti: 'jti-123',
      isRevoked: true,
      rotatedAt,
      expiresAt: new Date(Date.now() + 60_000),
    });

    expect(token.rotatedAt).toBe(rotatedAt);
    expect(token.isValid).toBe(false);
  });

  it('should preserve provided createdAt and id when creating a refresh token', () => {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const customId = new UniqueEntityId('custom-token-id');

    const token = RefreshToken.create(
      {
        token: 'some-token-hash',
        userId: 'user-123',
        jti: 'jti-123',
        isRevoked: false,
        expiresAt,
        createdAt,
      },
      customId,
    );

    expect(token.id).toBe(customId);
    expect(token.createdAt).toBe(createdAt);
  });

  it('should not be valid if revoked initially', () => {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() + 7);

    const token = RefreshToken.create({
      token: 'some-token-hash',
      userId: 'user-123',
      jti: 'jti-123',
      isRevoked: true,
      expiresAt,
    });

    expect(token.isValid).toBe(false);
  });

  it('should not be valid if expired', () => {
    const expiresAt = new Date();
    expiresAt.setDate(expiresAt.getDate() - 1);

    const token = RefreshToken.create({
      token: 'some-token-hash',
      userId: 'user-123',
      jti: 'jti-123',
      isRevoked: false,
      expiresAt,
    });

    expect(token.isValid).toBe(false);
  });
});
