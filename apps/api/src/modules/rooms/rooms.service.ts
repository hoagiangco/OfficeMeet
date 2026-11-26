import { randomBytes } from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
  type OnModuleInit,
} from '@nestjs/common';
import type { Prisma, Room } from '@officemeet/database';
import {
  MeetingRole,
  type AccessTokenPayload,
  type ChatMessageDto,
  type CreateInviteInput,
  type CreateRoomInput,
  type LockRoomInput,
  type ModerateParticipantInput,
  type RequestRoomJoinInput,
  type RoomInviteDto,
  type RoomJoinOutcome,
  type RoomSummaryDto,
  type SendChatMessageInput,
  type TransferHostInput,
  type UpdateParticipantPermissionInput,
  type UpdateRoomInput,
  type WaitingDecisionInput,
  type WaitingParticipantDto,
} from '@officemeet/shared';
import { PasswordService } from '../auth/password.service.js';
import { MediaSessionRegistry } from '../media/media-session.registry.js';
import { MediaService, defaultPermissionsFor } from '../media/media.service.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { WaitingRoomService } from './waiting-room.service.js';

@Injectable()
export class RoomsService implements OnModuleInit {
  constructor(
    private readonly prisma: PrismaService,
    private readonly passwords: PasswordService,
    private readonly media: MediaService,
    private readonly registry: MediaSessionRegistry,
    private readonly waitingRoom: WaitingRoomService,
  ) {}

  onModuleInit(): void {
    this.registry.onHostAutoTransfer((evt) => {
      void this.handleHostAutoTransfer(evt.roomId, evt.previousHostIdentity, evt.newHostIdentity);
    });
  }

  async createRoom(ownerId: string, input: CreateRoomInput): Promise<RoomSummaryDto> {
    const code = input.code ?? this.generateRoomCode();
    const existing = await this.prisma.room.findUnique({ where: { code } });
    if (existing) {
      throw new ConflictException('Mã phòng họp này đã được sử dụng');
    }

    const passwordHash =
      input.password && input.password.length > 0
        ? await this.passwords.hash(input.password)
        : null;

    const room = await this.prisma.room.create({
      data: {
        code,
        name: input.name,
        ownerId,
        visibility: input.visibility,
        passwordHash,
        waitingRoomEnabled: input.waitingRoomEnabled,
        maxParticipants: input.maxParticipants,
        members: {
          create: {
            userId: ownerId,
            role: 'OWNER',
          },
        },
      },
    });
    return RoomsService.toSummary(room);
  }

  async listUserRooms(userId: string): Promise<RoomSummaryDto[]> {
    const rooms = await this.prisma.room.findMany({
      where: {
        OR: [{ ownerId: userId }, { members: { some: { userId } } }],
      },
      orderBy: { createdAt: 'desc' },
    });
    return rooms.map((room) => RoomsService.toSummary(room));
  }

  async getRoomByCode(code: string): Promise<RoomSummaryDto> {
    const room = await this.prisma.room.findUnique({ where: { code } });
    if (!room) throw new NotFoundException('Không tìm thấy phòng họp');
    return RoomsService.toSummary(room);
  }

  async updateRoom(
    code: string,
    actorUserId: string,
    input: UpdateRoomInput,
  ): Promise<RoomSummaryDto> {
    const room = await this.requireRoom(code);
    if (room.ownerId !== actorUserId) {
      throw new ForbiddenException('Chỉ chủ sở hữu mới có quyền chỉnh sửa cấu hình phòng họp');
    }

    let passwordHash: string | null | undefined;
    if (input.password === '') {
      passwordHash = null;
    } else if (typeof input.password === 'string' && input.password.length > 0) {
      passwordHash = await this.passwords.hash(input.password);
    }

    const updated = await this.prisma.room.update({
      where: { id: room.id },
      data: {
        name: input.name,
        visibility: input.visibility,
        passwordHash,
        waitingRoomEnabled: input.waitingRoomEnabled,
        isLocked: input.isLocked,
        maxParticipants: input.maxParticipants,
      },
    });
    return RoomsService.toSummary(updated);
  }

  async setRoomLock(
    code: string,
    actor: AccessTokenPayload,
    input: LockRoomInput,
  ): Promise<{ ok: boolean; isLocked: boolean }> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);
    const updated = await this.prisma.room.update({
      where: { id: room.id },
      data: { isLocked: input.locked },
    });

    const meeting = await this.findActiveMeeting(room.id);
    if (meeting) {
      await this.recordAudit(
        meeting.id,
        actor.sub,
        input.locked ? 'ROOM_LOCKED' : 'ROOM_UNLOCKED',
        {},
      );
    }
    return { ok: true, isLocked: updated.isLocked };
  }

  async muteParticipant(
    code: string,
    actor: AccessTokenPayload,
    input: ModerateParticipantInput,
  ): Promise<{ ok: boolean }> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);
    await this.media.muteParticipantAudio(room.code, input.targetIdentity).catch(() => undefined);

    const meeting = await this.findActiveMeeting(room.id);
    if (meeting) {
      await this.recordAudit(meeting.id, actor.sub, 'PARTICIPANT_MUTED_BY_HOST', {
        targetIdentity: input.targetIdentity,
      });
    }
    return { ok: true };
  }

  async kickParticipant(
    code: string,
    actor: AccessTokenPayload,
    input: ModerateParticipantInput,
  ): Promise<{ ok: boolean }> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);
    if (input.targetIdentity === actor.sub) {
      throw new BadRequestException('Bạn không thể tự mời mình ra khỏi phòng');
    }

    await this.media.removeParticipant(room.code, input.targetIdentity).catch(() => undefined);

    const meeting = await this.findActiveMeeting(room.id);
    if (meeting) {
      await this.prisma.participant.updateMany({
        where: { meetingId: meeting.id, identity: input.targetIdentity },
        data: { status: 'LEFT', leftAt: new Date() },
      });
      await this.recordAudit(meeting.id, actor.sub, 'PARTICIPANT_KICKED', {
        targetIdentity: input.targetIdentity,
      });
    }
    return { ok: true };
  }

  async listChatMessages(code: string, actor: AccessTokenPayload): Promise<ChatMessageDto[]> {
    const room = await this.requireRoom(code);
    const meeting = await this.findActiveMeeting(room.id);
    if (!meeting) return [];

    await this.assertJoinedMeetingParticipant(room, meeting.id, actor.sub);

    const messages = await this.prisma.chatMessage.findMany({
      where: { meetingId: meeting.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return messages.map((m) => ({
      id: m.id,
      senderIdentity: m.senderIdentity,
      senderName: m.senderName,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    }));
  }

  async sendChatMessage(
    code: string,
    actor: AccessTokenPayload,
    input: SendChatMessageInput,
  ): Promise<ChatMessageDto> {
    const room = await this.requireRoom(code);
    const meeting = await this.findActiveMeeting(room.id);
    if (!meeting) {
      throw new BadRequestException('Hiện không có phiên họp nào đang diễn ra trong phòng này');
    }

    await this.assertJoinedMeetingParticipant(room, meeting.id, actor.sub);

    const msg = await this.prisma.chatMessage.create({
      data: {
        meetingId: meeting.id,
        senderIdentity: actor.sub,
        senderName: actor.name,
        content: input.content,
      },
    });

    return {
      id: msg.id,
      senderIdentity: msg.senderIdentity,
      senderName: msg.senderName,
      content: msg.content,
      createdAt: msg.createdAt.toISOString(),
    };
  }

  async createInvite(
    code: string,
    actorUserId: string,
    input: CreateInviteInput,
  ): Promise<RoomInviteDto> {
    const room = await this.requireRoom(code);
    await this.assertRoomStaff(room, actorUserId);

    const inviteCode = randomBytes(9).toString('base64url');
    const expiresAt = input.expiresInHours
      ? new Date(Date.now() + input.expiresInHours * 3600 * 1000)
      : null;

    const invite = await this.prisma.roomInvite.create({
      data: {
        roomId: room.id,
        code: inviteCode,
        createdById: actorUserId,
        expiresAt,
        maxUses: input.maxUses ?? null,
      },
    });

    return {
      id: invite.id,
      code: invite.code,
      roomCode: room.code,
      expiresAt: invite.expiresAt?.toISOString() ?? null,
      maxUses: invite.maxUses,
      usedCount: invite.usedCount,
      createdAt: invite.createdAt.toISOString(),
    };
  }

  async requestJoin(
    code: string,
    auth: AccessTokenPayload,
    input: RequestRoomJoinInput,
  ): Promise<RoomJoinOutcome> {
    let room = await this.prisma.room.findUnique({
      where: { code },
      include: { members: true },
    });

    if (!room) {
      if (auth.kind !== 'user') {
        throw new NotFoundException('Phòng họp không tồn tại hoặc chưa được tạo');
      }
      await this.createRoom(auth.sub, {
        code,
        name: `Phòng ${code}`,
        visibility: 'PUBLIC',
        waitingRoomEnabled: true,
        maxParticipants: 50,
      });
      room = await this.prisma.room.findUnique({
        where: { code },
        include: { members: true },
      });
      if (!room) throw new NotFoundException('Không tìm thấy phòng họp');
    }

    const displayName = input.displayName?.trim() || auth.name;
    const memberRecord =
      auth.kind === 'user' ? room.members.find((m) => m.userId === auth.sub) : undefined;
    const isOwner = auth.kind === 'user' && room.ownerId === auth.sub;
    const isStaffMember =
      isOwner || memberRecord?.role === 'OWNER' || memberRecord?.role === 'MODERATOR';

    const activeParticipants = this.registry.listRoomParticipants(room.code);
    const alreadyInRoom = activeParticipants.some((p) => p.identity === auth.sub);

    // Block new entrants when the room is locked (except room owner/staff or reconnecting users)
    if (room.isLocked && !isStaffMember && !alreadyInRoom) {
      throw new ForbiddenException('Phòng họp đang tạm khóa, không nhận thêm người tham gia mới');
    }

    // Validate invite link if provided
    let validInvite = false;
    if (input.inviteCode) {
      const invite = await this.prisma.roomInvite.findUnique({
        where: { code: input.inviteCode },
      });
      if (
        !invite ||
        invite.roomId !== room.id ||
        invite.revokedAt ||
        (invite.expiresAt && invite.expiresAt <= new Date()) ||
        (invite.maxUses !== null && invite.usedCount >= invite.maxUses)
      ) {
        throw new ForbiddenException('Liên kết mời không hợp lệ hoặc đã hết hạn');
      }
      validInvite = true;
    }

    if (room.visibility === 'PRIVATE' && !isStaffMember && !memberRecord && !validInvite) {
      throw new ForbiddenException('Phòng họp nội bộ – vui lòng tham gia qua liên kết mời hợp lệ');
    }

    if (room.passwordHash && !isStaffMember && !validInvite) {
      const ok = await this.passwords.verify(room.passwordHash, input.password ?? '');
      if (!ok) {
        throw new UnauthorizedException('Mật khẩu phòng họp không đúng');
      }
    }

    if (!alreadyInRoom && activeParticipants.length >= room.maxParticipants) {
      throw new ForbiddenException(`Phòng họp đã đạt giới hạn tối đa ${room.maxParticipants} người tham gia`);
    }

    if (room.waitingRoomEnabled && !isStaffMember && !alreadyInRoom) {
      const existingStatus = this.waitingRoom.getStatus(room.code, auth.sub);
      if (existingStatus === 'REJECTED') {
        return {
          status: 'REJECTED',
          roomId: room.code,
          message: 'Yêu cầu tham gia cuộc họp của bạn đã bị từ chối.',
        };
      }
      if (!this.waitingRoom.consumeAdmission(room.code, auth.sub)) {
        this.waitingRoom.enqueue(room.code, {
          identity: auth.sub,
          displayName,
          isGuest: auth.kind === 'guest',
        });
        return {
          status: 'WAITING',
          roomId: room.code,
          roomName: room.name,
          identity: auth.sub,
          displayName,
          message: 'Đang chờ chủ phòng hoặc điều phối viên chấp nhận yêu cầu tham gia...',
        };
      }
    }

    if (validInvite && input.inviteCode) {
      await this.prisma.roomInvite.update({
        where: { code: input.inviteCode },
        data: { usedCount: { increment: 1 } },
      });
    }

    const role: MeetingRole = isOwner
      ? MeetingRole.Host
      : memberRecord?.role === 'MODERATOR'
        ? MeetingRole.Moderator
        : auth.kind === 'guest'
          ? MeetingRole.Guest
          : MeetingRole.Participant;

    let meeting = await this.prisma.meeting.findFirst({
      where: { roomId: room.id, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
    });

    if (!meeting) {
      meeting = await this.prisma.meeting.create({
        data: {
          roomId: room.id,
          hostUserId: isOwner ? auth.sub : room.ownerId,
          hostIdentity: isOwner ? auth.sub : room.ownerId,
          status: 'ACTIVE',
        },
      });
      await this.recordAudit(meeting.id, auth.sub, 'MEETING_STARTED', { roomCode: room.code });
    }

    const participantRecord = await this.prisma.participant.upsert({
      where: {
        meetingId_identity: {
          meetingId: meeting.id,
          identity: auth.sub,
        },
      },
      update: {
        displayName,
        role,
        status: 'JOINED',
        leftAt: null,
      },
      create: {
        meetingId: meeting.id,
        userId: auth.kind === 'user' ? auth.sub : null,
        identity: auth.sub,
        displayName,
        role,
        status: 'JOINED',
        canShareScreen: true,
      },
    });

    await this.recordAudit(meeting.id, auth.sub, 'PARTICIPANT_JOINED', {
      displayName,
      role,
    });

    const token = await this.media.createJoinToken({
      roomId: room.code,
      identity: auth.sub,
      displayName,
      role,
    });

    this.registry.recordJoin({
      roomId: room.code,
      identity: auth.sub,
      displayName,
      role,
    });

    return {
      status: 'JOINED',
      meetingId: meeting.id,
      roomId: room.code,
      roomName: room.name,
      isLocked: room.isLocked,
      serverUrl: this.media.clientUrl,
      token,
      identity: auth.sub,
      displayName,
      role,
      canShareScreen: participantRecord.canShareScreen,
    };
  }

  async listWaiting(code: string, actor: AccessTokenPayload): Promise<WaitingParticipantDto[]> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);
    return this.waitingRoom.listWaiting(room.code);
  }

  async decideWaiting(
    code: string,
    actor: AccessTokenPayload,
    input: WaitingDecisionInput,
  ): Promise<{ ok: boolean }> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);
    const updated = this.waitingRoom.decide(room.code, input.identity, input.action);
    if (!updated) {
      throw new NotFoundException('Không tìm thấy người này trong phòng chờ');
    }

    const meeting = await this.findActiveMeeting(room.id);
    if (meeting) {
      await this.recordAudit(
        meeting.id,
        actor.sub,
        input.action === 'ADMIT' ? 'WAITING_ADMITTED' : 'WAITING_REJECTED',
        { targetIdentity: input.identity },
      );
    }
    return { ok: true };
  }

  async updateParticipantPermission(
    code: string,
    actor: AccessTokenPayload,
    input: UpdateParticipantPermissionInput,
  ): Promise<{ ok: boolean }> {
    const room = await this.requireRoom(code);
    await this.assertMeetingHostOrModerator(room, actor.sub);

    const meeting = await this.findActiveMeeting(room.id);
    if (!meeting) throw new BadRequestException('Hiện không có phiên họp nào đang diễn ra');

    const target = await this.prisma.participant.findUnique({
      where: {
        meetingId_identity: {
          meetingId: meeting.id,
          identity: input.identity,
        },
      },
    });
    if (!target) throw new NotFoundException('Không tìm thấy người tham gia trong cuộc họp');

    const newRole = (input.role ?? target.role) as MeetingRole;
    const canShareScreen = input.canShareScreen ?? target.canShareScreen;

    await this.prisma.participant.update({
      where: { id: target.id },
      data: {
        role: newRole,
        canShareScreen,
      },
    });

    this.registry.setRole(room.code, input.identity, newRole);
    const basePerms = defaultPermissionsFor(newRole);
    await this.media
      .updatePermissions(room.code, input.identity, {
        ...basePerms,
        canShareScreen,
      })
      .catch(() => undefined);

    await this.recordAudit(meeting.id, actor.sub, 'PARTICIPANT_PERMISSION_UPDATED', {
      targetIdentity: input.identity,
      role: newRole,
      canShareScreen,
    });

    return { ok: true };
  }

  async transferHost(
    code: string,
    actor: AccessTokenPayload,
    input: TransferHostInput,
  ): Promise<{ ok: boolean; newHostIdentity: string }> {
    const room = await this.requireRoom(code);
    const meeting = await this.findActiveMeeting(room.id);
    if (!meeting) throw new BadRequestException('Hiện không có phiên họp nào đang diễn ra');

    if (meeting.hostIdentity !== actor.sub && room.ownerId !== actor.sub) {
      throw new ForbiddenException('Chỉ chủ phòng hiện tại mới có quyền chuyển vai trò chủ phòng');
    }
    if (input.targetIdentity === meeting.hostIdentity) {
      throw new BadRequestException('Người nhận quyền chủ phòng phải khác chủ phòng hiện tại');
    }

    const targetParticipant = await this.prisma.participant.findUnique({
      where: {
        meetingId_identity: {
          meetingId: meeting.id,
          identity: input.targetIdentity,
        },
      },
    });
    const inLiveRegistry = this.registry
      .listRoomParticipants(room.code)
      .some((p) => p.identity === input.targetIdentity);
    if ((!targetParticipant || targetParticipant.status !== 'JOINED') && !inLiveRegistry) {
      throw new NotFoundException('Không tìm thấy người nhận quyền chủ phòng trong cuộc họp');
    }

    await this.applyHostTransfer(
      room.code,
      meeting.id,
      meeting.hostIdentity,
      input.targetIdentity,
      'MANUAL',
    );
    return { ok: true, newHostIdentity: input.targetIdentity };
  }

  async endMeeting(code: string, actor: AccessTokenPayload): Promise<{ ok: boolean }> {
    const room = await this.requireRoom(code);
    const meeting = await this.findActiveMeeting(room.id);
    if (meeting && meeting.hostIdentity !== actor.sub && room.ownerId !== actor.sub) {
      throw new ForbiddenException('Chỉ chủ phòng mới có quyền kết thúc cuộc họp');
    }

    if (meeting) {
      await this.prisma.meeting.update({
        where: { id: meeting.id },
        data: { status: 'ENDED', endedAt: new Date() },
      });
      await this.prisma.participant.updateMany({
        where: { meetingId: meeting.id, leftAt: null },
        data: { status: 'LEFT', leftAt: new Date() },
      });
      await this.recordAudit(meeting.id, actor.sub, 'MEETING_ENDED', {});
    }

    this.waitingRoom.clearRoom(room.code);
    await this.media.endRoom(room.code).catch(() => undefined);
    return { ok: true };
  }

  private async handleHostAutoTransfer(
    roomCode: string,
    previousHostIdentity: string,
    newHostIdentity: string | null,
  ): Promise<void> {
    const room = await this.prisma.room.findUnique({ where: { code: roomCode } });
    if (!room) return;
    const meeting = await this.findActiveMeeting(room.id);
    if (!meeting) return;

    if (newHostIdentity) {
      await this.applyHostTransfer(
        roomCode,
        meeting.id,
        previousHostIdentity,
        newHostIdentity,
        'AUTO_GRACE_EXPIRED',
      );
    } else {
      await this.recordAudit(meeting.id, previousHostIdentity, 'HOST_DISCONNECTED_NO_COHOST', {});
    }
  }

  private async applyHostTransfer(
    roomCode: string,
    meetingId: string,
    previousHostIdentity: string,
    newHostIdentity: string,
    reason: 'MANUAL' | 'AUTO_GRACE_EXPIRED',
  ): Promise<void> {
    this.registry.setRole(roomCode, previousHostIdentity, MeetingRole.Moderator);
    this.registry.setRole(roomCode, newHostIdentity, MeetingRole.Host);

    await this.prisma.meeting.update({
      where: { id: meetingId },
      data: { hostIdentity: newHostIdentity },
    });

    await this.prisma.participant.updateMany({
      where: { meetingId, identity: previousHostIdentity },
      data: { role: 'MODERATOR' },
    });
    await this.prisma.participant.updateMany({
      where: { meetingId, identity: newHostIdentity },
      data: { role: 'HOST' },
    });

    await this.recordAudit(meetingId, previousHostIdentity, 'HOST_TRANSFERRED', {
      newHostIdentity,
      reason,
    });
  }

  private async requireRoom(code: string): Promise<Room> {
    const room = await this.prisma.room.findUnique({ where: { code } });
    if (!room) throw new NotFoundException('Không tìm thấy phòng họp');
    return room;
  }

  private findActiveMeeting(roomId: string) {
    return this.prisma.meeting.findFirst({
      where: { roomId, status: 'ACTIVE' },
      orderBy: { startedAt: 'desc' },
    });
  }

  private async assertRoomStaff(room: Room, userId: string): Promise<void> {
    if (room.ownerId === userId) return;
    const member = await this.prisma.roomMember.findUnique({
      where: { roomId_userId: { roomId: room.id, userId } },
    });
    if (!member || (member.role !== 'OWNER' && member.role !== 'MODERATOR')) {
      throw new ForbiddenException('Bạn không có quyền quản lý phòng họp này');
    }
  }

  private async assertMeetingHostOrModerator(room: Room, identity: string): Promise<void> {
    if (room.ownerId === identity) return;
    const active = this.registry
      .listRoomParticipants(room.code)
      .find((p) => p.identity === identity);
    if (active && (active.role === MeetingRole.Host || active.role === MeetingRole.Moderator)) {
      return;
    }
    const meeting = await this.findActiveMeeting(room.id);
    if (meeting?.hostIdentity === identity) return;
    throw new ForbiddenException('Chỉ chủ phòng hoặc điều phối viên mới được thực hiện thao tác này');
  }

  private async assertJoinedMeetingParticipant(
    room: Room,
    meetingId: string,
    identity: string,
  ): Promise<void> {
    if (room.ownerId === identity) return;
    const inRegistry = this.registry
      .listRoomParticipants(room.code)
      .some((p) => p.identity === identity);
    if (inRegistry) return;

    const participant = await this.prisma.participant.findUnique({
      where: {
        meetingId_identity: {
          meetingId,
          identity,
        },
      },
    });
    if (participant?.status === 'JOINED') return;
    throw new ForbiddenException(
      'Bạn cần được duyệt vào phòng họp trước khi xem hoặc gửi tin nhắn trò chuyện',
    );
  }

  private async recordAudit(
    meetingId: string,
    actorIdentity: string | null,
    type: string,
    payload: Prisma.InputJsonObject,
  ): Promise<void> {
    await this.prisma.meetingEvent.create({
      data: {
        meetingId,
        actorIdentity,
        type,
        payload,
      },
    });
  }

  private generateRoomCode(): string {
    const segment = () => randomBytes(2).toString('hex');
    return `phong-${segment()}-${segment()}`;
  }

  static toSummary(room: Room): RoomSummaryDto {
    return {
      id: room.id,
      code: room.code,
      name: room.name,
      ownerId: room.ownerId,
      visibility: room.visibility,
      hasPassword: Boolean(room.passwordHash),
      waitingRoomEnabled: room.waitingRoomEnabled,
      isLocked: room.isLocked,
      maxParticipants: room.maxParticipants,
      createdAt: room.createdAt.toISOString(),
    };
  }
}
