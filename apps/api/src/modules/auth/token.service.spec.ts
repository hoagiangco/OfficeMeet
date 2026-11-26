import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { TokenService } from './token.service.js';

function createService(secret = 'x'.repeat(40)) {
  const config = new ConfigService({
    JWT_ACCESS_SECRET: secret,
    JWT_ACCESS_TTL_SECONDS: 900,
    GUEST_TOKEN_TTL_SECONDS: 3600,
    JWT_REFRESH_TTL_DAYS: 30,
  });
  return new TokenService(new JwtService(), config as never);
}

describe('TokenService', () => {
  it('signs and verifies an access token', async () => {
    const service = createService();
    const token = await service.signAccessToken({ sub: 'u1', kind: 'user', name: 'An' });
    await expect(service.verifyAccessToken(token)).resolves.toEqual({
      sub: 'u1',
      kind: 'user',
      name: 'An',
    });
  });

  it('rejects a token signed with another secret', async () => {
    const token = await createService('a'.repeat(40)).signAccessToken({
      sub: 'u1',
      kind: 'guest',
      name: 'Khách',
    });
    await expect(createService('b'.repeat(40)).verifyAccessToken(token)).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('generates unique refresh tokens and stable hashes', () => {
    const a = TokenService.generateRefreshToken();
    const b = TokenService.generateRefreshToken();
    expect(a).not.toEqual(b);
    expect(TokenService.hashRefreshToken(a)).toEqual(TokenService.hashRefreshToken(a));
    expect(TokenService.hashRefreshToken(a)).toHaveLength(64);
  });
});
