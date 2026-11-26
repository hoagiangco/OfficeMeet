import {
  Inject,
  Injectable,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import {
  MeetingRole,
  type AccessTokenPayload,
  type ActiveMediaParticipantDto,
  type MediaJoinResponse,
} from '@officemeet/shared';
import {
  MEDIA_PROVIDER,
  type MediaPermissions,
  type MediaProvider,
  type MediaWebhookEvent,
} from './interfaces/media-provider.interface.js';
import { MediaSessionRegistry } from './media-session.registry.js';

const RECONCILE_INTERVAL_MS = 30_000;

/**
 * Default media permissions per meeting role.
 * In MVP, screen sharing is enabled for all authenticated participants and guests
 * (and can be revoked at runtime by the Host via `updatePermissions`).
 */
export function defaultPermissionsFor(_role: MeetingRole): MediaPermissions {
  return {
    canSubscribe: true,
    canPublish: true,
    canPublishData: true,
    canShareScreen: true,
  };
}

@Injectable()
export class MediaService implements OnModuleInit, OnModuleDestroy {
  private reconcileTimer: ReturnType<typeof setInterval> | undefined;

  constructor(
    @Inject(MEDIA_PROVIDER) private readonly provider: MediaProvider,
    private readonly registry: MediaSessionRegistry,
  ) {}

  onModuleInit(): void {
    this.reconcileTimer = setInterval(() => {
      void this.reconcileAllRooms();
    }, RECONCILE_INTERVAL_MS);
    this.reconcileTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.reconcileTimer) clearInterval(this.reconcileTimer);
  }

  get clientUrl(): string {
    return this.provider.clientUrl;
  }

  async joinRoom(input: {
    roomId: string;
    auth: AccessTokenPayload;
    displayNameOverride?: string;
  }): Promise<MediaJoinResponse> {
    const displayName = input.displayNameOverride?.trim() || input.auth.name;
    const existing = this.registry.listRoomParticipants(input.roomId);
    const isFirstRegisteredUser =
      input.auth.kind === 'user' && !existing.some((p) => p.role === MeetingRole.Host);

    const role: MeetingRole =
      input.auth.kind === 'guest'
        ? MeetingRole.Guest
        : isFirstRegisteredUser
          ? MeetingRole.Host
          : MeetingRole.Participant;

    const token = await this.createJoinToken({
      roomId: input.roomId,
      identity: input.auth.sub,
      displayName,
      role,
    });

    this.registry.recordJoin({
      roomId: input.roomId,
      identity: input.auth.sub,
      displayName,
      role,
    });

    return {
      roomId: input.roomId,
      serverUrl: this.provider.clientUrl,
      token,
      identity: input.auth.sub,
      displayName,
      role,
    };
  }

  createJoinToken(input: {
    roomId: string;
    identity: string;
    displayName: string;
    role: MeetingRole;
  }): Promise<string> {
    return this.provider.createJoinToken({
      ...input,
      permissions: defaultPermissionsFor(input.role),
    });
  }

  listParticipants(roomId: string): ActiveMediaParticipantDto[] {
    return this.registry.listRoomParticipants(roomId);
  }

  async handleWebhook(
    rawBody: string,
    authHeader: string | undefined,
  ): Promise<{ processed: boolean; event: MediaWebhookEvent }> {
    const event = await this.provider.verifyWebhook(rawBody, authHeader);
    const processed = this.registry.handleWebhookEvent(event);
    return { processed, event };
  }

  async reconcileAllRooms(): Promise<void> {
    for (const roomId of this.registry.trackedRoomIds()) {
      const live = await this.provider.listParticipants(roomId);
      this.registry.reconcileRoom(roomId, live);
    }
  }

  updatePermissions(roomId: string, identity: string, permissions: MediaPermissions) {
    return this.provider.updatePermissions(roomId, identity, permissions);
  }

  muteParticipantAudio(roomId: string, identity: string) {
    return this.provider.muteParticipantAudio(roomId, identity);
  }

  removeParticipant(roomId: string, identity: string) {
    this.registry.evictParticipant(roomId, identity);
    return this.provider.removeParticipant(roomId, identity);
  }

  endRoom(roomId: string) {
    this.registry.clearRoom(roomId);
    return this.provider.endRoom(roomId);
  }
}
