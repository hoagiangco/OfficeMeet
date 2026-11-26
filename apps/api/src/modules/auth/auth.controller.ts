import {
  Body,
  Controller,
  Get,
  HttpCode,
  NotFoundException,
  Post,
  Req,
  Res,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Throttle } from '@nestjs/throttler';
import {
  guestSessionSchema,
  loginSchema,
  registerSchema,
  type AccessTokenPayload,
  type AuthResponse,
  type GuestSessionInput,
  type GuestSessionResponse,
  type LoginInput,
  type RegisterInput,
  type UserDto,
} from '@officemeet/shared';
import type { Request, Response } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import type { Env } from '../../config/env.js';
import { UsersService } from '../users/users.service.js';
import { REFRESH_COOKIE_NAME, REFRESH_COOKIE_PATH } from './auth.constants.js';
import { AuthService, type ClientInfo, type IssuedSession } from './auth.service.js';
import { CurrentAuth } from './decorators/current-auth.decorator.js';
import { JwtAuthGuard } from './guards/jwt-auth.guard.js';

const AUTH_THROTTLE = { default: { limit: 10, ttl: 60_000 } };

@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly users: UsersService,
    private readonly config: ConfigService<Env, true>,
  ) {}

  @Throttle(AUTH_THROTTLE)
  @Post('register')
  async register(
    @Body(new ZodValidationPipe(registerSchema)) body: RegisterInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.withCookie(res, await this.auth.register(body, clientInfo(req)));
  }

  @Throttle(AUTH_THROTTLE)
  @Post('login')
  @HttpCode(200)
  async login(
    @Body(new ZodValidationPipe(loginSchema)) body: LoginInput,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    return this.withCookie(res, await this.auth.login(body, clientInfo(req)));
  }

  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post('refresh')
  @HttpCode(200)
  async refresh(
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ): Promise<AuthResponse> {
    const token = readRefreshCookie(req);
    if (!token) throw new UnauthorizedException('Missing refresh token');
    try {
      return this.withCookie(res, await this.auth.refresh(token, clientInfo(req)));
    } catch (error) {
      this.clearCookie(res);
      throw error;
    }
  }

  @Post('logout')
  @HttpCode(204)
  async logout(@Req() req: Request, @Res({ passthrough: true }) res: Response): Promise<void> {
    await this.auth.logout(readRefreshCookie(req));
    this.clearCookie(res);
  }

  @Throttle(AUTH_THROTTLE)
  @Post('guest')
  @HttpCode(200)
  guest(
    @Body(new ZodValidationPipe(guestSessionSchema)) body: GuestSessionInput,
  ): Promise<GuestSessionResponse> {
    return this.auth.createGuestSession(body);
  }

  @UseGuards(JwtAuthGuard)
  @Get('me')
  async me(@CurrentAuth() auth: AccessTokenPayload): Promise<UserDto> {
    const user = await this.users.findById(auth.sub);
    if (!user) throw new NotFoundException('User not found');
    return UsersService.toDto(user);
  }

  private withCookie(res: Response, issued: IssuedSession): AuthResponse {
    res.cookie(REFRESH_COOKIE_NAME, issued.refreshToken, {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
      expires: issued.refreshExpiresAt,
    });
    return issued.response;
  }

  private clearCookie(res: Response): void {
    res.clearCookie(REFRESH_COOKIE_NAME, {
      httpOnly: true,
      secure: this.isProduction,
      sameSite: 'lax',
      path: REFRESH_COOKIE_PATH,
    });
  }

  private get isProduction(): boolean {
    return this.config.get('NODE_ENV', { infer: true }) === 'production';
  }
}

function readRefreshCookie(req: Request): string | undefined {
  const value: unknown = req.cookies?.[REFRESH_COOKIE_NAME];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function clientInfo(req: Request): ClientInfo {
  return { userAgent: req.get('user-agent') ?? undefined, ipAddress: req.ip };
}
