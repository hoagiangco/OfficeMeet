import {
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
import { SkipThrottle } from '@nestjs/throttler';
import {
  roomIdParamSchema,
  type ActiveMediaParticipantDto,
} from '@officemeet/shared';
import type { Request } from 'express';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe.js';
import { AllowGuest } from '../auth/decorators/allow-guest.decorator.js';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard.js';
import { MediaService } from './media.service.js';

@Controller('media')
export class MediaController {
  constructor(private readonly media: MediaService) {}

  /**
   * Note: Issuing LiveKit join tokens is intentionally restricted to
   * `POST /api/rooms/:code/join` (RoomsController) so that room password,
   * lock state, invite link, capacity limit, and waiting room policies
   * can never be bypassed.
   */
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
