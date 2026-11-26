import { createHash, randomBytes } from 'node:crypto';
import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { AccessTokenPayload } from '@officemeet/shared';
import type { Env } from '../../config/env.js';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwt: JwtService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  get accessTtlSeconds(): number {
    return this.config.get('JWT_ACCESS_TTL_SECONDS', { infer: true });
  }

  get guestTtlSeconds(): number {
    return this.config.get('GUEST_TOKEN_TTL_SECONDS', { infer: true });
  }

  get refreshTtlMs(): number {
    return this.config.get('JWT_REFRESH_TTL_DAYS', { infer: true }) * 24 * 60 * 60 * 1000;
  }

  signAccessToken(payload: AccessTokenPayload): Promise<string> {
    const expiresIn = payload.kind === 'guest' ? this.guestTtlSeconds : this.accessTtlSeconds;
    return this.jwt.signAsync(
      { ...payload },
      { secret: this.secret, expiresIn, issuer: 'officemeet', audience: 'officemeet' },
    );
  }

  async verifyAccessToken(token: string): Promise<AccessTokenPayload> {
    try {
      const decoded = await this.jwt.verifyAsync<AccessTokenPayload>(token, {
        secret: this.secret,
        issuer: 'officemeet',
        audience: 'officemeet',
      });
      return { sub: decoded.sub, kind: decoded.kind, name: decoded.name };
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  /** Opaque refresh token; only its hash is persisted. */
  static generateRefreshToken(): string {
    return randomBytes(32).toString('base64url');
  }

  static hashRefreshToken(token: string): string {
    return createHash('sha256').update(token).digest('hex');
  }

  private get secret(): string {
    return this.config.get('JWT_ACCESS_SECRET', { infer: true });
  }
}
