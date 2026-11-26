import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  ChatMessage,
  Meeting,
  Participant,
  Room,
  RoomInvite,
  RoomMember,
} from '@officemeet/database';
import { MeetingRole, type AccessTokenPayload } from '@officemeet/shared';
import type { PasswordService } from '../auth/password.service.js';
import { MediaSessionRegistry } from '../media/media-session.registry.js';
import type { MediaService } from '../media/media.service.js';
import type { PrismaService } from '../prisma/prisma.service.js';
import { RoomsService } from './rooms.service.js';
import { WaitingRoomService } from './waiting-room.service.js';

function createRoomsHarness() {
  const roomsByCode = new Map<string, Room>();
  const membersByRoom = new Map<string, RoomMember[]>();
  const invitesByCode = new Map<string, RoomInvite>();
  const meetingsById = new Map<string, Meeting>();
  const participantsByKey = new Map<string, Participant>();
  const chatMessages: ChatMessage[] = [];
  const auditEvents: Array<{ meetingId: string; type: string; actorIdentity: string | null }> = [];

  const prisma = {
    room: {
      findUnique: vi.fn(({ where, include }: { where: { code?: string; id?: string }; include?: { members?: boolean } }) => {
        let found: Room | undefined;
        if (where.code) {
          found = roomsByCode.get(where.code);
        } else if (where.id) {
          found = Array.from(roomsByCode.values()).find((r) => r.id === where.id);
        }
        if (!found) return Promise.resolve(null);
        if (include?.members) {
          return Promise.resolve({
            ...found,
            members: membersByRoom.get(found.id) ?? [],
          });
        }
        return Promise.resolve(found);
      }),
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
          id: `room_${roomsByCode.size + 1}`,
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
        roomsByCode.set(room.code, room);
        if (data.members?.create) {
          membersByRoom.set(room.id, [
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
        const existing = Array.from(roomsByCode.values()).find((r) => r.id === where.id);
        if (!existing) throw new Error('Room not found');
        const updated: Room = {
          ...existing,
          ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
          updatedAt: new Date(),
        };
        roomsByCode.set(updated.code, updated);
        return Promise.resolve(updated);
      }),
    },
    roomMember: {
      findUnique: vi.fn(({ where }: { where: { roomId_userId: { roomId: string; userId: string } } }) => {
        const list = membersByRoom.get(where.roomId_userId.roomId) ?? [];
        return Promise.resolve(list.find((m) => m.userId === where.roomId_userId.userId) ?? null);
      }),
    },
    roomInvite: {
      create: vi.fn(({ data }: { data: Omit<RoomInvite, 'id' | 'usedCount' | 'revokedAt' | 'createdAt'> }) => {
        const invite: RoomInvite = {
          id: `inv_${invitesByCode.size + 1}`,
          roomId: data.roomId,
          code: data.code,
          createdById: data.createdById,
          expiresAt: data.expiresAt ?? null,
          maxUses: data.maxUses ?? null,
          usedCount: 0,
          revokedAt: null,
          createdAt: new Date(),
        };
        invitesByCode.set(invite.code, invite);
        return Promise.resolve(invite);
      }),
      findUnique: vi.fn(({ where }: { where: { code: string } }) =>
        Promise.resolve(invitesByCode.get(where.code) ?? null),
      ),
      update: vi.fn(({ where }: { where: { code: string } }) => {
        const inv = invitesByCode.get(where.code);
        if (!inv) throw new Error('Invite not found');
        const updated = { ...inv, usedCount: inv.usedCount + 1 };
        invitesByCode.set(where.code, updated);
        return Promise.resolve(updated);
      }),
    },
    meeting: {
      findFirst: vi.fn(({ where }: { where: { roomId: string; status: 'ACTIVE' | 'ENDED' } }) => {
        const found = Array.from(meetingsById.values()).find(
          (m) => m.roomId === where.roomId && m.status === where.status,
        );
        return Promise.resolve(found ?? null);
      }),
      create: vi.fn(({ data }: { data: { roomId: string; hostUserId: string; hostIdentity: string; status: 'ACTIVE' } }) => {
        const meeting: Meeting = {
          id: `mtg_${meetingsById.size + 1}`,
          roomId: data.roomId,
          hostUserId: data.hostUserId,
          hostIdentity: data.hostIdentity,
          status: data.status,
          startedAt: new Date(),
          endedAt: null,
        };
        meetingsById.set(meeting.id, meeting);
        return Promise.resolve(meeting);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Meeting> }) => {
        const existing = meetingsById.get(where.id);
        if (!existing) throw new Error('Meeting not found');
        const updated = { ...existing, ...data };
        meetingsById.set(where.id, updated);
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
        const existing = participantsByKey.get(key);
        const record: Participant = existing
          ? { ...existing, ...update }
          : {
              id: `part_${participantsByKey.size + 1}`,
              ...create,
              joinedAt: new Date(),
              leftAt: null,
            };
        participantsByKey.set(key, record);
        return Promise.resolve(record);
      }),
      findUnique: vi.fn(({ where }: { where: { meetingId_identity: { meetingId: string; identity: string } } }) => {
        const key = `${where.meetingId_identity.meetingId}:${where.meetingId_identity.identity}`;
        return Promise.resolve(participantsByKey.get(key) ?? null);
      }),
      update: vi.fn(({ where, data }: { where: { id: string }; data: Partial<Participant> }) => {
        for (const [k, p] of participantsByKey.entries()) {
          if (p.id === where.id) {
            const updated = { ...p, ...data };
            participantsByKey.set(k, updated);
            return Promise.resolve(updated);
          }
        }
        return Promise.resolve(null);
      }),
      updateMany: vi.fn(({ where, data }: { where: { meetingId: string; identity?: string; leftAt?: null }; data: Partial<Participant> }) => {
        let count = 0;
        for (const [k, p] of participantsByKey.entries()) {
          if (
            p.meetingId === where.meetingId &&
            (!where.identity || p.identity === where.identity)
          ) {
            participantsByKey.set(k, { ...p, ...data });
            count += 1;
          }
        }
        return Promise.resolve({ count });
      }),
    },
    meetingEvent: {
      create: vi.fn(({ data }: { data: { meetingId: string; actorIdentity: string | null; type: string } }) => {
        auditEvents.push({
          meetingId: data.meetingId,
          actorIdentity: data.actorIdentity,
          type: data.type,
        });
        return Promise.resolve({ id: `evt_${auditEvents.length}`, ...data, createdAt: new Date() });
      }),
    },
    chatMessage: {
      findMany: vi.fn(({ where }: { where: { meetingId: string } }) =>
        Promise.resolve(chatMessages.filter((m) => m.meetingId === where.meetingId)),
      ),
      create: vi.fn(({ data }: { data: Omit<ChatMessage, 'id' | 'createdAt'> }) => {
        const msg: ChatMessage = {
          id: `msg_${chatMessages.length + 1}`,
          ...data,
          createdAt: new Date(),
        };
        chatMessages.push(msg);
        return Promise.resolve(msg);
      }),
    },
  } as unknown as PrismaService;

  const passwords = {
    hash: vi.fn((plain: string) => Promise.resolve(`hash:${plain}`)),
    verify: vi.fn((hash: string | null | undefined, plain: string) =>
      Promise.resolve(Boolean(hash && hash === `hash:${plain}`)),
    ),
  } as unknown as PasswordService;

  const registry = new MediaSessionRegistry();
  const waitingRoom = new WaitingRoomService();

  const media = {
    clientUrl: 'ws://localhost:7880',
    createJoinToken: vi.fn(({ roomId, identity, role }: { roomId: string; identity: string; role: string }) =>
      Promise.resolve(`lk_jwt_${roomId}_${identity}_${role}`),
    ),
    updatePermissions: vi.fn().mockResolvedValue(undefined),
    muteParticipantAudio: vi.fn().mockResolvedValue(undefined),
    removeParticipant: vi.fn((roomId: string, identity: string) => {
      registry.evictParticipant(roomId, identity);
      return Promise.resolve();
    }),
    endRoom: vi.fn((roomId: string) => {
      registry.clearRoom(roomId);
      return Promise.resolve();
    }),
  } as unknown as MediaService;

  const service = new RoomsService(prisma, passwords, media, registry, waitingRoom);
  service.onModuleInit();

  return { service, registry, waitingRoom, media, auditEvents, invitesByCode };
}

const hostAuth: AccessTokenPayload = { sub: 'user_host', kind: 'user', name: 'Chủ Phòng' };
const memberAuth: AccessTokenPayload = { sub: 'user_2', kind: 'user', name: 'Thành Viên' };
const guestAuth: AccessTokenPayload = { sub: 'guest_1', kind: 'guest', name: 'Khách A' };

describe('RoomsService (MVP business & security rules)', () => {
  it('blocks guests from auto-creating a non-existent room (decision #4)', async () => {
    const { service } = createRoomsHarness();
    await expect(service.requestJoin('phong-chua-tao', guestAuth, {})).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('enforces Waiting Room Option B (waiting -> host admits -> guest joins) and blocks unadmitted chat', async () => {
    const { service } = createRoomsHarness();
    await service.createRoom(hostAuth.sub, {
      code: 'hop-sprint',
      name: 'Họp Sprint',
      visibility: 'PUBLIC',
      waitingRoomEnabled: true,
      maxParticipants: 10,
    });

    const hostJoin = await service.requestJoin('hop-sprint', hostAuth, {});
    expect(hostJoin.status).toBe('JOINED');
    if (hostJoin.status === 'JOINED') {
      expect(hostJoin.role).toBe(MeetingRole.Host);
    }

    // Guest tries to join -> placed in WAITING queue
    const guestFirst = await service.requestJoin('hop-sprint', guestAuth, {});
    expect(guestFirst.status).toBe('WAITING');

    // While waiting, guest must NOT be able to read or send chat messages
    await expect(service.listChatMessages('hop-sprint', guestAuth)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    await expect(
      service.sendChatMessage('hop-sprint', guestAuth, { content: 'Xin chào' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Non-host cannot view or decide waiting queue
    await expect(service.listWaiting('hop-sprint', guestAuth)).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // Host views waiting queue and admits guest
    const queue = await service.listWaiting('hop-sprint', hostAuth);
    expect(queue).toHaveLength(1);
    expect(queue[0]?.identity).toBe(guestAuth.sub);

    await service.decideWaiting('hop-sprint', hostAuth, {
      identity: guestAuth.sub,
      action: 'ADMIT',
    });

    // Guest polls join again -> now receives LiveKit token
    const guestSecond = await service.requestJoin('hop-sprint', guestAuth, {});
    expect(guestSecond.status).toBe('JOINED');
    if (guestSecond.status === 'JOINED') {
      expect(guestSecond.role).toBe(MeetingRole.Guest);
      expect(guestSecond.token).toContain('lk_jwt_hop-sprint_guest_1');
    }

    // Joined guest can now use chat
    const sent = await service.sendChatMessage('hop-sprint', guestAuth, {
      content: 'Cảm ơn chủ phòng!',
    });
    expect(sent.content).toBe('Cảm ơn chủ phòng!');
    await expect(service.listChatMessages('hop-sprint', guestAuth)).resolves.toHaveLength(1);
  });

  it('enforces room password, invite link bypass & maxUses, room lock, and maxParticipants', async () => {
    const { service } = createRoomsHarness();
    await service.createRoom(hostAuth.sub, {
      code: 'hop-kin',
      name: 'Họp Kín',
      visibility: 'PRIVATE',
      password: 'secret-password',
      waitingRoomEnabled: false,
      maxParticipants: 2,
    });

    // Owner joins first
    await service.requestJoin('hop-kin', hostAuth, {});

    // Private room blocks user without invite
    await expect(service.requestJoin('hop-kin', guestAuth, {})).rejects.toBeInstanceOf(
      ForbiddenException,
    );

    // Create 1-use invite link
    const invite = await service.createInvite('hop-kin', hostAuth.sub, {
      expiresInHours: 1,
      maxUses: 1,
    });

    // When room is locked, even valid invite cannot enter
    await service.setRoomLock('hop-kin', hostAuth, { locked: true });
    await expect(
      service.requestJoin('hop-kin', guestAuth, { inviteCode: invite.code }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Unlock room -> guest joins using the 1-use invite (bypasses password & private check)
    await service.setRoomLock('hop-kin', hostAuth, { locked: false });
    const joinedGuest = await service.requestJoin('hop-kin', guestAuth, {
      inviteCode: invite.code,
    });
    expect(joinedGuest.status).toBe('JOINED');

    // Invite is now exhausted (maxUses = 1)
    await expect(
      service.requestJoin('hop-kin', memberAuth, { inviteCode: invite.code }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Room is also at capacity (2/2) -> make room PUBLIC and test maxParticipants limit
    await service.updateRoom('hop-kin', hostAuth.sub, { visibility: 'PUBLIC' });
    await expect(
      service.requestJoin('hop-kin', memberAuth, { password: 'secret-password' }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // Wrong password on public password-protected room after freeing 1 slot
    await service.kickParticipant('hop-kin', hostAuth, { targetIdentity: guestAuth.sub });
    await expect(
      service.requestJoin('hop-kin', memberAuth, { password: 'wrong' }),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    const joinedMember = await service.requestJoin('hop-kin', memberAuth, {
      password: 'secret-password',
    });
    expect(joinedMember.status).toBe('JOINED');
  });

  it('prevents privilege escalation and supports manual & automatic host transfer', async () => {
    vi.useFakeTimers();
    const { service, registry, auditEvents } = createRoomsHarness();
    registry.setDisconnectGraceMs(60_000);

    await service.createRoom(hostAuth.sub, {
      code: 'hop-ban',
      name: 'Họp Ban',
      visibility: 'PUBLIC',
      waitingRoomEnabled: false,
      maxParticipants: 10,
    });

    await service.requestJoin('hop-ban', hostAuth, {});
    await service.requestJoin('hop-ban', memberAuth, {});

    // Regular participant cannot promote themselves or kick host
    await expect(
      service.updateParticipantPermission('hop-ban', memberAuth, {
        identity: memberAuth.sub,
        role: MeetingRole.Moderator,
      }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.kickParticipant('hop-ban', memberAuth, { targetIdentity: hostAuth.sub }),
    ).rejects.toBeInstanceOf(ForbiddenException);
    await expect(
      service.kickParticipant('hop-ban', hostAuth, { targetIdentity: hostAuth.sub }),
    ).rejects.toBeInstanceOf(BadRequestException);

    // Host cannot transfer host to themselves or to an unknown identity
    await expect(
      service.transferHost('hop-ban', hostAuth, { targetIdentity: hostAuth.sub }),
    ).rejects.toBeInstanceOf(BadRequestException);
    await expect(
      service.transferHost('hop-ban', hostAuth, { targetIdentity: 'unknown_user' }),
    ).rejects.toBeInstanceOf(NotFoundException);

    // Host promotes memberAuth to Moderator
    await service.updateParticipantPermission('hop-ban', hostAuth, {
      identity: memberAuth.sub,
      role: MeetingRole.Moderator,
    });

    // Simulate Host disconnecting and grace period expiring -> auto-transfer to Moderator
    registry.recordDisconnect('hop-ban', hostAuth.sub);
    vi.advanceTimersByTime(61_000);
    await vi.runAllTimersAsync();

    expect(auditEvents.some((e) => e.type === 'HOST_TRANSFERRED')).toBe(true);

    registry.onModuleDestroy();
    vi.useRealTimers();
  });
});
