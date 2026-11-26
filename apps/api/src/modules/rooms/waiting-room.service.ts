import { Injectable } from '@nestjs/common';
import type { WaitingParticipantDto } from '@officemeet/shared';

export type WaitingStatus = 'WAITING' | 'ADMITTED' | 'REJECTED';

interface WaitingEntry {
  identity: string;
  displayName: string;
  isGuest: boolean;
  requestedAt: Date;
  status: WaitingStatus;
}

/**
 * In-memory waiting room queue per room code (Option B: guests enter waiting room
 * and Host/Moderator admits or rejects them).
 */
@Injectable()
export class WaitingRoomService {
  private readonly queues = new Map<string, Map<string, WaitingEntry>>();

  enqueue(
    roomCode: string,
    participant: { identity: string; displayName: string; isGuest: boolean },
  ): WaitingStatus {
    let queue = this.queues.get(roomCode);
    if (!queue) {
      queue = new Map();
      this.queues.set(roomCode, queue);
    }
    const existing = queue.get(participant.identity);
    if (existing && existing.status === 'ADMITTED') {
      return 'ADMITTED';
    }
    if (existing && existing.status === 'REJECTED') {
      return 'REJECTED';
    }
    queue.set(participant.identity, {
      identity: participant.identity,
      displayName: participant.displayName,
      isGuest: participant.isGuest,
      requestedAt: existing?.requestedAt ?? new Date(),
      status: 'WAITING',
    });
    return 'WAITING';
  }

  decide(roomCode: string, identity: string, action: 'ADMIT' | 'REJECT'): boolean {
    const entry = this.queues.get(roomCode)?.get(identity);
    if (!entry) return false;
    entry.status = action === 'ADMIT' ? 'ADMITTED' : 'REJECTED';
    return true;
  }

  consumeAdmission(roomCode: string, identity: string): boolean {
    const queue = this.queues.get(roomCode);
    const entry = queue?.get(identity);
    if (!queue || !entry || entry.status !== 'ADMITTED') return false;
    queue.delete(identity);
    return true;
  }

  getStatus(roomCode: string, identity: string): WaitingStatus | null {
    return this.queues.get(roomCode)?.get(identity)?.status ?? null;
  }

  listWaiting(roomCode: string): WaitingParticipantDto[] {
    const queue = this.queues.get(roomCode);
    if (!queue) return [];
    return Array.from(queue.values())
      .filter((e) => e.status === 'WAITING')
      .map((e) => ({
        identity: e.identity,
        displayName: e.displayName,
        isGuest: e.isGuest,
        requestedAt: e.requestedAt.toISOString(),
      }));
  }

  clearRoom(roomCode: string): void {
    this.queues.delete(roomCode);
  }
}
