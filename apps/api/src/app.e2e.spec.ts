import type { AddressInfo } from 'node:net';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type {
  ChatMessage,
  Meeting,
  Participant,
  Room,
  RoomInvite,
  RoomMember,
  Session,
  User,
} from '@officemeet/database';
import { MeetingRole } from '@officemeet/shared';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { AuthModule } from './modules/auth/auth.module.js';
import { HealthModule } from './modules/health/health.module.js';
import {
  MEDIA_PROVIDER,
  type MediaProvider,
} from './modules/media/interfaces/media-provider.interface.js';
import { MediaModule } from './modules/media/media.module.js';
import { PrismaModule } from './modules/prisma/prisma.module.js';
import { PrismaService } from './modules/prisma/prisma.service.js';
import { RedisThrottlerStorage } from './modules/redis/redis-throttler.storage.js';
import { RoomsModule } from './modules/rooms/rooms.module.js';
import { UsersModule } from './modules/users/users.module.js';

function createInMemoryPrismaMock(): PrismaService {
  const users = new Map<string, User>();
  const sessions = new Map<string, Session>();
  const rooms = new Map<string, Room>();
  const roomMembers = new Map<string, RoomMember[]>();
  const invites = new Map<string, RoomInvite>();
  const meetings = new Map<string, Meeting>();
  const participants = new Map<string, Participant>();
  const chats: ChatMessage[] = [];

  return {
    $queryRaw: vi.fn().mockResolvedValue([{ '?column?': 1 }]),
    user: {
      findUnique: vi.fn(({ where }: { where: { id?: string; email?: string } }) => {
        if (where.id) return Promise.resolve(users.get(where.id) ?? null);
        if (where.email) {
          for (const u of users.values()) {
            if (u.email === where.email) return Promise.resolve(u);
          }
        }
        return Promise.resolve(null);
      }),
      create: vi.fn(({ data }: { data: { email: string; displayName: string; passwordHash: string } }) => {
        const user: User = {
          id: `00000000-0000-4000-8000-${String(users.size + 1).padStart(12, '0')}`,
          email: data.email,
          displayName: data.displayName,
          passwordHash: data.passwordHash,
          status: 'ACTIVE',
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        users.set(user.id, user);
        return Promise.resolve(user);
      }),
    },
    session: {
      create: vi.fn(({ data }: { data: Omit<Session, 'id' | 'createdAt' | 'revokedAt' | 'replacedById'> }) => {
        const record: Session = {
          id: `sess_${sessions.size + 1}`,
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
        sessions.set(record.tokenHash, record);
        return Promise.resolve(record);
      }),
      findUnique: vi.fn(({ where }: { where: { tokenHash: string } }) => {
        const s = sessions.get(where.tokenHash);
        if (!s) return Promise.resolve(null);
        const user = users.get(s.userId);
        return Promise.resolve(user ? { ...s, user } : null);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Session> }) => {
        for (const [hash, s] of sessions.entries()) {
          if (s.id === where.id) {
            const updated = { ...s, ...data };
            sessions.set(hash, updated);
            return Promise.resolve(updated);
          }
        }
        return Promise.resolve(null);
      }),
      updateMany: vi.fn(({ where, data }: { where: { familyId?: string; tokenHash?: string; revokedAt?: null }; data: Partial<Session> }) => {
        let count = 0;
        for (const [hash, s] of sessions.entries()) {
          const matchFamily = where.familyId ? s.familyId === where.familyId : true;
          const matchHash = where.tokenHash ? s.tokenHash === where.tokenHash : true;
          const matchRevoked = where.revokedAt === null ? s.revokedAt === null : true;
          if (matchFamily && matchHash && matchRevoked) {
            sessions.set(hash, { ...s, ...data });
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
    },
    room: {
      findUnique: vi.fn(({ where, include }: { where: { code?: string; id?: string }; include?: { members?: boolean } }) => {
        let found: Room | undefined;
        if (where.code) found = rooms.get(where.code);
        else if (where.id) found = Array.from(rooms.values()).find((r) => r.id === where.id);
        if (!found) return Promise.resolve(null);
        if (include?.members) {
          return Promise.resolve({
            ...found,
            members: roomMembers.get(found.id) ?? [],
          });
        }
        return Promise.resolve(found);
      }),
      findMany: vi.fn(() => Promise.resolve(Array.from(rooms.values()))),
      create: vi.fn(({ data }: { data: {
        code: string;
        name: string;
        ownerId: string;
        visibility: 'PUBLIC' | 'PRIVATE';
        passwordHash: string | null;
        waitingRoomEnabled: boolean;
        maxParticipants: number;
        members?: { create: { userId: string; role: 'OWNER' | 'MODERATOR' | 'MEMBER' } };
      } }) => {
        const room: Room = {
          id: `room_${rooms.size + 1}`,
          code: data.code,
          name: data.name,
          ownerId: data.ownerId,
          visibility: data.visibility,
          passwordHash: data.passwordHash,
          waitingRoomEnabled: data.waitingRoomEnabled,
          isLocked: false,
          maxParticipants: data.maxParticipants,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        rooms.set(room.code, room);
        if (data.members?.create) {
          roomMembers.set(room.id, [
            {
              id: `rm_${room.id}_1`,
              roomId: room.id,
              userId: data.members.create.userId,
              role: data.members.create.role,
              createdAt: new Date(),
            },
          ]);
        }
        return Promise.resolve(room);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Room> }) => {
        const existing = Array.from(rooms.values()).find((r) => r.id === where.id);
        if (!existing) throw new Error('Room not found');
        const updated: Room = {
          ...existing,
          ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
          updatedAt: new Date(),
        };
        rooms.set(updated.code, updated);
        return Promise.resolve(updated);
      }),
    },
    roomMember: {
      findUnique: vi.fn(({ where }: { where: { roomId_userId: { roomId: string; userId: string } } }) => {
        const list = roomMembers.get(where.roomId_userId.roomId) ?? [];
        return Promise.resolve(list.find((m) => m.userId === where.roomId_userId.userId) ?? null);
      }),
    },
    roomInvite: {
      create: vi.fn(({ data }: { data: Omit<RoomInvite, 'id' | 'usedCount' | 'revokedAt' | 'createdAt'> }) => {
        const inv: RoomInvite = {
          id: `inv_${invites.size + 1}`,
          roomId: data.roomId,
          code: data.code,
          createdById: data.createdById,
          expiresAt: data.expiresAt ?? null,
          maxUses: data.maxUses ?? null,
          usedCount: 0,
          revokedAt: null,
          createdAt: new Date(),
        };
        invites.set(inv.code, inv);
        return Promise.resolve(inv);
      }),
      findUnique: vi.fn(({ where }: { where: { code: string } }) =>
        Promise.resolve(invites.get(where.code) ?? null),
      ),
      update: vi.fn(({ where }: { where: { code: string } }) => {
        const inv = invites.get(where.code);
        if (!inv) throw new Error('Invite not found');
        const updated = { ...inv, usedCount: inv.usedCount + 1 };
        invites.set(where.code, updated);
        return Promise.resolve(updated);
      }),
    },
    meeting: {
      findFirst: vi.fn(({ where }: { where: { roomId: string; status: 'ACTIVE' | 'ENDED' } }) => {
        const found = Array.from(meetings.values()).find(
          (m) => m.roomId === where.roomId && m.status === where.status,
        );
        return Promise.resolve(found ?? null);
      }),
      create: vi.fn(({ data }: { data: { roomId: string; hostUserId: string; hostIdentity: string; status: 'ACTIVE' } }) => {
        const meeting: Meeting = {
          id: `mtg_${meetings.size + 1}`,
          roomId: data.roomId,
          hostUserId: data.hostUserId,
          hostIdentity: data.hostIdentity,
          status: data.status,
          startedAt: new Date(),
          endedAt: null,
        };
        meetings.set(meeting.id, meeting);
        return Promise.resolve(meeting);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Meeting> }) => {
        const existing = meetings.get(where.id);
        if (!existing) throw new Error('Meeting not found');
        const updated = { ...existing, ...data };
        meetings.set(where.id, updated);
        return Promise.resolve(updated);
      }),
    },
    participant: {
      upsert: vi.fn(({ where, create, update }: {
        where: { meetingId_identity: { meetingId: string; identity: string } };
        create: Omit<Participant, 'id' | 'joinedAt' | 'leftAt'>;
        update: Partial<Participant>;
      }) => {
        const key = `${where.meetingId_identity.meetingId}:${where.meetingId_identity.identity}`;
        const existing = participants.get(key);
        const record: Participant = existing
          ? { ...existing, ...update }
          : {
              id: `part_${participants.size + 1}`,
              ...create,
              joinedAt: new Date(),
              leftAt: null,
            };
        participants.set(key, record);
        return Promise.resolve(record);
      }),
      findUnique: vi.fn(({ where }: { where: { meetingId_identity: { meetingId: string; identity: string } } }) => {
        const key = `${where.meetingId_identity.meetingId}:${where.meetingId_identity.identity}`;
        return Promise.resolve(participants.get(key) ?? null);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Participant> }) => {
        for (const [k, p] of participants.entries()) {
          if (p.id === where.id) {
            const updated = { ...p, ...data };
            participants.set(k, updated);
            return Promise.resolve(updated);
          }
        }
        return Promise.resolve(null);
      }),
      updateMany: vi.fn(({ where, data }: { where: { meetingId: string; identity?: string }; data: Partial<Participant> }) => {
        let count = 0;
        for (const [k, p] of participants.entries()) {
          if (p.meetingId === where.meetingId && (!where.identity || p.identity === where.identity)) {
            participants.set(k, { ...p, ...data });
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
    },
    meetingEvent: {
      create: vi.fn(({ data }: { data: { meetingId: string; actorIdentity: string | null; type: string } }) =>
        Promise.resolve({ id: 'evt_1', ...data, createdAt: new Date() }),
      ),
    },
    chatMessage: {
      findMany: vi.fn(({ where }: { where: { meetingId: string } }) =>
        Promise.resolve(chats.filter((c) => c.meetingId === where.meetingId)),
      ),
      create: vi.fn(({ data }: { data: Omit<ChatMessage, 'id' | 'createdAt'> }) => {
        const msg: ChatMessage = {
          id: `chat_${chats.length + 1}`,
          ...data,
          createdAt: new Date(),
        };
        chats.push(msg);
        return Promise.resolve(msg);
      }),
    },
  } as unknown as PrismaService;
}

describe('OfficeMeet API – End-to-End HTTP Security & Meeting Lifecycle', () => {
  let app: NestExpressApplication;
  let baseUrl: string;

  beforeAll(async () => {
    const prismaMock = createInMemoryPrismaMock();
    const mediaProviderMock: MediaProvider = {
      clientUrl: 'ws://localhost:7880',
      createRoom: vi.fn().mockResolvedValue(undefined),
      createJoinToken: vi.fn(({ roomId, identity, role }) =>
        Promise.resolve(`e2e_lk_token_${roomId}_${identity}_${role}`),
      ),
      listParticipants: vi.fn().mockResolvedValue([]),
      updatePermissions: vi.fn().mockResolvedValue(undefined),
      muteParticipantAudio: vi.fn().mockResolvedValue(undefined),
      removeParticipant: vi.fn().mockResolvedValue(undefined),
      endRoom: vi.fn().mockResolvedValue(undefined),
      verifyWebhook: vi.fn((rawBody: string) => {
        const body = JSON.parse(rawBody) as { id: string; event: 'participant_joined'; room: string; identity: string };
        return Promise.resolve({
          id: body.id,
          type: body.event,
          createdAt: new Date(),
          roomId: body.room,
          participant: { identity: body.identity, displayName: 'Webhook User' },
        });
      }),
    };

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
          load: [
            () => ({
              NODE_ENV: 'test',
              API_PORT: 0,
              WEB_ORIGIN: 'http://localhost:3000',
              DATABASE_URL: 'postgresql://test:test@localhost:5433/officemeet',
              REDIS_URL: 'redis://localhost:6379',
              JWT_ACCESS_SECRET: 'e2e_super_secret_access_key_minimum_32_chars',
              JWT_ACCESS_TTL_SECONDS: 900,
              JWT_REFRESH_TTL_DAYS: 30,
              GUEST_TOKEN_TTL_SECONDS: 14_400,
              LIVEKIT_URL: 'ws://localhost:7880',
              LIVEKIT_API_KEY: 'devkey',
              LIVEKIT_API_SECRET: 'e2e_livekit_secret_key_minimum_32_characters',
            }),
          ],
        }),
        ThrottlerModule.forRoot({
          throttlers: [{ ttl: 60_000, limit: 200 }],
          storage: new RedisThrottlerStorage(undefined),
        }),
        PrismaModule,
        HealthModule,
        UsersModule,
        AuthModule,
        MediaModule,
        RoomsModule,
      ],
      providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .overrideProvider(MEDIA_PROVIDER)
      .useValue(mediaProviderMock)
      .compile();

    app = moduleRef.createNestApplication<NestExpressApplication>({ rawBody: true });
    app.setGlobalPrefix('api');
    app.useBodyParser('json', {
      type: ['application/json', 'application/webhook+json'],
    });
    app.use(helmet());
    app.use(cookieParser());
    await app.init();
    await app.listen(0, '127.0.0.1');

    const address = app.getHttpServer().address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}/api`;
  });

  afterAll(async () => {
    await app.close();
  });

  it('serves health check and Prometheus metrics exposition format', async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string; database: string };
    expect(healthJson.status).toBe('ok');
    expect(healthJson.database).toBe('up');

    const metricsRes = await fetch(`${baseUrl}/health/metrics`);
    expect(metricsRes.status).toBe(200);
    const metricsText = await metricsRes.text();
    expect(metricsText).toContain('officemeet_up 1');
    expect(metricsText).toContain('officemeet_db_up 1');
  });

  it('registers host, rotates httpOnly refresh cookie, and detects token reuse over HTTP', async () => {
    const regRes = await fetch(`${baseUrl}/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'e2e-host@congty.vn',
        password: 'StrongPassword123!',
        displayName: 'Trưởng Phòng E2E',
      }),
    });
    expect(regRes.status).toBe(201);
    const setCookie1 = regRes.headers.get('set-cookie') ?? '';
    expect(setCookie1).toContain('om_refresh=');
    expect(setCookie1).toContain('HttpOnly');
    const cookiePair1 = setCookie1.split(';')[0] ?? '';

    // Rotate refresh token once
    const refreshRes1 = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { cookie: cookiePair1 },
    });
    expect(refreshRes1.status).toBe(200);
    const setCookie2 = refreshRes1.headers.get('set-cookie') ?? '';
    const cookiePair2 = setCookie2.split(';')[0] ?? '';
    expect(cookiePair2).not.toBe(cookiePair1);

    // Reusing the old cookiePair1 must return 401 and revoke cookiePair2's family
    const reuseRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { cookie: cookiePair1 },
    });
    expect(reuseRes.status).toBe(401);

    const revokedFamilyRes = await fetch(`${baseUrl}/auth/refresh`, {
      method: 'POST',
      headers: { cookie: cookiePair2 },
    });
    expect(revokedFamilyRes.status).toBe(401);
  });

  it('enforces full meeting lifecycle, waiting room, password, chat isolation, and blocks guest privilege escalation', async () => {
    // 1. Login Host
    const loginRes = await fetch(`${baseUrl}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({
        email: 'e2e-host@congty.vn',
        password: 'StrongPassword123!',
      }),
    });
    expect(loginRes.status).toBe(200);
    const { accessToken: hostToken } = (await loginRes.json()) as { accessToken: string };

    // 2. Create Guest Session
    const guestRes = await fetch(`${baseUrl}/auth/guest`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ displayName: 'Khách Đối Tác' }),
    });
    expect(guestRes.status).toBe(200);
    const { guestToken } = (await guestRes.json()) as { guestToken: string };

    // 3. Guest must NOT be able to create a room (403) or use removed media bypass endpoint (404)
    const guestCreateRoom = await fetch(`${baseUrl}/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ name: 'Phòng Trái Phép' }),
    });
    expect(guestCreateRoom.status).toBe(403);

    const removedMediaBypass = await fetch(`${baseUrl}/media/rooms/e2e-phong-hop/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(removedMediaBypass.status).toBe(404);

    // 4. Host creates password-protected room with waiting room enabled
    const createRoomRes = await fetch(`${baseUrl}/rooms`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({
        code: 'e2e-phong-hop',
        name: 'Phòng Họp Chiến Lược',
        visibility: 'PUBLIC',
        password: 'matkhau-phong',
        waitingRoomEnabled: true,
        maxParticipants: 10,
      }),
    });
    expect(createRoomRes.status).toBe(201);

    // 5. Host joins room immediately as HOST
    const hostJoinRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({}),
    });
    expect(hostJoinRes.status).toBe(200);
    const hostJoinBody = (await hostJoinRes.json()) as { status: string; role: string };
    expect(hostJoinBody.status).toBe('JOINED');
    expect(hostJoinBody.role).toBe(MeetingRole.Host);

    // 6. Guest fails with 401 when password is wrong, then enters WAITING with correct password
    const wrongPassRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ password: 'sai-mat-khau' }),
    });
    expect(wrongPassRes.status).toBe(401);

    const waitingRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ password: 'matkhau-phong' }),
    });
    expect(waitingRes.status).toBe(200);
    const waitingBody = (await waitingRes.json()) as { status: string; identity: string };
    expect(waitingBody.status).toBe('WAITING');

    // 7. Waiting guest cannot read/send chat or self-approve in waiting room (403)
    const waitingChatRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/chat`, {
      headers: { authorization: `Bearer ${guestToken}` },
    });
    expect(waitingChatRes.status).toBe(403);

    const guestSelfAdmit = await fetch(`${baseUrl}/rooms/e2e-phong-hop/waiting/decide`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ identity: waitingBody.identity, action: 'ADMIT' }),
    });
    expect(guestSelfAdmit.status).toBe(403);

    // 8. Host admits waiting guest
    const decideRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/waiting/decide`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${hostToken}`,
      },
      body: JSON.stringify({ identity: waitingBody.identity, action: 'ADMIT' }),
    });
    expect(decideRes.status).toBe(200);

    // 9. Admitted guest re-requests join and receives LiveKit token
    const admittedRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/join`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ password: 'matkhau-phong' }),
    });
    expect(admittedRes.status).toBe(200);
    const admittedBody = (await admittedRes.json()) as {
      status: string;
      role: string;
      token: string;
    };
    expect(admittedBody.status).toBe('JOINED');
    expect(admittedBody.role).toBe(MeetingRole.Guest);
    expect(admittedBody.token).toContain('e2e_lk_token_e2e-phong-hop');

    // 10. Joined guest sends and reads chat message
    const sendChatRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/chat`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${guestToken}`,
      },
      body: JSON.stringify({ content: 'Xin chào mọi người trong phòng họp!' }),
    });
    expect(sendChatRes.status).toBe(201);

    const listChatRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/chat`, {
      headers: { authorization: `Bearer ${hostToken}` },
    });
    expect(listChatRes.status).toBe(200);
    const chatList = (await listChatRes.json()) as Array<{ content: string }>;
    expect(chatList).toHaveLength(1);
    expect(chatList[0]?.content).toBe('Xin chào mọi người trong phòng họp!');

    // 11. LiveKit webhook endpoint processes application/webhook+json idempotently
    const webhookPayload = JSON.stringify({
      id: 'evt_webhook_e2e_1',
      event: 'participant_joined',
      room: 'e2e-phong-hop',
      identity: waitingBody.identity,
    });
    const wh1 = await fetch(`${baseUrl}/media/webhooks/livekit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/webhook+json',
        authorization: 'Bearer signed-webhook-jwt',
      },
      body: webhookPayload,
    });
    expect(wh1.status).toBe(200);
    await expect(wh1.json()).resolves.toEqual({
      ok: true,
      processed: true,
      type: 'participant_joined',
    });

    const wh2 = await fetch(`${baseUrl}/media/webhooks/livekit`, {
      method: 'POST',
      headers: {
        'content-type': 'application/webhook+json',
        authorization: 'Bearer signed-webhook-jwt',
      },
      body: webhookPayload,
    });
    expect(wh2.status).toBe(200);
    await expect(wh2.json()).resolves.toEqual({
      ok: true,
      processed: false,
      type: 'participant_joined',
    });

    // 12. Host ends meeting
    const endRes = await fetch(`${baseUrl}/rooms/e2e-phong-hop/end`, {
      method: 'POST',
      headers: { authorization: `Bearer ${hostToken}` },
    });
    expect(endRes.status).toBe(200);
  });
});
