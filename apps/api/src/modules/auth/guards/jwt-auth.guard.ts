import {
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { AccessTokenPayload } from '@officemeet/shared';
import type { Request } from 'express';
import { ALLOW_GUEST_KEY } from '../decorators/allow-guest.decorator.js';
import { TokenService } from '../token.service.js';

export interface AuthenticatedRequest extends Request {
  auth: AccessTokenPayload;
}

/**
 * Verifies the `Authorization: Bearer <token>` header.
 * Only registered users pass by default; add @AllowGuest() to accept guest tokens.
 */
@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly tokens: TokenService,
    private readonly reflector: Reflector,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const [scheme, token] = request.get('authorization')?.split(' ') ?? [];
    if (scheme !== 'Bearer' || !token) {
      throw new UnauthorizedException('Missing bearer token');
    }

    const payload = await this.tokens.verifyAccessToken(token);
    const allowGuest = this.reflector.getAllAndOverride<boolean>(ALLOW_GUEST_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);
    if (payload.kind === 'guest' && !allowGuest) {
      throw new ForbiddenException('Thao tác này yêu cầu tài khoản đã đăng ký');
    }

    request.auth = payload;
    return true;
  }
}
