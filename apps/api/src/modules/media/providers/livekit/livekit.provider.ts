import { Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { MeetingRole } from '@officemeet/shared';
import {
  AccessToken,
  RoomServiceClient,
  TrackSource,
  WebhookReceiver,
} from 'livekit-server-sdk';
import type { Env } from '../../../../config/env.js';
import type {
  CreateJoinTokenInput,
  CreateRoomOptions,
  MediaParticipantSnapshot,
  MediaPermissions,
  MediaProvider,
  MediaWebhookEvent,
  MediaWebhookEventType,
} from '../../interfaces/media-provider.interface.js';

const DEFAULT_TOKEN_TTL_SECONDS = 10 * 60;

/** LiveKit self-hosted implementation of MediaProvider. */
@Injectable()
export class LiveKitProvider implements MediaProvider {
  readonly clientUrl: string;
  private readonly apiKey: string;
  private readonly apiSecret: string;
  private readonly rooms: RoomServiceClient;
  private readonly webhooks: WebhookReceiver;

  constructor(config: ConfigService<Env, true>) {
    this.clientUrl = config.get('LIVEKIT_URL', { infer: true });
    this.apiKey = config.get('LIVEKIT_API_KEY', { infer: true });
    this.apiSecret = config.get('LIVEKIT_API_SECRET', { infer: true });
    // Server API uses HTTP(S); clients use WS(S) on the same host.
    this.rooms = new RoomServiceClient(
      this.clientUrl.replace(/^ws/, 'http'),
      this.apiKey,
      this.apiSecret,
    );
    this.webhooks = new WebhookReceiver(this.apiKey, this.apiSecret);
  }

  async createRoom(roomId: string, options: CreateRoomOptions = {}): Promise<void> {
    await this.rooms.createRoom({
      name: roomId,
      maxParticipants: options.maxParticipants,
      emptyTimeout: options.emptyTimeoutSeconds,
    });
  }

  async createJoinToken(input: CreateJoinTokenInput): Promise<string> {
    const token = new AccessToken(this.apiKey, this.apiSecret, {
      identity: input.identity,
      name: input.displayName,
      ttl: input.ttlSeconds ?? DEFAULT_TOKEN_TTL_SECONDS,
      attributes: { role: input.role },
    });
    token.addGrant({
      room: input.roomId,
      roomJoin: true,
      canSubscribe: input.permissions.canSubscribe,
      canPublish: input.permissions.canPublish,
      canPublishData: input.permissions.canPublishData,
      canPublishSources: publishSources(input.permissions),
    });
    return token.toJwt();
  }

  async listParticipants(roomId: string): Promise<MediaParticipantSnapshot[]> {
    try {
      const list = await this.rooms.listParticipants(roomId);
      return list.map((p) => ({
        identity: p.identity,
        displayName: p.name || p.identity,
        role: parseRole(p.attributes?.role),
        joinedAt: new Date(Number(p.joinedAt ?? 0) * 1000),
      }));
    } catch {
      return [];
    }
  }

  async updatePermissions(
    roomId: string,
    identity: string,
    permissions: MediaPermissions,
  ): Promise<void> {
    await this.rooms.updateParticipant(roomId, identity, {
      permission: {
        canSubscribe: permissions.canSubscribe,
        canPublish: permissions.canPublish,
        canPublishData: permissions.canPublishData,
        canPublishSources: publishSources(permissions),
      },
    });
  }

  async muteParticipantAudio(roomId: string, identity: string): Promise<void> {
    const participant = await this.rooms.getParticipant(roomId, identity);
    for (const track of participant.tracks ?? []) {
      if (track.source === TrackSource.MICROPHONE && !track.muted) {
        await this.rooms.mutePublishedTrack(roomId, identity, track.sid, true);
      }
    }
  }

  async removeParticipant(roomId: string, identity: string): Promise<void> {
    await this.rooms.removeParticipant(roomId, identity);
  }

  async endRoom(roomId: string): Promise<void> {
    await this.rooms.deleteRoom(roomId);
  }

  async verifyWebhook(
    rawBody: string,
    authHeader: string | undefined,
  ): Promise<MediaWebhookEvent> {
    if (!authHeader) {
      throw new UnauthorizedException('Missing LiveKit webhook authorization header');
    }
    try {
      const event = await this.webhooks.receive(rawBody, authHeader);
      return {
        id: event.id,
        type: mapWebhookType(event.event),
        createdAt: new Date(Number(event.createdAt ?? 0) * 1000 || Date.now()),
        roomId: event.room?.name,
        participant: event.participant
          ? {
              identity: event.participant.identity,
              displayName: event.participant.name || event.participant.identity,
            }
          : undefined,
      };
    } catch {
      throw new UnauthorizedException('Invalid LiveKit webhook signature');
    }
  }
}

function publishSources(permissions: MediaPermissions): TrackSource[] {
  if (!permissions.canPublish) return [];
  const sources = [TrackSource.MICROPHONE, TrackSource.CAMERA];
  if (permissions.canShareScreen) {
    sources.push(TrackSource.SCREEN_SHARE, TrackSource.SCREEN_SHARE_AUDIO);
  }
  return sources;
}

function parseRole(raw: string | undefined): MeetingRole | undefined {
  if (!raw) return undefined;
  const values = Object.values(MeetingRole) as string[];
  return values.includes(raw) ? (raw as MeetingRole) : undefined;
}

function mapWebhookType(event: string): MediaWebhookEventType {
  switch (event) {
    case 'room_started':
    case 'room_finished':
    case 'participant_joined':
    case 'participant_left':
    case 'track_published':
    case 'track_unpublished':
      return event;
    default:
      return 'ignored';
  }
}
