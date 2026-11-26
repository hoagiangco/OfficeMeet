import type { MeetingRole } from '@officemeet/shared';

/**
 * Media server abstraction (docs/architecture – section 5).
 * Business modules depend on this interface only, never on a vendor SDK directly.
 */
export interface MediaPermissions {
  canPublish: boolean;
  canSubscribe: boolean;
  canPublishData: boolean;
  canShareScreen: boolean;
}

export interface CreateJoinTokenInput {
  roomId: string;
  identity: string;
  displayName: string;
  role: MeetingRole;
  permissions: MediaPermissions;
  /** Token lifetime in seconds */
  ttlSeconds?: number;
}

export interface CreateRoomOptions {
  maxParticipants?: number;
  /** Seconds the media room stays alive with nobody in it */
  emptyTimeoutSeconds?: number;
}

export interface MediaParticipantSnapshot {
  identity: string;
  displayName: string;
  role?: MeetingRole;
  joinedAt: Date;
}

export type MediaWebhookEventType =
  | 'room_started'
  | 'room_finished'
  | 'participant_joined'
  | 'participant_left'
  | 'track_published'
  | 'track_unpublished'
  | 'ignored';

export interface MediaWebhookEvent {
  id: string;
  type: MediaWebhookEventType;
  createdAt: Date;
  roomId?: string;
  participant?: {
    identity: string;
    displayName: string;
  };
}

export interface MediaProvider {
  /** WebSocket URL clients use to connect to the media server */
  readonly clientUrl: string;
  createRoom(roomId: string, options?: CreateRoomOptions): Promise<void>;
  createJoinToken(input: CreateJoinTokenInput): Promise<string>;
  listParticipants(roomId: string): Promise<MediaParticipantSnapshot[]>;
  updatePermissions(roomId: string, identity: string, permissions: MediaPermissions): Promise<void>;
  muteParticipantAudio(roomId: string, identity: string): Promise<void>;
  removeParticipant(roomId: string, identity: string): Promise<void>;
  endRoom(roomId: string): Promise<void>;
  verifyWebhook(rawBody: string, authHeader: string | undefined): Promise<MediaWebhookEvent>;
}

export const MEDIA_PROVIDER = Symbol('MEDIA_PROVIDER');
