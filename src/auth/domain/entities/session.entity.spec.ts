import { Session } from '@/auth/domain/entities';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

describe('Session Entity', () => {
  it('should create an active session with defaults and expose all properties', () => {
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const session = Session.create({
      userId: 'user-123',
      currentJti: 'jti-123',
      expiresAt,
    });

    expect(session).toBeInstanceOf(Session);
    expect(session.id).toBeInstanceOf(UniqueEntityId);
    expect(session.userId).toBe('user-123');
    expect(session.currentJti).toBe('jti-123');
    expect(session.deviceName).toBeNull();
    expect(session.ipAddress).toBeNull();
    expect(session.userAgent).toBeNull();
    expect(session.lastUsedAt).toBeInstanceOf(Date);
    expect(session.expiresAt).toBe(expiresAt);
    expect(session.revokedAt).toBeNull();
    expect(session.createdAt).toBeInstanceOf(Date);
    expect(session.isActive).toBe(true);
  });

  it('should preserve provided metadata, dates, and custom id', () => {
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const lastUsedAt = new Date('2026-01-02T00:00:00.000Z');
    const customId = new UniqueEntityId('session-id-1');

    const session = Session.create(
      {
        userId: 'user-123',
        currentJti: 'jti-123',
        deviceName: 'MacBook Pro',
        ipAddress: '127.0.0.1',
        userAgent: 'Mozilla/5.0',
        lastUsedAt,
        expiresAt,
        createdAt,
      },
      customId,
    );

    expect(session.id).toBe(customId);
    expect(session.deviceName).toBe('MacBook Pro');
    expect(session.ipAddress).toBe('127.0.0.1');
    expect(session.userAgent).toBe('Mozilla/5.0');
    expect(session.lastUsedAt).toBe(lastUsedAt);
    expect(session.createdAt).toBe(createdAt);
    expect(session.isActive).toBe(true);
  });

  it('should be inactive when revoked initially or after calling revoke()', () => {
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const revokedAt = new Date('2026-01-03T00:00:00.000Z');

    const initiallyRevoked = Session.create({
      userId: 'user-123',
      currentJti: 'jti-1',
      expiresAt,
      revokedAt,
    });
    expect(initiallyRevoked.isActive).toBe(false);
    expect(initiallyRevoked.revokedAt).toBe(revokedAt);

    const session = Session.create({
      userId: 'user-123',
      currentJti: 'jti-2',
      expiresAt,
    });
    expect(session.isActive).toBe(true);
    session.revoke();
    expect(session.revokedAt).toBeInstanceOf(Date);
    expect(session.isActive).toBe(false);
  });

  it('should be inactive when expired', () => {
    const expiresAt = new Date(Date.now() - 1000);

    const session = Session.create({
      userId: 'user-123',
      currentJti: 'jti-expired',
      expiresAt,
    });

    expect(session.isActive).toBe(false);
  });
});
