import { ForbiddenException, UnauthorizedException, type ExecutionContext } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { TokenService } from '../token.service.js';
import { JwtAuthGuard } from './jwt-auth.guard.js';

function createTokens() {
  const config = new ConfigService({
    JWT_ACCESS_SECRET: 's'.repeat(40),
    JWT_ACCESS_TTL_SECONDS: 900,
    GUEST_TOKEN_TTL_SECONDS: 3600,
    JWT_REFRESH_TTL_DAYS: 30,
  });
  return new TokenService(new JwtService(), config as never);
}

function createContext(authHeader: string | undefined, allowGuest = false): {
  ctx: ExecutionContext;
  reflector: Reflector;
  req: { auth?: unknown; get: (h: string) => string | undefined };
} {
  const req = {
    get: (name: string) => (name.toLowerCase() === 'authorization' ? authHeader : undefined),
  };
  const reflector = {
    getAllAndOverride: vi.fn().mockReturnValue(allowGuest),
  } as unknown as Reflector;
  const ctx = {
    switchToHttp: () => ({ getRequest: () => req }),
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;
  return { ctx, reflector, req };
}

describe('JwtAuthGuard (security & privilege boundary)', () => {
  it('blocks requests without a Bearer token', async () => {
    const tokens = createTokens();
    const { ctx, reflector } = createContext(undefined);
    const guard = new JwtAuthGuard(tokens, reflector);

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('prevents a guest token from accessing user-only endpoints (privilege escalation check)', async () => {
    const tokens = createTokens();
    const guestJwt = await tokens.signAccessToken({
      sub: 'guest_123',
      kind: 'guest',
      name: 'Khách',
    });
    const { ctx, reflector } = createContext(`Bearer ${guestJwt}`, false);
    const guard = new JwtAuthGuard(tokens, reflector);

    await expect(guard.canActivate(ctx)).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('allows a guest token on endpoints explicitly marked with @AllowGuest()', async () => {
    const tokens = createTokens();
    const guestJwt = await tokens.signAccessToken({
      sub: 'guest_123',
      kind: 'guest',
      name: 'Khách',
    });
    const { ctx, reflector, req } = createContext(`Bearer ${guestJwt}`, true);
    const guard = new JwtAuthGuard(tokens, reflector);

    await expect(guard.canActivate(ctx)).resolves.toBe(true);
    expect(req.auth).toEqual({
      sub: 'guest_123',
      kind: 'guest',
      name: 'Khách',
    });
  });
});
