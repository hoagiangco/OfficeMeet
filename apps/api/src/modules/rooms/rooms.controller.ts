import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  createInviteSchema,
  createRoomSchema,
  lockRoomSchema,
  moderateParticipantSchema,
  requestRoomJoinSchema,
  roomIdParamSchema,
  sendChatMessageSchema,
  transferHostSchema,
  updateParticipantPermissionSchema,
  updateRoomSchema,
  waitingDecisionSchema,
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
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AllowGuest } from '../auth/decorators/allow-guest.decorator.js';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { RoomsService } from './rooms.service.js';

@Controller('rooms')
export class RoomsController {
  constructor(private readonly rooms: RoomsService) {}

  /** Architectural decision #4: only registered users can create rooms. */
  @UseGuards(JwtAuthGuard)
  @Throttle({ default: { limit: 15, ttl: 60_000 } })
  @Post()
  createRoom(
    @Body(new ZodValidationPipe(createRoomSchema)) body: CreateRoomInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<RoomSummaryDto> {
    return this.rooms.createRoom(auth.sub, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get()
  listMyRooms(@CurrentAuth() auth: AccessTokenPayload): Promise<RoomSummaryDto[]> {
    return this.rooms.listUserRooms(auth.sub);
  }

  @Get(':code')
  getRoom(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
  ): Promise<RoomSummaryDto> {
    return this.rooms.getRoomByCode(code);
  }

  @UseGuards(JwtAuthGuard)
  @Patch(':code')
  updateRoom(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(updateRoomSchema)) body: UpdateRoomInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<RoomSummaryDto> {
    return this.rooms.updateRoom(code, auth.sub, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/lock')
  @HttpCode(200)
  setRoomLock(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(lockRoomSchema)) body: LockRoomInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.setRoomLock(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/participants/mute')
  @HttpCode(200)
  muteParticipant(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(moderateParticipantSchema)) body: ModerateParticipantInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.muteParticipant(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/participants/kick')
  @HttpCode(200)
  kickParticipant(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(moderateParticipantSchema)) body: ModerateParticipantInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.kickParticipant(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @AllowGuest()
  @Get(':code/chat')
  listChatMessages(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<ChatMessageDto[]> {
    return this.rooms.listChatMessages(code, auth);
  }

  @UseGuards(JwtAuthGuard)
  @AllowGuest()
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @Post(':code/chat')
  sendChatMessage(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(sendChatMessageSchema)) body: SendChatMessageInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<ChatMessageDto> {
    return this.rooms.sendChatMessage(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/invites')
  createInvite(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(createInviteSchema)) body: CreateInviteInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<RoomInviteDto> {
    return this.rooms.createInvite(code, auth.sub, body);
  }

  @UseGuards(JwtAuthGuard)
  @AllowGuest()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Post(':code/join')
  @HttpCode(200)
  requestJoin(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(requestRoomJoinSchema)) body: RequestRoomJoinInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<RoomJoinOutcome> {
    return this.rooms.requestJoin(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Get(':code/waiting')
  listWaiting(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<WaitingParticipantDto[]> {
    return this.rooms.listWaiting(code, auth);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/waiting/decide')
  @HttpCode(200)
  decideWaiting(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(waitingDecisionSchema)) body: WaitingDecisionInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.decideWaiting(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/participants/permissions')
  @HttpCode(200)
  updateParticipantPermission(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(updateParticipantPermissionSchema))
    body: UpdateParticipantPermissionInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.updateParticipantPermission(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/transfer-host')
  @HttpCode(200)
  transferHost(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @Body(new ZodValidationPipe(transferHostSchema)) body: TransferHostInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.transferHost(code, auth, body);
  }

  @UseGuards(JwtAuthGuard)
  @Post(':code/end')
  @HttpCode(200)
  endMeeting(
    @Param('code', new ZodValidationPipe(roomIdParamSchema)) code: string,
    @CurrentAuth() auth: AccessTokenPayload,
  ) {
    return this.rooms.endMeeting(code, auth);
  }
}
