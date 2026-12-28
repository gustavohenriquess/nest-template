import { ExecutionContext, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test, TestingModule } from '@nestjs/testing';
import { JwtAuthGuard } from './jwt-auth.guard';
import { IS_PUBLIC_KEY } from '@/core/auth/decorators/public.decorator';
import { setVerifiedAccessToken } from '@/auth/infrastructure/strategies/verified-access-token';

describe('JwtAuthGuard', () => {
  let guard: JwtAuthGuard;
  let reflector: Reflector;

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      providers: [
        JwtAuthGuard,
        {
          provide: Reflector,
          useValue: {
            getAllAndOverride: jest.fn(),
          },
        },
      ],
    }).compile();

    guard = module.get<JwtAuthGuard>(JwtAuthGuard);
    reflector = module.get<Reflector>(Reflector);
  });

  describe('canActivate', () => {
    it('should allow access if route is public', () => {
      const spy = jest
        .spyOn(reflector, 'getAllAndOverride')
        .mockReturnValue(true);

      const mockContext = {
        getHandler: jest.fn(),
        getClass: jest.fn(),
      } as unknown as ExecutionContext;

      const result = guard.canActivate(mockContext);
      expect(result).toBe(true);
      expect(spy).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
        mockContext.getHandler(),
        mockContext.getClass(),
      ]);
    });

    it('should call super.canActivate if route is not public', () => {
      jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
      // Mocking super.canActivate is tricky since it's from Passport.
      // We will spy on the prototype's method.
      const superCanActivateSpy = jest
        .spyOn(
          Object.getPrototypeOf(Object.getPrototypeOf(guard)),
          'canActivate',
        )
        .mockReturnValue(true);

      const mockContext = {
        getHandler: jest.fn(),
        getClass: jest.fn(),
        switchToHttp: () => ({ getRequest: () => ({}) }),
      } as unknown as ExecutionContext;

      const result = guard.canActivate(mockContext);
      expect(result).toBe(true);
      expect(superCanActivateSpy).toHaveBeenCalledWith(mockContext);
      superCanActivateSpy.mockRestore();
    });

    describe('when the throttler already verified the token', () => {
      let superCanActivateSpy: jest.SpyInstance;
      const contextFor = (request: object) =>
        ({
          getHandler: jest.fn(),
          getClass: jest.fn(),
          switchToHttp: () => ({ getRequest: () => request }),
        }) as unknown as ExecutionContext;

      beforeEach(() => {
        jest.spyOn(reflector, 'getAllAndOverride').mockReturnValue(false);
        superCanActivateSpy = jest.spyOn(
          Object.getPrototypeOf(Object.getPrototypeOf(guard)),
          'canActivate',
        );
      });

      afterEach(() => superCanActivateSpy.mockRestore());

      it('should reuse the verified session without running passport again', () => {
        const session = {
          sub: 'user-1',
          email: 'a@b.c',
          roles: [],
          permissions: [],
        };
        const request: { user?: unknown } = {};
        setVerifiedAccessToken(request, { session });

        expect(guard.canActivate(contextFor(request))).toBe(true);
        expect(request.user).toBe(session);
        expect(superCanActivateSpy).not.toHaveBeenCalled();
      });

      it('should rethrow the stored rejection (e.g. revoked token)', () => {
        const request = {};
        const rejection = new UnauthorizedException('Token has been revoked');
        setVerifiedAccessToken(request, { rejection });

        expect(() => guard.canActivate(contextFor(request))).toThrow(rejection);
        expect(superCanActivateSpy).not.toHaveBeenCalled();
      });

      it('should ignore a client-sent field that looks like the memo', () => {
        superCanActivateSpy.mockReturnValue(false);
        const request = {
          verifiedAccessToken: { session: { sub: 'attacker' } },
          'auth.verifiedAccessToken': { session: { sub: 'attacker' } },
        };

        expect(guard.canActivate(contextFor(request))).toBe(false);
        expect(superCanActivateSpy).toHaveBeenCalled();
      });
    });
  });

  describe('handleRequest', () => {
    const context = {} as ExecutionContext;

    it('should throw an error if an error is passed', () => {
      const error = new Error('Test error');
      expect(() => {
        guard.handleRequest(error, null, null, context);
      }).toThrow(error);
    });

    it('should throw an error if an error is passed even if user is valid', () => {
      const error = new Error('Test error');
      expect(() => {
        guard.handleRequest(error, { sub: '123' }, null, context);
      }).toThrow(error);
    });

    it('should throw UnauthorizedException if no user is passed', () => {
      expect(() => {
        guard.handleRequest(null, null, null, context);
      }).toThrow(UnauthorizedException);
    });

    it('should return the user if valid', () => {
      const user = { sub: '123' };
      expect(guard.handleRequest(null, user, null, context)).toEqual(user);
    });
  });
});
