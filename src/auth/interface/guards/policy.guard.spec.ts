import { ForbiddenException, type ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, type TestingModule } from '@nestjs/testing';
import { PolicyGuard } from './policy.guard';
import { ROLES_KEY } from '@/core/auth/decorators/roles.decorator';
import { PERMISSIONS_KEY } from '@/core/auth/decorators/permissions.decorator';

describe('PolicyGuard', () => {
  let guard: PolicyGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        PolicyGuard,
        {
          provide: Reflector,
          useValue: {
            getAllAndOverride: vi.fn(),
          },
        },
      ],
    }).compile();

    guard = module.get<PolicyGuard>(PolicyGuard);
    reflector = module.get<Reflector>(Reflector);
  });

  it('should be defined', () => {
    expect(guard).toBeDefined();
  });

  it('should allow access if no roles or permissions are required', () => {
    vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(null);

    const context = {
      getHandler: vi.fn(),
      getClass: vi.fn(),
    } as unknown as ExecutionContext;

    expect(guard.canActivate(context)).toBe(true);
  });

  describe('with user session', () => {
    const mockRequest = (user: unknown) =>
      ({
        switchToHttp: () => ({
          getRequest: () => ({ user }),
        }),
        getHandler: vi.fn(),
        getClass: vi.fn(),
      }) as unknown as ExecutionContext;

    it('should throw ForbiddenException if user is not in request', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(['ADMIN']);
      const context = mockRequest(null);

      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    // D-02: a user created by a social login has no roles or permissions
    it.each([
      ['empty lists', { roles: [], permissions: [] }],
      ['null lists', { roles: null, permissions: null }],
    ])('should deny a user with %s', (_case, user) => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) =>
        key === ROLES_KEY ? ['ADMIN'] : ['users:read'],
      );

      expect(() => guard.canActivate(mockRequest(user))).toThrow(
        ForbiddenException,
      );
    });

    it('should let a user without roles through a route that only needs authentication', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockReturnValue(undefined);

      expect(
        guard.canActivate(mockRequest({ roles: [], permissions: [] })),
      ).toBe(true);
    });

    it('should allow access if user has required role (OR logic)', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ROLES_KEY) return ['ADMIN'];
        if (key === PERMISSIONS_KEY) return ['read:all'];
        return null;
      });

      const context = mockRequest({ roles: ['ADMIN'], permissions: [] });
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should allow access if user has required permissions (OR logic)', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ROLES_KEY) return ['ADMIN'];
        if (key === PERMISSIONS_KEY) return ['read:all'];
        return null;
      });

      const context = mockRequest({
        roles: ['USER'],
        permissions: ['read:all'],
      });
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should allow access if user has multiple required permissions (AND check for permissions array)', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === PERMISSIONS_KEY) return ['read', 'write'];
        return null;
      });

      const context = mockRequest({
        roles: [],
        permissions: ['read', 'write'],
      });
      expect(guard.canActivate(context)).toBe(true);
    });

    it('should throw ForbiddenException if user has neither role nor all permissions', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ROLES_KEY) return ['ADMIN'];
        if (key === PERMISSIONS_KEY) return ['read:all'];
        return null;
      });

      const context = mockRequest({ roles: ['USER'], permissions: ['other'] });
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });

    it('should throw ForbiddenException if required permissions is empty array and user lacks required role', () => {
      vi.spyOn(reflector, 'getAllAndOverride').mockImplementation((key) => {
        if (key === ROLES_KEY) return ['ADMIN'];
        if (key === PERMISSIONS_KEY) return [];
        return null;
      });

      const context = mockRequest({ roles: ['USER'], permissions: [] });
      expect(() => guard.canActivate(context)).toThrow(ForbiddenException);
    });
  });
});
