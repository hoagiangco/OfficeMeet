import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  Param,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { RawBodyRequest } from '@nestjs/common';
import { SkipThrottle, Throttle } from '@nestjs/throttler';
import {
  joinMediaRoomSchema,
  roomIdParamSchema,
  type AccessTokenPayload,
  type ActiveMediaParticipantDto,
  type JoinMediaRoomInput,
  type MediaJoinResponse,
} from '@officemeet/shared';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AllowGuest } from '../auth/decorators/allow-guest.decorator.js';
import { CurrentAuth } from '../auth/decorators/current-auth.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  @UseGuards(JwtAuthGuard)
  @AllowGuest()
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  @Post('rooms/:roomId/join')
  @HttpCode(200)
  joinRoom(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
    @Body(new ZodValidationPipe(joinMediaRoomSchema)) body: JoinMediaRoomInput,
    @CurrentAuth() auth: AccessTokenPayload,
  ): Promise<MediaJoinResponse> {
    return this.media.joinRoom({
      roomId,
      auth,
      displayNameOverride: body.displayName,
    });
  }

  @UseGuards(JwtAuthGuard)
  @AllowGuest()
  @Get('rooms/:roomId/participants')
  listParticipants(
    @Param('roomId', new ZodValidationPipe(roomIdParamSchema)) roomId: string,
  ): ActiveMediaParticipantDto[] {
    return this.media.listParticipants(roomId);
  }

  @SkipThrottle()
  @Post('webhooks/livekit')
  @HttpCode(200)
  async handleLiveKitWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers('authorization') authorization: string | undefined,
  ) {
    const rawBody =
      req.rawBody?.toString('utf8') ??
      (typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));
    const result = await this.media.handleWebhook(rawBody, authorization);
    return { ok: true, processed: result.processed, type: result.event.type };
  }
}
