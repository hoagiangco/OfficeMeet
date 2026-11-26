import { createParamDecorator, type ExecutionContext } from '@nestjs/common';
import type { AccessTokenPayload } from '@officemeet/shared';
import type { AuthenticatedRequest } from '../guards/jwt-auth.guard.js';

/** Injects the verified token payload set by JwtAuthGuard. */
export const CurrentAuth = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AccessTokenPayload =>
    ctx.switchToHttp().getRequest<AuthenticatedRequest>().auth,
);
