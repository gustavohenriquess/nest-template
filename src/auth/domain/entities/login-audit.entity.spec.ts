import { LoginAudit } from '@/auth/domain/entities';
import { UniqueEntityId } from '@/core/entities/unique-entity-id';

describe('LoginAudit Entity', () => {
  it('should create a valid login audit and expose all properties', () => {
    const audit = LoginAudit.create({
      userId: 'user-123',
      ipAddress: '192.168.0.1',
      userAgent: 'Mozilla/5.0',
      status: 'SUCCESS',
      jti: 'jti-123',
    });

    expect(audit).toBeInstanceOf(LoginAudit);
    expect(audit.id).toBeInstanceOf(UniqueEntityId);
    expect(audit.userId).toBe('user-123');
    expect(audit.ipAddress).toBe('192.168.0.1');
    expect(audit.userAgent).toBe('Mozilla/5.0');
    expect(audit.status).toBe('SUCCESS');
    expect(audit.jti).toBe('jti-123');
    expect(audit.createdAt).toBeInstanceOf(Date);
  });

  it('should preserve provided createdAt and custom id', () => {
    const createdAt = new Date('2026-01-01T00:00:00.000Z');
    const customId = new UniqueEntityId('audit-custom-id');

    const audit = LoginAudit.create(
      {
        status: 'FAILED',
        createdAt,
      },
      customId,
    );

    expect(audit.id).toBe(customId);
    expect(audit.status).toBe('FAILED');
    expect(audit.createdAt).toBe(createdAt);
    expect(audit.userId).toBeUndefined();
  });
});
