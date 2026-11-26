import { ConflictException, ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { Session, User } from '@officemeet/database';
import type { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import { AuthService } from './auth.service.js';
import { PasswordService } from './password.service.js';
import { TokenService } from './token.service.js';

function createHarness() {
  const usersById = new Map<string, User>();
  const sessionsByHash = new Map<string, Session>();

  const prisma = {
    session: {
      create: vi.fn(({ data }: { data: Omit<Session, 'id' | 'createdAt' | 'revokedAt' | 'replacedById'> }) => {
        const record: Session = {
          id: `sess_${sessionsByHash.size + 1}`,
          userId: data.userId,
          familyId: data.familyId,
          tokenHash: data.tokenHash,
          userAgent: data.userAgent ?? null,
          ipAddress: data.ipAddress ?? null,
          expiresAt: data.expiresAt,
          revokedAt: null,
          replacedById: null,
          createdAt: new Date(),
        };
        sessionsByHash.set(record.tokenHash, record);
        return Promise.resolve(record);
      }),
      findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) => {
        const s = sessionsByHash.get(where.tokenHash);
        if (!s) return Promise.resolve(null);
        const user = usersById.get(s.userId);
        return Promise.resolve(user ? { ...s, user } : null);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Session> }) => {
        for (const [hash, s] of sessionsByHash.entries()) {
          if (s.id === where.id) {
            const updated = { ...s, ...data };
            sessionsByHash.set(hash, updated);
            return Promise.resolve(updated);
          }
        }
        return Promise.resolve(null);
      }),
      updateMany: vi.fn(({ where, data }: { where: { familyId?: string; tokenHash?: string; revokedAt?: null }; data: Partial<Session> }) => {
        let count = 0;
        for (const [hash, s] of sessionsByHash.entries()) {
          const matchFamily = where.familyId ? s.familyId === where.familyId : true;
          const matchHash = where.tokenHash ? s.tokenHash === where.tokenHash : true;
          const matchRevoked = where.revokedAt === null ? s.revokedAt === null : true;
          if (matchFamily && matchHash && matchRevoked) {
            sessionsByHash.set(hash, { ...s, ...data });
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
    },
  } as unknown as PrismaService;

  const users = {
    findByEmail: vi.fn((email: string) => {
      for (const u of usersById.values()) {
        if (u.email === email) return Promise.resolve(u);
      }
      return Promise.resolve(null);
    }),
    findById: vi.fn((id: string) => Promise.resolve(usersById.get(id) ?? null)),
    create: vi.fn((data: { email: string; displayName: string; passwordHash: string }) => {
      const user: User = {
        id: `user_${usersById.size + 1}`,
        email: data.email,
        displayName: data.displayName,
        passwordHash: data.passwordHash,
        status: 'ACTIVE',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      usersById.set(user.id, user);
      return Promise.resolve(user);
    }),
  } as unknown as UsersService;

  const passwords = {
    hash: vi.fn((plain: string) => Promise.resolve(`hashed:${plain}`)),
    verify: vi.fn((hash: string | null | undefined, plain: string) =>
      Promise.resolve(Boolean(hash && hash === `hashed:${plain}`)),
    ),
  } as unknown as PasswordService;

  const config = new ConfigService({
    JWT_ACCESS_SECRET: 'z'.repeat(40),
    JWT_ACCESS_TTL_SECONDS: 900,
    GUEST_TOKEN_TTL_SECONDS: 3600,
    JWT_REFRESH_TTL_DAYS: 30,
  });
  const tokens = new TokenService(new JwtService(), config as never);
  const auth = new AuthService(prisma, users, passwords, tokens);

  return { auth, tokens, usersById, sessionsByHash };
}

describe('AuthService', () => {
  it('registers a user, hashes password, and prevents duplicate emails', async () => {
    const { auth } = createHarness();
    const issued = await auth.register(
      { email: 'host@congty.vn', password: 'Password123!', displayName: 'Nguyễn An' },
      { ipAddress: '127.0.0.1' },
    );

    expect(issued.response.user.email).toBe('host@congty.vn');
    expect(issued.refreshToken).toBeTruthy();

    await expect(
      auth.register(
        { email: 'host@congty.vn', password: 'Password123!', displayName: 'Người khác' },
        {},
      ),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('rejects wrong password and disabled accounts on login', async () => {
    const { auth, usersById } = createHarness();
    const reg = await auth.register(
      { email: 'user@congty.vn', password: 'Password123!', displayName: 'Bình' },
      {},
    );

    await expect(
      auth.login({ email: 'user@congty.vn', password: 'WrongPassword' }, {}),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const record = usersById.get(reg.response.user.id);
    if (record) record.status = 'DISABLED';

    await expect(
      auth.login({ email: 'user@congty.vn', password: 'Password123!' }, {}),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('rotates refresh tokens and revokes entire session family on token reuse (theft detection)', async () => {
    const { auth, sessionsByHash } = createHarness();
    const initial = await auth.register(
      { email: 'sec@congty.vn', password: 'Password123!', displayName: 'Bảo Mật' },
      {},
    );

    const rotated = await auth.refresh(initial.refreshToken, {});
    expect(rotated.refreshToken).not.toBe(initial.refreshToken);

    // Presenting the old (already rotated) refresh token must revoke the whole family
    await expect(auth.refresh(initial.refreshToken, {})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );

    // Even the newly rotated token in the same family must now be revoked
    const latestSession = sessionsByHash.get(TokenService.hashRefreshToken(rotated.refreshToken));
    expect(latestSession?.revokedAt).toBeInstanceOf(Date);
    await expect(auth.refresh(rotated.refreshToken, {})).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
  });

  it('issues guest sessions with kind=guest token', async () => {
    const { auth, tokens } = createHarness();
    const guest = await auth.createGuestSession({ displayName: 'Khách Mời' });
    expect(guest.guest.id).toMatch(/^guest_/);
    const payload = await tokens.verifyAccessToken(guest.guestToken);
    expect(payload).toEqual({
      sub: guest.guest.id,
      kind: 'guest',
      name: 'Khách Mời',
    });
  });
});
