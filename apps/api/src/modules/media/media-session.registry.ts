import {
  Injectable,
  Logger,
  type OnModuleDestroy,
  type OnModuleInit,
} from '@nestjs/common';
import { MeetingRole, type ActiveMediaParticipantDto } from '@officemeet/shared';
import type {
  MediaParticipantSnapshot,
  MediaWebhookEvent,
} from './interfaces/media-provider.interface.js';

export const DEFAULT_DISCONNECT_GRACE_MS = 90_000;
const EVENT_ID_TTL_MS = 10 * 60 * 1000;

interface TrackedParticipant {
  identity: string;
  displayName: string;
  role: MeetingRole;
  joinedAt: Date;
  disconnectedAt?: Date;
  graceTimer?: ReturnType<typeof setTimeout>;
}

export interface HostTransferEvent {
  roomId: string;
  previousHostIdentity: string;
  newHostIdentity: string | null;
}

/**
 * Tracks active media participants per room with:
 * - Webhook idempotency by event ID (prevents duplicate processing on retries).
 * - Disconnect grace period (60–120s per architectural decision #2) so transient
 *   network drops do not immediately evict a participant or host.
 * - Automatic host transfer to a connected Moderator (co-host) when the Host does not
 *   return within the grace period; if no Moderator is present, the room continues.
 * - Periodic reconciliation against LiveKit's authoritative participant list.
 */
@Injectable()
export class MediaSessionRegistry implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(MediaSessionRegistry.name);
  private readonly rooms = new Map<string, Map<string, TrackedParticipant>>();
  private readonly processedEvents = new Map<string, number>();
  private readonly hostTransferListeners = new Set<(event: HostTransferEvent) => void>();
  private cleanupTimer: ReturnType<typeof setInterval> | undefined;
  private graceMs = DEFAULT_DISCONNECT_GRACE_MS;

  onModuleInit(): void {
    this.cleanupTimer = setInterval(() => this.pruneProcessedEvents(), 60_000);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer) clearInterval(this.cleanupTimer);
    for (const participants of this.rooms.values()) {
      for (const entry of participants.values()) {
        if (entry.graceTimer) clearTimeout(entry.graceTimer);
      }
    }
    this.rooms.clear();
  }

  setDisconnectGraceMs(ms: number): void {
    this.graceMs = ms;
  }

  onHostAutoTransfer(listener: (event: HostTransferEvent) => void): () => void {
    this.hostTransferListeners.add(listener);
    return () => this.hostTransferListeners.delete(listener);
  }

  /**
   * Registers or refreshes a participant when a join token is issued or a
   * `participant_joined` webhook arrives. Cancels any pending disconnect timer.
   */
  recordJoin(input: {
    roomId: string;
    identity: string;
    displayName: string;
    role: MeetingRole;
  }): void {
    let room = this.rooms.get(input.roomId);
    if (!room) {
      room = new Map();
      this.rooms.set(input.roomId, room);
    }

    const existing = room.get(input.identity);
    if (existing?.graceTimer) {
      clearTimeout(existing.graceTimer);
    }

    room.set(input.identity, {
      identity: input.identity,
      displayName: input.displayName,
      role: existing?.role ?? input.role,
      joinedAt: existing?.joinedAt ?? new Date(),
    });
  }

  setRole(roomId: string, identity: string, role: MeetingRole): void {
    const entry = this.rooms.get(roomId)?.get(identity);
    if (entry) {
      entry.role = role;
    }
  }

  /**
   * Places the participant into `DISCONNECTED_GRACE` state instead of removing
   * immediately. If they do not reconnect before `graceMs`, they are removed.
   */
  recordDisconnect(roomId: string, identity: string): void {
    const room = this.rooms.get(roomId);
    const entry = room?.get(identity);
    if (!room || !entry) return;
    if (entry.graceTimer) clearTimeout(entry.graceTimer);

    entry.disconnectedAt = new Date();
    entry.graceTimer = setTimeout(() => {
      this.finalizeDisconnect(roomId, identity);
    }, this.graceMs);
    entry.graceTimer.unref?.();
  }

  clearRoom(roomId: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    for (const entry of room.values()) {
      if (entry.graceTimer) clearTimeout(entry.graceTimer);
    }
    this.rooms.delete(roomId);
  }

  evictParticipant(roomId: string, identity: string): void {
    const room = this.rooms.get(roomId);
    const entry = room?.get(identity);
    if (!room || !entry) return;
    if (entry.graceTimer) clearTimeout(entry.graceTimer);
    room.delete(identity);
    if (room.size === 0) {
      this.rooms.delete(roomId);
    }
  }

  /**
   * Processes a verified media webhook event idempotently.
   * Returns `false` when the event ID was already processed.
   */
  handleWebhookEvent(event: MediaWebhookEvent): boolean {
    if (this.processedEvents.has(event.id)) {
      return false;
    }
    this.processedEvents.set(event.id, Date.now());

    switch (event.type) {
      case 'participant_joined':
        if (event.roomId && event.participant) {
          this.recordJoin({
            roomId: event.roomId,
            identity: event.participant.identity,
            displayName: event.participant.displayName,
            role: MeetingRole.Participant,
          });
        }
        break;
      case 'participant_left':
        if (event.roomId && event.participant) {
          this.recordDisconnect(event.roomId, event.participant.identity);
        }
        break;
      case 'room_finished':
        if (event.roomId) {
          this.clearRoom(event.roomId);
        }
        break;
      default:
        break;
    }
    return true;
  }

  /**
   * Reconciles local state against the media server's live participant list for a room.
   */
  reconcileRoom(roomId: string, liveList: MediaParticipantSnapshot[]): void {
    const liveIds = new Set(liveList.map((p) => p.identity));
    for (const live of liveList) {
      this.recordJoin({
        roomId,
        identity: live.identity,
        displayName: live.displayName,
        role: live.role ?? MeetingRole.Participant,
      });
    }

    const room = this.rooms.get(roomId);
    if (!room) return;
    for (const tracked of room.values()) {
      if (!liveIds.has(tracked.identity) && !tracked.disconnectedAt) {
        this.recordDisconnect(roomId, tracked.identity);
      }
    }
  }

  listRoomParticipants(roomId: string): ActiveMediaParticipantDto[] {
    const room = this.rooms.get(roomId);
    if (!room) return [];
    return Array.from(room.values()).map((p) => ({
      identity: p.identity,
      displayName: p.displayName,
      role: p.role,
      joinedAt: p.joinedAt.toISOString(),
      connectionState: p.disconnectedAt ? 'DISCONNECTED_GRACE' : 'CONNECTED',
    }));
  }

  trackedRoomIds(): string[] {
    return Array.from(this.rooms.keys());
  }

  metricsSnapshot(): { activeRooms: number; connectedParticipants: number; graceParticipants: number } {
    let connectedParticipants = 0;
    let graceParticipants = 0;
    for (const room of this.rooms.values()) {
      for (const entry of room.values()) {
        if (entry.disconnectedAt) {
          graceParticipants += 1;
        } else {
          connectedParticipants += 1;
        }
      }
    }
    return {
      activeRooms: this.rooms.size,
      connectedParticipants,
      graceParticipants,
    };
  }

  private finalizeDisconnect(roomId: string, identity: string): void {
    const room = this.rooms.get(roomId);
    if (!room) return;
    const leaving = room.get(identity);
    room.delete(identity);
    this.logger.debug(`Participant ${identity} left room ${roomId} after grace period`);

    // Architectural decision #2: when the Host does not return after grace period,
    // auto-transfer Host to an active Moderator (co-host); if none, meeting continues.
    if (leaving?.role === MeetingRole.Host) {
      const candidate = Array.from(room.values()).find(
        (p) => p.role === MeetingRole.Moderator && !p.disconnectedAt,
      );
      if (candidate) {
        candidate.role = MeetingRole.Host;
      }
      for (const listener of this.hostTransferListeners) {
        listener({
          roomId,
          previousHostIdentity: identity,
          newHostIdentity: candidate?.identity ?? null,
        });
      }
    }

    if (room.size === 0) {
      this.rooms.delete(roomId);
    }
  }

  private pruneProcessedEvents(): void {
    const cutoff = Date.now() - EVENT_ID_TTL_MS;
    for (const [id, ts] of this.processedEvents.entries()) {
      if (ts < cutoff) this.processedEvents.delete(id);
    }
  }
}
