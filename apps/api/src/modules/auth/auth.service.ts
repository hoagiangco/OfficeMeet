import { randomUUID } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { User } from '@officemeet/database';
import type {
  AuthResponse,
  GuestSessionInput,
  GuestSessionResponse,
  LoginInput,
  RegisterInput,
} from '@officemeet/shared';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

export interface ClientInfo {
  userAgent?: string;
  ipAddress?: string;
}

export interface IssuedSession {
  response: AuthResponse;
  refreshToken: string;
  refreshExpiresAt: Date;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly users: UsersService,
    private readonly passwords: PasswordService,
    private readonly tokens: TokenService,
  ) {}

  async register(input: RegisterInput, client: ClientInfo): Promise<IssuedSession> {
    if (await this.users.findByEmail(input.email)) {
      throw new ConflictException('Email này đã được đăng ký');
    }
    const user = await this.users.create({
      email: input.email,
      displayName: input.displayName,
      passwordHash: await this.passwords.hash(input.password),
    });
    return this.issueSession(user, randomUUID(), client);
  }

  async login(input: LoginInput, client: ClientInfo): Promise<IssuedSession> {
    const user = await this.users.findByEmail(input.email);
    const valid = await this.passwords.verify(user?.passwordHash, input.password);
    if (!user || !valid) {
      throw new UnauthorizedException('Email hoặc mật khẩu không đúng');
    }
    if (user.status !== 'ACTIVE') {
      throw new ForbiddenException('Tài khoản đã bị vô hiệu hóa');
    }
    return this.issueSession(user, randomUUID(), client);
  }

  /**
   * Rotates the refresh token. Presenting an already-rotated token is treated as theft:
   * every session in the same family is revoked.
   */
  async refresh(refreshToken: string, client: ClientInfo): Promise<IssuedSession> {
    const session = await this.prisma.session.findUnique({
      where: { tokenHash: TokenService.hashRefreshToken(refreshToken) },
      include: { user: true },
    });
    if (!session) {
      throw new UnauthorizedException('Phiên đăng nhập không hợp lệ');
    }
    if (session.revokedAt) {
      await this.prisma.session.updateMany({
        where: { familyId: session.familyId, revokedAt: null },
        data: { revokedAt: new Date() },
      });
      throw new UnauthorizedException('Phát hiện phiên đăng nhập bất thường, vui lòng đăng nhập lại');
    }
    if (session.expiresAt <= new Date() || session.user.status !== 'ACTIVE') {
      throw new UnauthorizedException('Phiên đăng nhập đã hết hạn');
    }

    const issued = await this.issueSession(session.user, session.familyId, client);
    await this.prisma.session.update({
      where: { id: session.id },
      data: { revokedAt: new Date(), replacedById: issued.sessionId },
    });
    return issued;
  }

  async logout(refreshToken: string | undefined): Promise<void> {
    if (!refreshToken) return;
    await this.prisma.session.updateMany({
      where: { tokenHash: TokenService.hashRefreshToken(refreshToken), revokedAt: null },
      data: { revokedAt: new Date() },
    });
  }

  async createGuestSession(input: GuestSessionInput): Promise<GuestSessionResponse> {
    const guest = { id: `guest_${randomUUID()}`, displayName: input.displayName };
    const guestToken = await this.tokens.signAccessToken({
      sub: guest.id,
      kind: 'guest',
      name: guest.displayName,
    });
    return { guestToken, expiresIn: this.tokens.guestTtlSeconds, guest };
  }

  private async issueSession(
    user: User,
    familyId: string,
    client: ClientInfo,
  ): Promise<IssuedSession & { sessionId: string }> {
    const refreshToken = TokenService.generateRefreshToken();
    const refreshExpiresAt = new Date(Date.now() + this.tokens.refreshTtlMs);
    const session = await this.prisma.session.create({
      data: {
        userId: user.id,
        familyId,
        tokenHash: TokenService.hashRefreshToken(refreshToken),
        userAgent: client.userAgent?.slice(0, 512),
        ipAddress: client.ipAddress,
        expiresAt: refreshExpiresAt,
      },
    });
    const accessToken = await this.tokens.signAccessToken({
      sub: user.id,
      kind: 'user',
      name: user.displayName,
    });
    return {
      sessionId: session.id,
      refreshToken,
      refreshExpiresAt,
      response: {
        accessToken,
        expiresIn: this.tokens.accessTtlSeconds,
        user: UsersService.toDto(user),
      },
    };
  }
}
