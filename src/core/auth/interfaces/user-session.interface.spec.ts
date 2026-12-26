import { UserSession } from './user-session.interface';

describe('UserSession', () => {
  it('should be able to instantiate a UserSession', () => {
    const session = new UserSession();
    session.sub = 'user-123';
    session.email = 'test@example.com';
    session.roles = ['ADMIN'];
    session.permissions = ['read'];
    session.jti = 'jti-123';
    session.sid = 'sid-123';
    session.exp = 1700000000;

    expect(session).toBeDefined();
    expect(session.sub).toBe('user-123');
    expect(session.email).toBe('test@example.com');
    expect(session.roles).toEqual(['ADMIN']);
    expect(session.permissions).toEqual(['read']);
    expect(session.jti).toBe('jti-123');
    expect(session.sid).toBe('sid-123');
    expect(session.exp).toBe(1700000000);
  });
});
